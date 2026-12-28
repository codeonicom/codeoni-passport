// Lengths of time in milliseconds, for the windows and expiry dates used across the service.
export const HOUR = 3_600_000,
  DAY = 86_400_000;

export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** A date as a person reads it, such as "4 March 2027" (UTC). */
export function longDate(time: number): string {
  const date = new Date(time);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}
