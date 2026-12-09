import type { Lang } from "../schemas/types";
export const events = [
  "map_open",
  "menu_show_local",
  "share_shortlist",
  "gps_sort",
  "area_filter",
] as const;
export function track(event: (typeof events)[number], lang: Lang) {
  if (!events.includes(event) || !["ko", "en"].includes(lang)) return;
  // No catch-all payload. Do not forward coordinates, shared IDs, query strings or browser location.
  (window as Window & { gtag?: (...args: unknown[]) => void }).gtag?.(
    "event",
    event,
    {
      city: "chiangmai",
      lang,
      page_location: location.origin + location.pathname,
      page_referrer: "",
    },
  );
}
