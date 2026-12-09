import { localizedCopy } from "./display-text";
import cities from "../data/cities.json";
import raw from "../data/places.chiangmai.json";
import { placeSchema } from "../schemas/place.schema";
import { score } from "./score";
export const city = localizedCopy(cities[0]);
export const langs = ["ko", "en"] as const;
export const places = placeSchema
  .array()
  .parse(localizedCopy(raw))
  .sort(
    (a, b) =>
      score(b.localEvidence.distinctSourceCount, !!b.ops.fieldVerifiedAt) -
        score(a.localEvidence.distinctSourceCount, !!a.ops.fieldVerifiedAt) ||
      a.id.localeCompare(b.id),
  );
export const routePaths = () => [
  "/",
  ...langs.flatMap((l) => {
    const base = `/${l}/chiangmai/`;
    return [
      base,
      ...city.areas.map((a) => base + "area/" + a.id + "/"),
      ...city.dishes.map((d) => base + "dish/" + d.id + "/"),
      ...places.map((p) => base + "place/" + p.id + "/"),
    ];
  }),
];

import rawStays from "../data/stays.chiangmai.json";
import { staySchema } from "../schemas/stay.schema";
export const stays = staySchema.array().parse(localizedCopy(rawStays));
export { getPlaceArtUrl } from "./place-art";
export { projectChiangMai } from "./map-projection";
