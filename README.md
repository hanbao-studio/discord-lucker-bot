# Lucker bot

A Discord bot that sits in voice chat, listens for "lucker" or "lucka", posts who broke the streak, and gives them the **Lucker** role. Speech is checked on your own computer. No audio is recorded or saved.

## Set up

Needs Node 22.12 or newer.

1. **Create the bot.** At https://discord.com/developers/applications choose New Application, then open **Bot** and press **Reset Token** to get the token. No privileged intents are needed.
2. **Invite it.** Replace `APP_ID` with the Application ID from General Information, then open:
   `https://discord.com/oauth2/authorize?client_id=APP_ID&scope=bot&permissions=269487104`
   (View Channels, Send Messages, Connect, Manage Roles)
3. **Add the token.** Copy `.env.example` to `.env` and paste the token after `DISCORD_TOKEN=`. Never share or commit `.env`.
4. **Install and run:**

       npm install
       npm run setup
       npm start

The bot joins when at least two people are in a voice channel, posts a notice that it is listening, and leaves when fewer are left. It can be in one voice channel per server at a time. It runs until you press Ctrl+C or the computer sleeps.

If you already have a role called Lucker, drag the bot's own role above it in Server Settings > Roles. Otherwise the bot creates the role.

## What it posts

    Days: 0 (Previously 1)
    Last Violator: @Alex (alex123)

Only the latest violator has the Lucker role. It comes off the previous one.

Days are UTC calendar days since the last violation in that server. The bot stays out of voice all day on Fridays, UTC.

Anyone with Manage Server can use `/lucker`:

- `/lucker status` shows the settings and the current streak.
- `/lucker on` and `/lucker off` turn the bot on or off.
- `/lucker people` sets how many people must be in voice before it joins. The default is 2.
- `/lucker channel` chooses where it posts. By default it uses a channel named `days-since-last-lucker`, or else the voice channel's own chat.
- `/lucker voice` chooses the one voice channel it listens in. Leave the channel empty to follow the busiest one, which is the default.

Settings and the last violation time are kept in `state.json`.

## How it works

Discord sends each speaker's audio separately. The bot decodes it to 16 kHz mono and feeds it to a per-person detector, using a small sherpa-onnx keyword-spotting model (`zh-en-3M-2025-12-20`) on the CPU. The model works on speech sounds, so it can tell the "uh" in "lucker" from the "oo" in "looker".

## Tuning

`keywords.txt` lists the sounds to listen for, written in [ARPAbet](https://en.wikipedia.org/wiki/ARPABET). Lines marked `@LUCKER` count. The rest are sound-alikes such as "looker", "locker" and "sucker", which are there so the model can recognize them and ignore them. The model's `en.phone` file has the sounds for most English words.

`:1.25` is how strongly a line is favored, and `#0.05` is how sure the model must be. Raising the first number on `@LUCKER` lines catches more but adds false alarms.

On 45 synthetic voices that were not used for tuning, it caught 84% of real ones and was set off by 6% of phrases chosen to sound similar. It often misses "lucka" straight before a "g", as in "lucka got". Real voices will differ.

`npm run test:days` checks the dates and rules. `npm run test:detect` and `npm run test:chatter` check a keywords file using macOS voices (needs ffmpeg), for example `npm run test:detect -- keywords.txt`.

## Run it all the time on Linux

With the project in `~/projects/lucker-bot` and set up as above:

    mkdir -p ~/.config/systemd/user
    cp deploy/lucker-bot.service ~/.config/systemd/user/
    systemctl --user daemon-reload
    systemctl --user enable --now lucker-bot

It restarts after a crash or reboot (reboot needs `loginctl enable-linger` once). See what it's doing with `journalctl --user -u lucker-bot -f`. Only run one copy at a time, or every violation is posted twice.

## License

MIT. See [LICENSE](LICENSE). The speech model is downloaded separately and has its own terms.
