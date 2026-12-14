/** How many jobs "Auto-apply top" sends at once: one takes about a minute, and a function run gets five. */
export const TOP_COUNT = 3;

/** Which day auto-apply should reach the job at queue position `index`, counting today as 0. */
export function queueDay(index: number, dailyLimit: number, roomToday: number): number {
  if (index < roomToday) return 0;
  return 1 + Math.floor((index - roomToday) / Math.max(1, dailyLimit));
}
