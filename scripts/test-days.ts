import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { daysBetween, isDayOff, violationPost } from '../src/days.ts';
import { pickVoice } from '../src/pick.ts';
import { passRole } from '../src/role.ts';
import { State } from '../src/state.ts';

const d = (s: string) => new Date(s);
// 2027-01-01 is a Friday.
assert.equal(isDayOff(d('2026-12-31T23:59:59Z')), false);
assert.equal(isDayOff(d('2027-01-01T00:00:00Z')), true);
assert.equal(isDayOff(d('2027-01-01T23:59:59Z')), true);
assert.equal(isDayOff(d('2027-01-02T00:00:00Z')), false);
assert.equal(isDayOff(d('2026-12-31T20:00:00-05:00')), true); // Thursday evening in New York

assert.equal(daysBetween(d('2026-12-30T23:59:00Z'), d('2026-12-31T00:01:00Z')), 1);
assert.equal(daysBetween(d('2026-12-30T00:01:00Z'), d('2026-12-30T23:59:00Z')), 0);
assert.equal(daysBetween(d('2026-12-28T12:00:00Z'), d('2027-01-04T01:00:00Z')), 7);

assert.equal(violationPost(1, '@Alex', 'alex123'), 'Days: 0 (Previously 1)\nLast Violator: @Alex (alex123)');
assert.equal(violationPost(undefined, '@A', 'a'), 'Days: 0\nLast Violator: @A (a)');

const file = `${mkdtempSync(`${tmpdir()}/lucker-`)}/state.json`;
const state = new State(file);
assert.equal(state.violation('g', d('2026-12-28T12:00:00Z')), undefined);
state.update('g', { channelId: 'c', off: true });
const reloaded = new State(file); // as after a restart
assert.equal(reloaded.get('g').channelId, 'c');
assert.equal(reloaded.get('g').off, true);
assert.deepEqual(reloaded.get('unknown'), {});
assert.equal(reloaded.violation('g', d('2026-12-30T01:00:00Z')), 2);
assert.equal(reloaded.violation('g', d('2026-12-30T02:00:00Z')), 0);
assert.equal(reloaded.violation('other', d('2026-12-30T02:00:00Z')), undefined);

const v = (id: string, people: number, canJoin = true) => ({ id, people, canJoin });
assert.equal(pickVoice([v('a', 1), v('b', 3)], 1), 'b'); // busiest
assert.equal(pickVoice([v('a', 1), v('b', 3)], 1, 'a'), 'a'); // stays while there is company
assert.equal(pickVoice([v('a', 0), v('b', 3)], 1, 'a'), 'b'); // moves on when it empties
assert.equal(pickVoice([v('a', 1), v('b', 3)], 1, 'b', 'a'), 'a'); // chosen wins
assert.equal(pickVoice([v('a', 0), v('b', 3)], 1, 'b', 'a'), undefined); // chosen is empty
assert.equal(pickVoice([v('a', 1), v('b', 3, false)], 1), 'a'); // no permission
assert.equal(pickVoice([v('a', 1)], 1, undefined, 'deleted'), 'a');
assert.equal(pickVoice([v('a', 0)], 1, 'a'), undefined);
// Two-person minimum
assert.equal(pickVoice([v('a', 1)], 2), undefined);
assert.equal(pickVoice([v('a', 2)], 2), 'a');
assert.equal(pickVoice([v('a', 1)], 2, 'a'), undefined); // leaves when one person is left
assert.equal(pickVoice([v('a', 1), v('b', 2)], 2, 'a'), 'b');
assert.equal(pickVoice([v('a', 1), v('b', 2)], 2, undefined, 'a'), undefined); // chosen lacks people
// The role moves to the latest violator
const holders = new Set<string>();
const role = { add: async (u: string) => holders.add(u), remove: async (u: string) => holders.delete(u) };
await passRole(role, undefined, 'ann');
await passRole(role, 'ann', 'ann');
assert.deepEqual([...holders], ['ann']);
await passRole(role, 'ann', 'bob');
assert.deepEqual([...holders], ['bob']);
const failing = (code: number) => ({ ...role, remove: async () => { throw Object.assign(new Error('x'), { code }); } });
await passRole(failing(10007), 'left', 'cat'); // the previous person left the server
assert.ok(holders.has('cat'));
await assert.rejects(passRole(failing(50013), 'bob', 'dan')); // no permission is reported, not hidden
assert.ok(!holders.has('dan'));
console.log('✓ days, Friday rule, post text, voice channel choice, role and saved state');
