import {
  ChannelType, Client, Events, GatewayIntentBits, InteractionContextType, MessageFlags, PermissionFlagsBits,
  SlashCommandBuilder, escapeMarkdown,
  type ChatInputCommandInteraction, type Guild, type GuildBasedChannel, type GuildTextBasedChannel, type VoiceBasedChannel,
} from 'discord.js';
import {
  EndBehaviorType, VoiceConnectionStatus, entersState, getVoiceConnection, joinVoiceChannel,
  type VoiceConnection,
} from '@discordjs/voice';
import OpusScript from 'opusscript';
import { daysBetween, isDayOff, violationPost } from './days.ts';
import { Detector, SAMPLE_RATE } from './detector.ts';
import { DEFAULT_MIN_PEOPLE, pickVoice } from './pick.ts';
import { passRole } from './role.ts';
import { State } from './state.ts';

const DEFAULT_CHANNEL = 'days-since-last-lucker';

const token = process.env.DISCORD_TOKEN;
const roleName = process.env.ROLE_NAME || 'Lucker';
if (!token) {
  console.error('DISCORD_TOKEN is missing. Copy .env.example to .env and paste your bot token there.');
  process.exit(1);
}

const detector = new Detector(process.env.KEYWORDS_FILE || undefined);
const state = new State();
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
const fail = (what: string) => (err: unknown) =>
  console.error(`${what}:`, err instanceof Error ? err.message : err);

// ---- Joining and leaving ----

const humans = (c: VoiceBasedChannel) => c.members.filter((m) => !m.user.bot).size;

/** Be in a channel with enough people in it, or in none at all. Never in one on a day off or when turned off. */
async function updateChannel(guild: Guild): Promise<void> {
  const connection = getVoiceConnection(guild.id);
  const { off, minPeople = DEFAULT_MIN_PEOPLE, voiceId } = state.get(guild.id);
  if (off || isDayOff(new Date())) {
    connection?.destroy();
    if (connection) console.log(`[${guild.name}] left voice: ${off ? 'turned off' : 'Friday (UTC)'}`);
    return;
  }
  const channels = [...guild.channels.cache.values()].filter((c) => c.isVoiceBased());
  const currentId = connection?.joinConfig.channelId ?? undefined;
  const nextId = pickVoice(channels.map((c) => ({
    id: c.id,
    people: humans(c),
    canJoin: c.id !== guild.afkChannelId && c.permissionsFor(guild.members.me!)
      .has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect]),
  })), minPeople, currentId, voiceId);
  if (nextId === currentId) return;

  connection?.destroy();
  if (connection) console.log(`[${guild.name}] left voice`);
  const next = channels.find((c) => c.id === nextId);
  if (next) await join(next);
}

async function join(channel: VoiceBasedChannel): Promise<void> {
  const connection = joinVoiceChannel({
    channelId: channel.id,
    guildId: channel.guild.id,
    adapterCreator: channel.guild.voiceAdapterCreator,
    selfDeaf: false, // a deafened bot receives no audio
    selfMute: true,
  });
  connection.on('error', fail('Voice connection'));
  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    try { // moving channels or a network blip recovers by itself; being kicked does not
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
      ]);
    } catch {
      if (connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
    }
  });
  try {
    await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
  } catch {
    if (connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
    throw new Error(`could not connect to "${channel.name}"`);
  }
  listenTo(connection, channel.guild);
  console.log(`[${channel.guild.name}] listening in "${channel.name}"`);
  await channel.send(
    `👂 I'm listening for "lucker" and "lucka" in this channel. Say it and I'll post it and give you the **${roleName}** role. Audio is checked live and never saved.`,
  ).catch(fail('Could not post the listening notice'));
}

// Run tasks of one kind one at a time per server, so quick changes can't overlap.
const queues = new Map<string, Promise<void>>();
function inOrder(kind: string, guild: Guild, task: () => Promise<void>): void {
  const key = `${kind}/${guild.id}`;
  const run = (queues.get(key) ?? Promise.resolve()).then(task).catch(fail(`[${guild.name}] ${kind}`));
  queues.set(key, run);
}
const queueUpdate = (guild: Guild) => inOrder('voice', guild, () => updateChannel(guild));

// ---- Listening ----

