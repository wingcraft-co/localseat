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
