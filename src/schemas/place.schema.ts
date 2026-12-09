import { z } from "zod";

export const lang = z.enum(["ko", "en"]);
const nonempty = z.string().trim().min(1);
export const localized = z.object({ ko: nonempty, en: nonempty }).strict();
export const name = localized.extend({ th: nonempty.regex(/[ก-๛]/u) });
export const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const date = z.string().date();
export const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const minute = (s: string) =>
  Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
export const interval = z
  .object({
    open: clock,
    close: clock,
    breakStart: clock.optional(),
    breakEnd: clock.optional(),
  })
  .strict()
  .refine((s) => {
    const offset = (s1: string) => (minute(s1) - minute(s.open) + 1440) % 1440;
    if (s.open === s.close || !!s.breakStart !== !!s.breakEnd) return false;
    return (
      !s.breakStart ||
      (offset(s.breakStart) > 0 &&
        offset(s.breakStart) < offset(s.breakEnd!) &&
        offset(s.breakEnd!) < offset(s.close))
    );
  }, "Invalid opening or break interval");
const intervals = z.array(interval);
const schedule = z
  .object({
    Sun: intervals,
    Mon: intervals,
    Tue: intervals,
    Wed: intervals,
    Thu: intervals,
    Fri: intervals,
    Sat: intervals,
  })
  .strict()
  .refine((week) => {
    const sorted = days
      .flatMap((day, i) =>
        week[day].map((s) => {
          const start = minute(s.open) + 1440 * i;
          return [
            start,
            start + ((minute(s.close) - minute(s.open) + 1440) % 1440),
          ];
        }),
      )
      .sort(([a], [b]) => a - b);
    return sorted.every(
      ([, end], i) => end <= (sorted[i + 1]?.[0] ?? sorted[0][0] + 10080),
    );
  }, "Overlapping weekly schedule");
const paymentState = z.enum(["yes", "no", "unknown"]);
export const venueTypeSchema = z.enum(["restaurant", "cafe"]);
export const curationTagSchema = z.enum([
  "local-regulars",
  "best-value",
  "michelin-heritage",
  "clean-comfy",
  "morning-late",
  "nomad-work",
  "serious-coffee",
  "vibe-space",
  "dessert-bakery",
]);
export const primarySignalSchema = z.enum([
  "michelin",
  "local",
  "value",
  "clean",
  "nomad",
  "coffee",
  "vibe",
  "night",
]);
const typicalSpendSchema = z
  .object({
    amount: z.number().int().min(10).max(50000),
    currency: z
      .enum(["THB", "SGD", "GBP", "AUD", "JPY", "KRW", "USD"])
      .default("THB"),
    unit: z.enum(["per_person", "drink"]).default("per_person"),
  })
  .strict();
const attributesSchema = z
  .object({
    ac: paymentState.default("unknown"),
    wifi: paymentState.default("unknown"),
    outlets: paymentState.default("unknown"),
    waiting: z.enum(["low", "moderate", "high", "unknown"]).default("unknown"),
    localRatio: z
      .enum(["high", "mixed", "tourist", "unknown"])
      .default("unknown"),
  })
  .strict();
const naverSignalsSchema = z
  .object({
    blogTotal: z.number().int().nonnegative(),
    cafeTotal: z.number().int().nonnegative(),
    webTotal: z.number().int().nonnegative(),
    trendLatest: z.number().nonnegative().optional(),
    checkedAt: date,
  })
  .strict();
