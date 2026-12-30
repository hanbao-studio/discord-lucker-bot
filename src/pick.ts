export interface VoiceOption { id: string; people: number; canJoin: boolean }

export const DEFAULT_MIN_PEOPLE = 2;

/**
 * Which voice channel to be in, or undefined for none.
 * Only channels with enough people count. With a chosen channel, only that one.
 * Otherwise stay put while there are enough people, else go to the busiest.
 */
export function pickVoice(
  options: VoiceOption[], minPeople: number, currentId?: string, chosenId?: string,
): string | undefined {
  const open = options.filter((o) => o.people >= minPeople && o.canJoin);
  if (options.some((o) => o.id === chosenId)) return open.find((o) => o.id === chosenId)?.id;
  if (open.some((o) => o.id === currentId)) return currentId;
  return open.sort((a, b) => b.people - a.people)[0]?.id;
}
