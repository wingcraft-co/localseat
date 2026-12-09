import type { Place, Interval } from "../schemas/types";
const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const fmt = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Bangkok",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const minute = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
function during(s: Interval, now: number) {
  const start = minute(s.open),
    offset = (t: string) => (minute(t) - start + 1440) % 1440,
    elapsed = now - start;
  if (elapsed < 0 || elapsed >= offset(s.close)) return null;
  return s.breakStart &&
    s.breakEnd &&
    elapsed >= offset(s.breakStart) &&
    elapsed < offset(s.breakEnd)
    ? "break"
    : "open_est";
}
export function hoursStatus(
  {
    hoursConfirmed,
    schedule,
  }: Pick<Place["ops"], "hoursConfirmed" | "schedule">,
  at = new Date(),
) {
  if (!hoursConfirmed) return "unknown";
  const parts = Object.fromEntries(
    fmt.formatToParts(at).map((p) => [p.type, p.value]),
  );
  const i = days.findIndex((day) => day === parts.weekday),
    m = Number(parts.hour) * 60 + Number(parts.minute);
  for (const back of [0, 1])
    for (const s of schedule[days[(i - back + 7) % 7]]) {
      const status = during(s, m + 1440 * back);
      if (status) return status;
    }
  return "closed";
}
