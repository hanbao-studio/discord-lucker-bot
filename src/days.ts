// All dates are UTC, so a new day starts at the same moment for everyone.
const DAY = 86_400_000;
const FRIDAY = 5;

/** The bot stays out of voice all day on Fridays, UTC. */
export const isDayOff = (now: Date): boolean => now.getUTCDay() === FRIDAY;

/** Whole UTC calendar days from one moment to another: 23:59 to 00:01 is 1. */
export const daysBetween = (from: Date, to: Date): number =>
  Math.max(0, Math.floor(to.getTime() / DAY) - Math.floor(from.getTime() / DAY));

export function violationPost(previousDays: number | undefined, mention: string, username: string): string {
  const previously = previousDays === undefined ? '' : ` (Previously ${previousDays})`;
  return `Days: 0${previously}\nLast Violator: ${mention} (${username})`;
}
