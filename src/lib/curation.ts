import raw from "../data/places.chiangmai.json" with { type: "json" };
import type {
  CurationTag,
  Lang,
  Place,
  PrimarySignal,
  VenueType,
} from "../schemas/types";

export const tabs = {
  restaurant: { ko: "식당", en: "Food" },
  cafe: { ko: "카페", en: "Cafés" },
} as const;
export const groups: Record<VenueType, CurationTag[]> = {
  restaurant: [
    "local-regulars",
    "best-value",
    "michelin-heritage",
    "clean-comfy",
    "morning-late",
  ],
  cafe: ["nomad-work", "serious-coffee", "vibe-space", "dessert-bakery"],
};
export const labels: Record<CurationTag, Record<Lang, string>> = {
  "local-regulars": { ko: "현지인 단골", en: "Local favorites" },
  "best-value": { ko: "가성비 한 끼", en: "Good value" },
  "michelin-heritage": { ko: "미쉐린 노포", en: "Michelin & heritage" },
  "clean-comfy": { ko: "깔끔 쾌적", en: "Clean & comfy" },
  "morning-late": { ko: "아침/야식", en: "Early & late" },
  "nomad-work": { ko: "노마드 작업", en: "Work-friendly" },
  "serious-coffee": { ko: "커피에 진심", en: "Specialty coffee" },
  "vibe-space": { ko: "분위기 공간", en: "Atmosphere" },
  "dessert-bakery": { ko: "디저트", en: "Dessert" },
};
// Parsing supplies a default restaurant type. Infer only for legacy records,
// never override an explicit editorial classification.
const legacy = new Set(
  (raw as Array<{ id: string; venueType?: string }>)
    .filter((p) => !p.venueType)
    .map((p) => p.id),
);
export const venueFor = (p: Place): VenueType =>
  legacy.has(p.id) && p.primaryDishId === "local-coffee-sweets"
    ? "cafe"
    : p.venueType;
export const michelin = (p: Place) =>
  p.localEvidence.signals.some((s) => s.platform.startsWith("michelin_"));
export function tagsFor(p: Place): CurationTag[] {
  if (p.curationTags.length) return p.curationTags;
  const tags: CurationTag[] = [];
  if (venueFor(p) === "restaurant") {
    if (michelin(p)) tags.push("michelin-heritage");
    if (p.primaryDishId === "night-street-suki") tags.push("morning-late");
    if (p.attributes?.localRatio === "high") tags.push("local-regulars");
  } else if (p.attributes?.wifi === "yes" && p.attributes.outlets === "yes")
    tags.push("nomad-work");
  return tags;
}
const symbols = {
  THB: "฿",
  SGD: "S$",
  GBP: "£",
  AUD: "A$",
  JPY: "¥",
  KRW: "₩",
  USD: "$",
};
type Spend = NonNullable<Place["typicalSpend"]>;
// Fixed planning estimates (KRW per local currency unit), not live FX quotes.
const KRW_PER_UNIT: Record<Spend["currency"], number> = {
  THB: 40,
  SGD: 1050,
  GBP: 1800,
  AUD: 930,
  JPY: 9,
  KRW: 1,
  USD: 1400,
};
export const roundTo100Krw = (won: number) =>
  Math.max(100, Math.round(won / 100) * 100);
const wonAmount = (s: Spend) =>
  (s.currency === "KRW"
    ? s.amount
    : roundTo100Krw(s.amount * KRW_PER_UNIT[s.currency])
  ).toLocaleString("ko-KR");
export const formatSpend = (s: Spend) =>
  symbols[s.currency] + s.amount.toLocaleString("en-US");
function wonDescription(s: Spend, unit?: string) {
  const native = s.currency === "KRW";
  const info = [native ? "" : formatSpend(s), unit].filter(Boolean).join(", ");
  return `${native ? "" : "약 "}${wonAmount(s)}원${info ? ` (${info})` : ""}`;
}
export function formatDetailSpend(s: Spend, l: Lang) {
  const drink = s.unit === "drink";
  return l === "ko"
    ? wonDescription(s, drink ? "음료 한 잔 예상" : "1인 예상")
    : `${formatSpend(s)} (${drink ? "estimated per drink" : "estimated per person"})`;
}
const signals: Record<PrimarySignal, [string, string, string]> = {
  michelin: ["★", "미쉐린 가이드 수록", "Michelin-listed"],
  local: ["♥", "현지인 단골", "Local favorite"],
  value: ["", "가성비", "Good value"],
  clean: ["✦", "깔끔 쾌적", "Clean & comfy"],
  nomad: ["💻", "작업하기 좋은 곳", "Work-friendly"],
  coffee: ["☕", "커피", "Coffee"],
  vibe: ["✦", "분위기", "Atmosphere"],
  night: ["☾", "아침/야식", "Early or late"],
};
export function badge(p: Place, l: Lang) {
  const sig = p.primarySignal ?? (michelin(p) ? "michelin" : undefined),
    [icon, ko, en] = sig ? signals[sig] : ["", "", ""];
  const spend = p.typicalSpend,
    price = spend
      ? l === "ko"
        ? `₩${wonAmount(spend)}`
        : formatSpend(spend)
      : "",
    fallback = venueFor(p) === "cafe" ? "☕" : "🍴";
  return {
    text: price ? [icon, price].filter(Boolean).join(" ") : icon || fallback,
    label: [
      p.name[l],
      l === "ko" ? ko : en,
      spend
        ? l === "ko"
          ? wonDescription(spend)
          : price
        : l === "ko"
          ? "가격 미확인"
          : "Price unconfirmed",
    ]
      .filter(Boolean)
      .join(", "),
  };
}
