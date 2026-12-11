// The SSG build injects the actual asset names; unbundled Node verification reads the same directory.
declare const __DEDICATED_ART__: string[];
const dedicatedIds = new Set(
  typeof __DEDICATED_ART__ !== "undefined"
    ? __DEDICATED_ART__
    : (process.getBuiltinModule("node:fs") as typeof import("node:fs"))
        .readdirSync("public/art/places")
        .filter((f) => f.endsWith(".svg"))
        .map((f) => f.slice(0, -4)),
);
import type { Place } from "../schemas/types";

/** SSG only: prefer a commissioned illustration, otherwise share one category still life. */
export function getPlaceArtUrl({
  id,
  primaryDishId,
}: Pick<Place, "id" | "primaryDishId">) {
  const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  if (!slug.test(id) || !slug.test(primaryDishId))
    throw new TypeError("Invalid art key");
  const dedicated = `/art/places/${id}.svg`;
  return dedicatedIds.has(id) ? dedicated : `/art/dishes/${primaryDishId}.svg`;
}

import dishPhotos from "../data/dish-photos.json" with { type: "json" };
import googlePlaces from "../data/google-places.chiangmai.json" with { type: "json" };
export type DishPhoto = {
  file: string;
  alt: { ko: string; en: string };
  author: string;
  license: string;
  licenseUrl: string | null;
  source: string;
};
const photoByPlace = dishPhotos.places as Record<string, string>;
const photos = dishPhotos.photos as Record<string, DishPhoto>;
/** SSG only: a real (Commons-licensed) photo of the place's signature dish. */
export function getPlacePhoto({ id }: Pick<Place, "id">): DishPhoto | null {
  const key = photoByPlace[id];
  return key ? (photos[key] ?? null) : null;
}
/** Every dish photo once, for the credits list. */
export const allDishPhotos = (): DishPhoto[] => Object.values(photos);
/** Google place ID (stored indefinitely under the Maps terms), when matched. */
export const getGooglePlaceId = ({ id }: Pick<Place, "id">): string | null =>
  (googlePlaces.places as Record<string, string>)[id] ?? null;
