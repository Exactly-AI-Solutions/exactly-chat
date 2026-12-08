/**
 * Example booking slots for mirror bots whose Guidelines offer three fixed
 * times (Reunited). The dates used to be typed into the Guidelines, so once
 * they went by the bot told visitors its meeting times had passed (EXA-23).
 * Guidelines now carry the {{BOOKING_SLOTS}} placeholder and the prompt
 * builder fills it from the server date, so the offered dates are always
 * upcoming. Pure functions; no server-only dependencies.
 */

export const BOOKING_SLOTS_PLACEHOLDER = "{{BOOKING_SLOTS}}";

/** Time of day (ET) for each of the three offered slots, in offer order. */
const SLOT_TIMES = ["10:00 AM", "2:00 PM", "11:00 AM"] as const;

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

/**
 * The next three business days strictly after `todayIso` (YYYY-MM-DD),
 * starting with tomorrow-or-later so a slot is never already in the past.
 */
export function upcomingBookingSlots(todayIso: string): string[] {
  const [y, m, d] = todayIso.split("-").map(Number);
  if (!y || !m || !d) throw new Error(`Invalid date: ${todayIso}`);
  const cursor = new Date(Date.UTC(y, m - 1, d));
  const slots: string[] = [];
  while (slots.length < SLOT_TIMES.length) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const dow = cursor.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    slots.push(
      `**${WEEKDAYS[dow]}, ${MONTHS[cursor.getUTCMonth()]} ${ordinal(cursor.getUTCDate())} at ${SLOT_TIMES[slots.length]} ET**`,
    );
  }
  return slots;
}

/** Replace the placeholder (if present) with "A, B, and C". */
export function fillBookingSlots(guidelines: string, todayIso: string): string {
  if (!guidelines.includes(BOOKING_SLOTS_PLACEHOLDER)) return guidelines;
  const [a, b, c] = upcomingBookingSlots(todayIso);
  return guidelines.split(BOOKING_SLOTS_PLACEHOLDER).join(`${a}, ${b}, and ${c}`);
}