const platforms = z.enum([
  "reddit_r_chiangmai",
  "michelin_bib",
  "michelin_selected",
  "thai_local_media",
  "tat_official",
  "pantip_public",
]);
// Keep this publisher list small. Additional independent newsrooms need editorial review.
const sources: Record<z.infer<typeof platforms>, Record<string, RegExp>> = {
  reddit_r_chiangmai: {
    "www.reddit.com": /^\/r\/chiangmai\/comments\/[a-z0-9]+\//i,
  },
  michelin_bib: {
    "guide.michelin.com":
      /^\/en\/chiang-mai-region\/chiang-mai\/restaurant\/[\w-]+$/,
  },
  michelin_selected: {
    "guide.michelin.com":
      /^\/en\/chiang-mai-region\/chiang-mai\/restaurant\/[\w-]+$/,
  },
  thai_local_media: {
    "www.chiangmainews.co.th": /^\/(?:[\w-]+\/)+\d+\/$/,
    "www.reviewchiangmai.com": /^\/(?!search\/)[^/]+\/$/,
    "www.chiangmaicitylife.com": /^\/(?:clg|eat-drink|citylife-articles)\/.+/i,
    "www.timeout.com": /^\/chiang-mai\/(?:restaurants|bars-and-pubs|cafes)\/.+/i,
  },
  tat_official: {
    "www.tourismthailand.org": /^\/(?:Attraction|Restaurant|Articles)\/.+/i,
  },
  pantip_public: { "pantip.com": /^\/topic\/\d+$/ },
};
const signal = z
  .object({ platform: platforms, referenceUrl: z.string().url() })
  .strict()
  .refine((s) => {
    if (!URL.canParse(s.referenceUrl)) return false;
    const u = new URL(s.referenceUrl);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      !u.search &&
      !u.hash &&
      Object.hasOwn(sources[s.platform], u.hostname) &&
      sources[s.platform][u.hostname].test(u.pathname)
    );
  }, "Expected a direct article URL from an approved publisher");
export const placeSchema = z
  .object({
    id: slug,
    cityId: z.literal("chiangmai"),
    areaId: slug,
    primaryDishId: slug,
    dishIds: z.array(slug).nonempty(),
    venueType: venueTypeSchema.default("restaurant"),
    curationTags: z.array(curationTagSchema).default([]),
    primarySignal: primarySignalSchema.optional(),
    typicalSpend: typicalSpendSchema.optional(),
    whyRecommended: localized.optional(),
    watchOuts: z.array(localized).max(4).default([]),
    attributes: attributesSchema.optional(),
    naverSignals: naverSignalsSchema.optional(),
    name,
    headline: localized,
    geo: z
      .object({
        lat: z.number().min(18.65).max(18.95),
        lng: z.number().min(98.85).max(99.1),
        coordSource: z.literal("osm"),
        referenceUrl: z
          .string()
          .regex(
            /^https:\/\/www\.openstreetmap\.org\/(node|way|relation)\/[1-9]\d*$/,
          ),
      })
      .strict(),
    localEvidence: z
      .object({
        distinctSourceCount: z.number().int().min(1),
        signals: z.array(signal).min(1),
      })
      .strict()
      .refine((e) => {
        const urls = e.signals.map((s) => s.referenceUrl);
        return (
          urls.every((u) => URL.canParse(u)) &&
          new Set(urls.map((u) => new URL(u).hostname)).size ===
            e.distinctSourceCount
        );
      }, "Count independent publishers, not URLs or Michelin distinctions"),
    ops: z
      .object({
        hoursConfirmed: z.boolean(),
        schedule,
        payment: z
          .object({
            cash: paymentState,
            promptPay: paymentState,
            card: paymentState,
            paymentNote: localized,
          })
          .strict(),
        verifiedAt: date,
        fieldVerifiedAt: date.nullable(),
      })
      .strict(),
  })
  .strict()
  .refine(
    (p) =>
      p.localEvidence.distinctSourceCount >= 2 ||
      (p.localEvidence.distinctSourceCount === 1 &&
        !!p.naverSignals &&
        p.naverSignals.blogTotal + p.naverSignals.cafeTotal >= 30),
    "Requires 2+ independent publishers (Track A) or 1 approved publisher + 30+ NAVER blog/cafe signals (Track B)",
  );