function listenTo(connection: VoiceConnection, guild: Guild): void {
  const active = new Set<string>();

  connection.receiver.speaking.on('start', (userId) => {
    if (active.has(userId) || client.users.cache.get(userId)?.bot) return;
    active.add(userId);

    const audio = connection.receiver.subscribe(userId, {
      end: { behavior: EndBehaviorType.AfterSilence, duration: 800 },
    });
    // Opus can decode straight to the 16 kHz mono the model wants.
    const opus = new OpusScript(SAMPLE_RATE, 1, OpusScript.Application.AUDIO);
    const listener = detector.listen();
    let heard = false; // one post per turn of speech, however often they say it
    const onHeard = () => {
      if (heard) return;
      heard = true;
      void saidIt(guild, userId).catch(fail('Could not handle a violation'));
    };

    audio.on('data', (packet: Buffer) => {
      let pcm: Buffer;
      try {
        pcm = opus.decode(packet);
      } catch {
        return; // skip a damaged packet
      }
      const samples = Float32Array.from({ length: pcm.length >> 1 }, (_, i) => pcm.readInt16LE(i * 2) / 32768);
      if (listener.push(samples)) onHeard();
    });
    audio.on('error', fail('Audio stream'));
    audio.once('close', () => {
      active.delete(userId);
      if (listener.finish()) onHeard();
      opus.delete();
    });
  });
}

// ---- The role ----

const roleLookups = new Map<string, Promise<string>>();
function roleId(guild: Guild): Promise<string> {
  let lookup = roleLookups.get(guild.id);
  if (!lookup) {
    lookup = (async () => {
      const roles = await guild.roles.fetch();
      const role = roles.find((r) => r.name === roleName)
        ?? await guild.roles.create({ name: roleName, permissions: [], reason: 'Lucker bot' });
      return role.id;
    })();
    roleLookups.set(guild.id, lookup);
    // Look it up fresh next time, in case the role is deleted or the lookup failed.
    void lookup.catch(() => {}).finally(() => roleLookups.delete(guild.id));
  }
  return lookup;
}

async function saidIt(guild: Guild, userId: string): Promise<void> {
  const member = await guild.members.fetch(userId);
  if (member.user.bot) return;
  const previousDays = state.violation(guild.id);
  console.log(`[${guild.name}] heard it from ${member.displayName}`);

  await postChannel(guild, member.voice.channel)?.send({
    content: violationPost(previousDays, `${member}`, escapeMarkdown(member.user.username)),
    allowedMentions: { parse: [] }, // shows the name without pinging
  }).catch(fail('Could not post the violation'));

  inOrder('role', guild, async () => {
    const role = await roleId(guild);
    await passRole({
      add: (user) => guild.members.addRole({ user, role, reason: 'Said the word' }),
      remove: (user) => guild.members.removeRole({ user, role, reason: 'Someone else said the word' }),
    }, state.get(guild.id).roleHolderId, userId);
    state.update(guild.id, { roleHolderId: userId });
  });
}

// ---- Where to post ----

/** The channel an admin chose, else the one with the default name, else the voice channel's own chat. */
function postChannel(guild: Guild, fallback: VoiceBasedChannel | null): GuildTextBasedChannel | null {
  const chosen = guild.channels.cache.get(state.get(guild.id).channelId ?? '');
  if (chosen?.isTextBased()) return chosen;
  const named = guild.channels.cache.find((c) => c.name === DEFAULT_CHANNEL && c.isTextBased());
  return named?.isTextBased() ? named : fallback;
}

// ---- The /lucker command ----

const command = new SlashCommandBuilder()
  .setName('lucker')
  .setDescription('Control the Lucker bot')
  .setContexts(InteractionContextType.Guild)
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand((c) => c.setName('status').setDescription('Show the settings and the current streak'))
  .addSubcommand((c) => c.setName('on').setDescription('Let the bot join voice'))
  .addSubcommand((c) => c.setName('off').setDescription('Keep the bot out of voice until you turn it on'))
  .addSubcommand((c) => c.setName('people').setDescription('How many people must be in voice before it joins')
    .addIntegerOption((o) => o.setName('minimum').setDescription('The default is 2')
      .setMinValue(1).setMaxValue(99).setRequired(true)))
  .addSubcommand((c) => c.setName('channel').setDescription('Choose where the bot posts')
    .addChannelOption((o) => o.setName('channel').setDescription('The channel to post in')
      .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(true)))
  .addSubcommand((c) => c.setName('voice').setDescription('Choose the one voice channel it listens in')
    .addChannelOption((o) => o.setName('channel').setDescription('Leave empty to follow the busiest channel')
      .addChannelTypes(ChannelType.GuildVoice)));

