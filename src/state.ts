import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { daysBetween } from './days.ts';

const defaultFile = fileURLToPath(new URL('../state.json', import.meta.url));

export interface ServerState {
  off?: boolean;
  minPeople?: number;
  channelId?: string;
  voiceId?: string;
  lastViolation?: string;
  roleHolderId?: string;
}

/** Each server's settings and last violation time. Saved to disk on every change. */
export class State {
  private readonly servers: Record<string, ServerState>;

  constructor(private readonly file = defaultFile) {
    this.servers = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  }

  get(guildId: string): Readonly<ServerState> {
    return this.servers[guildId] ?? {};
  }

  /** Restarts the streak. Returns how many days it had lasted, or undefined for the first one ever. */
  violation(guildId: string, now = new Date()): number | undefined {
    const last = this.servers[guildId]?.lastViolation;
    this.update(guildId, { lastViolation: now.toISOString() });
    return last === undefined ? undefined : daysBetween(new Date(last), now);
  }

  update(guildId: string, change: ServerState): void {
    this.servers[guildId] = { ...this.servers[guildId], ...change };
    writeFileSync(`${this.file}.tmp`, JSON.stringify(this.servers, null, 2));
    renameSync(`${this.file}.tmp`, this.file); // never leaves a half-written file
  }
}
