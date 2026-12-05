export function calendarDays(year: number, month: number): (number | null)[] {
  const leading = (new Date(year, month, 1).getDay() + 6) % 7;
  return [...Array<null>(leading).fill(null), ...Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, i) => i + 1)];
}