const people = (n: number) => (n === 1 ? '1 person' : `${n} people`);

/** Applies the change and returns the reply. */
function runCommand(interaction: ChatInputCommandInteraction<'cached'>): string {
  const { guild, guildId, options } = interaction;
  const can = (channel: GuildBasedChannel, ...permissions: bigint[]) =>
    channel.permissionsFor(guild.members.me!).has([PermissionFlagsBits.ViewChannel, ...permissions]);

  switch (options.getSubcommand()) {
    case 'on':
      state.update(guildId, { off: false });
      return "Done. I'm on.";
    case 'off':
      state.update(guildId, { off: true });
      return "Done. I'll stay out of voice until someone uses `/lucker on`.";
    case 'people': {
      const minPeople = options.getInteger('minimum', true);
      state.update(guildId, { minPeople });
      return `Done. I'll be in voice only while a channel has at least ${people(minPeople)}.`;
    }
    case 'channel': {
      const channel = options.getChannel('channel', true, [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
      if (!can(channel, PermissionFlagsBits.SendMessages)) {
        return `I can't post in ${channel}. Give my role **View Channel** and **Send Messages** there, then try again.`;
      }
      state.update(guildId, { channelId: channel.id });
      return `Done. I'll post in ${channel} from now on.`;
    }
    case 'voice': {
      const channel = options.getChannel('channel', false, [ChannelType.GuildVoice]);
      if (channel && !can(channel, PermissionFlagsBits.Connect)) {
        return `I can't join ${channel}. Give my role **View Channel** and **Connect** there, then try again.`;
      }
      state.update(guildId, { voiceId: channel?.id });
      return channel ? `Done. I'll only listen in ${channel}.` : "Done. I'll join whichever voice channel is busiest.";
    }
    default: {
      const s = state.get(guildId);
      const now = new Date();
      const voice = guild.channels.cache.get(s.voiceId ?? '');
      return [
        `**Bot:** ${s.off ? 'off' : isDayOff(now) ? 'on, but resting because it is Friday (UTC)' : 'on'}`,
        `**Joins when:** at least ${people(s.minPeople ?? DEFAULT_MIN_PEOPLE)} in a voice channel`,
        `**Listens in:** ${voice ?? 'the busiest voice channel'}`,
        `**Posts in:** ${postChannel(guild, null) ?? "the voice channel's own chat"}`,
        `**Days since last violation:** ${s.lastViolation ? daysBetween(new Date(s.lastViolation), now) : 'none yet'}`,
      ].join('\n');
    }
  }
}

async function onCommand(interaction: ChatInputCommandInteraction<'cached'>): Promise<void> {
  const content = runCommand(interaction);
  queueUpdate(interaction.guild); // join or leave voice if the change calls for it
  await interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

// ---- Startup and shutdown ----

client.once(Events.ClientReady, (c) => {
  console.log(`Logged in as ${c.user.tag}`);
  c.guilds.cache.forEach(queueUpdate);
  c.application.commands.set([command]).catch(fail('Could not set up /lucker'));

  // Leave when Friday starts and come back when it ends, even if nobody moves.
  let dayOff = isDayOff(new Date());
  setInterval(() => {
    if (isDayOff(new Date()) === dayOff) return;
    dayOff = !dayOff;
    c.guilds.cache.forEach(queueUpdate);
  }, 10_000);
});
client.on(Events.InteractionCreate, (interaction) => {
  if (!interaction.isChatInputCommand() || !interaction.inCachedGuild()) return;
  onCommand(interaction).catch(fail('Could not answer /lucker'));
});
client.on(Events.VoiceStateUpdate, (before, after) => {
  if (before.channelId !== after.channelId) queueUpdate(after.guild);
});
client.on(Events.Error, fail('Discord'));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    client.guilds.cache.forEach((g) => getVoiceConnection(g.id)?.destroy());
    await client.destroy();
    process.exit(0);
  });
}

await client.login(token).catch((err) => {
  fail('Could not log in')(err);
  process.exit(1);
});
