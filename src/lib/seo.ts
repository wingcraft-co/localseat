import {venueFor} from './curation';
export const brand = {
  name: "LocalsEat",
  ko: "로컬스잇",
  description: {
    ko: "내 숙소와 현재 위치 기준, 현지인이 진짜 가는 식당",
    en: "Local-verified eats near your stay or live location",
  },
} as const;
import type { Place, Lang } from "../schemas/types";
export function pageMeta(path: string, site: URL) {
  const canonical = new URL(path, site).href;
  const alt = (l: Lang) =>
    new URL(
      path === "/"
        ? `/${l}/chiangmai/`
        : path.replace(/^\/(ko|en)\//, `/${l}/`),
      site,
    ).href;
  return {
    canonical,
    alternates: {
      ko: alt("ko"),
      en: alt("en"),
      "x-default": path === "/" ? canonical : alt("ko"),
    },
  };
}
const schema = (type: string, fields: object) => ({
  "@context": "https://schema.org",
  "@type": type,
  ...fields,
});
export const restaurant = (p: Place, l: Lang, url: string) =>
  schema(venueFor(p)==="cafe" ? "CafeOrCoffeeShop" : "Restaurant", {
    name: p.name[l],
    alternateName: p.name.th,
    url,
    description: p.headline[l],
    geo: {
      "@type": "GeoCoordinates",
      latitude: p.geo.lat,
      longitude: p.geo.lng,
    },
  });
export const itemList = (items: { name: string; url: string }[]) =>
  schema("ItemList", {
    itemListElement: items.map((x, i) => ({
      "@type": "ListItem",
      position: i + 1,
      ...x,
    })),
  });
export const breadcrumb = (items: { name: string; url: string }[]) =>
  schema("BreadcrumbList", {
    itemListElement: items.map((x, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: x.name,
      item: x.url,
    })),
  });
export const faq = (question: string, answer: string) =>
  schema("FAQPage", {
    mainEntity: [
      {
        "@type": "Question",
        name: question,
        acceptedAnswer: { "@type": "Answer", text: answer },
      },
    ],
  });
export const jsonLD = (value: unknown) =>
  JSON.stringify(value).replace(/</g, "\\u003c");
