import type { Place } from "../schemas/types";
export function buildMapsUrl(place: Pick<Place, "name" | "geo">, walk = false) {
  const params = new URLSearchParams({ api: "1" });
  if (walk) {
    params.set("destination", `${place.geo.lat},${place.geo.lng}`);
    params.set("travelmode", "walking");
  } else params.set("query", `${place.name.th} ${place.name.en} Chiang Mai`);
  return `https://www.google.com/maps/${walk ? "dir" : "search"}/?${params}`;
}

// Search rather than storing provider reviews or assuming a stable review URL.
// With a matched place ID, Google Maps opens exactly that listing (photos, reviews).
export function buildGoogleReviewsUrl(
  p: Pick<Place, "name" | "geo">,
  placeId?: string | null,
) {
  if (!placeId || !/^[A-Za-z0-9_-]{10,128}$/.test(placeId)) return buildMapsUrl(p);
  const params = new URLSearchParams({
    api: "1",
    query: `${p.name.th} ${p.name.en}`,
    query_place_id: placeId,
  });
  return `https://www.google.com/maps/search/?${params}`;
}
export function buildNaverVerifyUrl(
  p: Pick<Place, "name">,
  lang: "ko" | "en" = "ko",
) {
  return lang === "ko"
    ? `https://search.naver.com/search.naver?${new URLSearchParams({ where: "view", query: `치앙마이 ${p.name.ko}` })}`
    : `https://www.reddit.com/r/chiangmai/search/?${new URLSearchParams({ q: p.name.en, restrict_sr: "1" })}`;
}
