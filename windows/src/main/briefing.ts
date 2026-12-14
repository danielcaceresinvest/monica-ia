/** Local midnight of `date`, as a day stamp. */
export function dayStamp(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/**
 * The morning summary is due once a day, at the set time or up to two hours later if the PC was busy
 * or asleep.
 */
export function briefingDue(hour: number, minute: number, date: Date, lastDay: number | undefined): boolean {
  const minutes = date.getHours() * 60 + date.getMinutes();
  const due = hour * 60 + minute;
  if (minutes < due || minutes >= due + 120) return false;
  return lastDay !== dayStamp(date);
}

/** Moves the briefing time by `delta` minutes, wrapping around midnight. */
export function shiftTime(hour: number, minute: number, delta: number): { hour: number; minute: number } {
  const total = (((hour * 60 + minute + delta) % 1440) + 1440) % 1440;
  return { hour: Math.floor(total / 60), minute: total % 60 };
}
