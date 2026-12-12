import { staySchema, stayAreas } from "../src/schemas/stay.schema.ts";
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import {
  placeSchema,
  name,
  curationTagSchema,
} from "../src/schemas/place.schema.ts";
import { haversineKm } from "../src/lib/score.ts";
import { scan } from "./guards.mjs";
const load = (file) => {
  const raw = readFileSync("src/data/" + file, "utf8");
  scan(raw, file, true);
  return JSON.parse(raw);
};
// Check raw fields before Zod defaults; a schema-valid W2-A record is not W2-B-ready.
const cafeTags = new Set([
  "nomad-work",
  "serious-coffee",
  "vibe-space",
  "dessert-bakery",
]);
export function curationIssues(rows, distributions = true) {
  const errors = [],
    tally = new Map(curationTagSchema.options.map((t) => [t, 0]));
  for (const p of rows) {
    const err = (m) => errors.push(`${p.id}: ${m}`),
      tags = p.curationTags ?? [],
      spend = p.typicalSpend;
    for (const k of [
      "venueType",
      "primarySignal",
      "whyRecommended",
      "watchOuts",
      "attributes",
      "naverSignals",
    ])
      if (!p[k]) err(`missing ${k}`);
    if (
      tags.length < 1 ||
      tags.length > 3 ||
      new Set(tags).size !== tags.length
    )
      err("expected 1–3 distinct curationTags");
    if (!p.watchOuts?.length || p.watchOuts.length > 3)
      err("expected 1–3 watchOuts");
    if (
      spend &&
      (spend.currency !== "THB" ||
        !["per_person", "drink"].includes(spend.unit))
    )
      err("expected explicit THB spend and unit");
    for (const t of tags) {
      if (
        !tally.has(t) ||
        (t !== "clean-comfy" && cafeTags.has(t) !== (p.venueType === "cafe"))
      )
        err(`invalid ${t} for ${p.venueType}`);
      else tally.set(t, tally.get(t) + 1);
    }
    if (
      tags.includes("best-value") &&
      (!spend || spend.amount > 100 || spend.unit !== "per_person")
    )
      err("best-value requires confirmed per-person spend ≤ ฿100");
    if (
      tags.includes("nomad-work") &&
      (p.attributes?.wifi !== "yes" || p.attributes?.outlets !== "yes")
    )
      err("nomad-work requires verified Wi-Fi and outlets");
    if (tags.includes("clean-comfy") && p.attributes?.ac !== "yes")
      err("clean-comfy requires verified A/C");
    if (
      p.attributes &&
      !["ac", "wifi", "outlets", "waiting", "localRatio"].every((k) =>
        Object.hasOwn(p.attributes, k),
      )
    )
      err("incomplete attributes");
  }
  if (distributions) {
    const c = rows.filter((p) => p.venueType === "cafe").length,
      r = rows.filter((p) => p.venueType === "restaurant").length;
    if (
      rows.filter((p) => p.typicalSpend).length < Math.ceil(rows.length * 0.7)
    )
      errors.push("fewer than 70% verified price anchors");
    if (
      rows.filter((p) => p.ops?.hoursConfirmed).length <
      Math.ceil(rows.length * 0.5)
    )
      errors.push("fewer than 50% confirmed weekly schedules");
    if (
      rows.length !== 120 ||
      c < 20 ||
      c > 55 ||
      r < 40 ||
      r > 115
    )
      errors.push(
        `venue balance: ${rows.length} total, ${r} restaurants, ${c} cafes`,
      );
    const targets = { "clean-comfy": 12, "dessert-bakery": 11 };
    for (const [t, n] of tally) {
      const min = targets[t] ?? 10;
      if (n < min) errors.push(`${t}: ${n}/${min}`);
    }
    // Batch 2: keep the existing restaurant and cafe floors where stricter.
    for (const [id, min, max, minR, minC] of [
      ["old-city", 24, 28, 14, 8],
      ["nimman", 24, 28, 13, 7],
      ["santitham", 16, 20, 0, 5],
      ["chang-phuak", 14, 17, 0, 0],
      ["chang-moi-warorot", 22, 26, 0, 0],
      ["suthep-cmu", 15, 18, 0, 0],
    ]) {
      const area = rows.filter((p) => p.areaId === id);
      const restaurants = area.filter((p) => p.venueType === "restaurant").length;
      const cafes = area.filter((p) => p.venueType === "cafe").length;
      if (area.length < min || area.length > max || restaurants < minR || cafes < minC)
        errors.push(
          `${id}: ${area.length} venues (${restaurants}R/${cafes}C), expected ${min}-${max} with at least ${minR}R/${minC}C`,
        );
    }
  }
  return errors;
}
function main() {
  for (const f of readdirSync("src/data").filter((f) => f.endsWith(".json"))) {
    const raw = readFileSync("src/data/" + f, "utf8");
    assert(
      !raw.includes("\u00b7") &&
        !JSON.stringify(JSON.parse(raw)).includes("\u00b7"),
      f + ": middle dot is forbidden",
    );
  }
  const [city] = load("cities.json"),
    phrases = load("phrases.th.json"),
    raw = load("places.chiangmai.json");
  const result = placeSchema.array().safeParse(raw);
  if (!result.success)
    throw Error(
      "Invalid place data at: " +
        result.error.issues.map((x) => x.path.join(".")).join(", "),
    );
  const unique = (rows, key) =>
    new Set(rows.map((r) => r[key])).size === rows.length;
  const equalIds = (rows, ids) =>
    assert.deepEqual(rows.map((r) => r.id).sort(), ids.split(" ").sort());
  equalIds(
    city.areas,
    "old-city nimman santitham chang-phuak chang-moi-warorot suthep-cmu",
  );
  equalIds(
    city.dishes,
    "khao-soi northern-lanna noodle-soup rice-one-plate night-street-suki isaan-grilled local-coffee-sweets",
  );
  assert(phrases.length >= 10 && unique(phrases, "id"));
  for (const { ko, en, th } of [
    ...city.areas.map((x) => x.name),
    ...city.dishes.map((x) => x.name),
    ...phrases,
  ])
    assert(name.safeParse({ ko, en, th }).success);
  const rawStays = load("stays.chiangmai.json");
  const stays = staySchema.array().length(15).safeParse(rawStays);
  assert(
    stays.success && unique(rawStays, "id") && unique(rawStays, "referenceUrl"),
    "Invalid stay catalog",
  );
  assert.deepEqual(
    new Set(rawStays.map((s) => s.areaId)),
    new Set(Object.keys(stayAreas)),
  );
  const places = result.data,
    areaIds = new Set(places.map((p) => p.areaId));
  assert.equal(areaIds.size, 6);
  assert(unique(places, "id"));
  assert(
    new Set(places.map((p) => p.geo.referenceUrl)).size === places.length,
    "Duplicate OSM venue",
  );
  for (const area of city.areas)
    assert(
      places.filter((p) => p.areaId === area.id).length >= 8,
      `${area.id}: fewer than eight venues`,
    );
  for (const [label, lat, lng] of [
    ["old-city-south", 18.7847, 98.9887],
    ["old-city-center", 18.7883, 98.9853],
    ["nimman", 18.7985, 98.9675],
    ["chang-moi", 18.7875, 99.0005],
    ["santitham", 18.8048, 98.9765],
  ]) {
    const near = places.filter((p) => haversineKm(p.geo, { lat, lng }) <= 1.15);
    assert(
      near.filter((p) => p.venueType === "restaurant").length >= 8 &&
        near.filter((p) => p.venueType === "cafe").length >= 4,
      `${label}: 1.15km density below 8 restaurants + 4 cafes`,
    );
  }
  for (const dish of city.dishes)
    assert(
      places.filter((p) => p.primaryDishId === dish.id).length >= 4,
      `${dish.id}: fewer than four primary venues`,
    );
  for (const p of places) {
    const area = city.areas.find((a) => a.id === p.areaId);
    assert(
      area && haversineKm(p.geo, area.center) <= 4,
      `${p.id}: area mismatch`,
    );
    assert(
      p.dishIds.includes(p.primaryDishId) &&
        p.dishIds.every((id) => city.dishes.some((d) => d.id === id)),
    );
    assert(
      !p.ops.hoursConfirmed ||
        Object.values(p.ops.schedule).some((s) => s.length),
    );
  }
  // Dish photos and Google place IDs must cover exactly the active catalog.
  const ids = new Set(places.map((p) => p.id));
  const dish = load("dish-photos.json");
  const LICENSE =
    /^(?:CC0|Public domain|CC BY(?:-SA)? (?:2\.0|2\.5|3\.0|4\.0))$/;
  for (const [key, ph] of Object.entries(dish.photos)) {
    assert(/^[a-z0-9-]+$/.test(key), `${key}: bad photo key`);
    assert.equal(ph.file, `/photos/dishes/${key}.webp`, `${key}: file path`);
    assert(readdirSync("public/photos/dishes").includes(`${key}.webp`), `${key}: missing file`);
    assert(LICENSE.test(ph.license), `${key}: license ${ph.license}`);
    assert(ph.license.startsWith("CC BY") ? /^https:\/\/creativecommons\.org\//.test(ph.licenseUrl ?? "") : true, `${key}: license URL`);
    assert(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(ph.source), `${key}: source`);
    assert(ph.author && ph.author.length <= 120 && ph.alt?.ko && ph.alt?.en, `${key}: credit`);
  }
  assert.deepEqual(new Set(Object.keys(dish.places)), ids, "dish photo for every place");
  for (const [id, key] of Object.entries(dish.places))
    assert(dish.photos[key], `${id}: unknown photo ${key}`);
  assert.equal(readdirSync("public/photos/dishes").length, Object.keys(dish.photos).length, "unused dish photo files");
  const gp = load("google-places.chiangmai.json").places;
  assert.deepEqual(new Set(Object.keys(gp)), ids, "Google place ID for every place");
  for (const [id, pid] of Object.entries(gp))
    assert(typeof pid === "string" && /^ChIJ[A-Za-z0-9_-]{23}$/.test(pid), `${id}: bad Google place ID`);
  assert.equal(new Set(Object.values(gp)).size, Object.keys(gp).length, "duplicate Google place ID");
  const issues = curationIssues(raw);
  if (issues.length) throw Error(issues.join("\n"));
  console.log(
    `${places.length} places, ${rawStays.length} stays, ${areaIds.size} neighborhoods, ${city.dishes.length} categories, ${phrases.length} phrases: valid`,
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
