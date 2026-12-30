import type { City, Place } from "../schemas/types";

export const normalizeQuery = (text: string) =>
  text.normalize("NFKC").toLowerCase().trim().replace(/\s+/gu, " ");

const compact = (text: string) => text.replace(/[^\p{L}\p{N}]+/gu, "");

export function placeCorpus(p: Place, city: City) {
  const area = city.areas.find((a) => a.id === p.areaId);
  const dishes = city.dishes.filter((d) => p.dishIds.includes(d.id));
  return compact(
    normalizeQuery(
      [
        p.name.ko,
        p.name.en,
        p.name.th,
        p.id,
        p.headline.ko,
        p.headline.en,
        p.areaId,
        area?.name.ko,
        area?.name.en,
        ...dishes.flatMap((d) => [d.name.ko, d.name.en]),
      ].join(" "),
    ),
  );
}

export function matchesPlaceQuery(corpus: string, query: string) {
  const normalized = normalizeQuery(query);
  return (
    !normalized ||
    corpus.includes(compact(normalized)) ||
    normalized.split(" ").every((token) => corpus.includes(compact(token)))
  );
}
