import {
  badge,
  venueFor,
  roundTo100Krw,
  formatDetailSpend,
} from "../src/lib/curation.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  haversineKm,
  score,
  recommendationScore,
  walkMinutes,
  driveMinutes,
} from "../src/lib/score.ts";
import {
  initialOrigin,
  selectArea,
  locate,
  fromGPS,
  distanceZone,
} from "../src/lib/geo.ts";
import {
  placeCorpus,
  matchesPlaceQuery,
  normalizeQuery,
} from "../src/lib/place-search.ts";
import { hoursStatus } from "../src/lib/hours.ts";
import { buildMapsUrl, buildGoogleReviewsUrl } from "../src/lib/deeplink.ts";
import {
  parseShared,
  picksPath,
  mergePicks,
  readPicks,
  writePicks,
} from "../src/lib/shortlist.ts";
import { placeSchema } from "../src/schemas/place.schema.ts";
const places = JSON.parse(
    readFileSync("src/data/places.chiangmai.json", "utf8"),
  ),
  p = places[0],
  known = new Set(places.map((p) => p.id)),
  ids = [...known];
test("fixed KRW estimates round to the nearest hundred, minimum one hundred", () => {
  assert.deepEqual(
    [10, 149, 150, 251].map(roundTo100Krw),
    [100, 100, 200, 300],
  );
  const s = { amount: 65, currency: "THB", unit: "per_person" };
  assert.equal(formatDetailSpend(s, "ko"), "약 2,600원 (฿65, 1인 예상)");
  assert.equal(formatDetailSpend(s, "en"), "฿65 (estimated per person)");
  const drink = { ...s, amount: 90, unit: "drink" };
  assert.equal(
    formatDetailSpend(drink, "ko"),
    "약 3,600원 (฿90, 음료 한 잔 예상)",
  );
  assert.equal(formatDetailSpend(drink, "en"), "฿90 (estimated per drink)");
  assert.equal(
    formatDetailSpend({ ...s, amount: 2650, currency: "KRW" }, "ko"),
    "2,650원 (1인 예상)",
  );
});
test("badge shows localized prices and preserves source currency in its label", () => {
  const place = {
    ...p,
    primarySignal: "michelin",
    typicalSpend: { amount: 65, currency: "THB", unit: "per_person" },
  };
  assert.equal(badge(place, "ko").text, "★ ₩2,600");
  assert(badge(place, "ko").label.endsWith("약 2,600원 (฿65)"));
  assert.equal(badge(place, "en").text, "★ ฿65");
  assert(badge(place, "en").label.endsWith("฿65"));
  assert.equal(badge({ ...place, typicalSpend: undefined }, "ko").text, "★");
});
const center = { lat: 18.7883, lng: 98.9853 };
test("recommended cafes combine evidence with capped popularity", () => {
  const cafes = places
    .filter((p) => venueFor(p) === "cafe")
    .sort(
      (a, b) =>
        recommendationScore(b) - recommendationScore(a) ||
        a.id.localeCompare(b.id),
    )
    .map((p) => p.id);
  for (const id of [
    "ristr8to",
    "no-39-cafe",
    "graph-old-city",
    "fern-forest-cafe",
  ])
    assert(cafes.slice(0, 10).includes(id), id);
  assert(cafes.slice(0, 20).includes("roast8ry-lab"));
  assert.notEqual(cafes[0], "bob-coffee");
  const points = (blogTotal, michelin = false) =>
    recommendationScore({
      localEvidence: {
        distinctSourceCount: 3,
        signals: michelin ? [{ platform: "michelin_guide" }] : [],
      },
      naverSignals: { blogTotal, cafeTotal: 350 },
      ops: { hoursConfirmed: true },
    });
  assert.equal(points(3500), points(25000));
  assert.equal(points(25001), points(25000) - 0.18);
  assert.equal(points(25001, true), points(3500, true));
});

test("quick place search handles scripts, punctuation, and unordered area and dish terms", () => {
  const [city] = JSON.parse(readFileSync("src/data/cities.json", "utf8"));
  const corpus = (id) =>
    placeCorpus(
      places.find((p) => p.id === id),
      city,
    );
  assert.equal(normalizeQuery("  ＮＯ.３９   Cafe  "), "no.39 cafe");
  for (const [id, terms] of [
    ["ristr8to", ["리스트레토", "Ristr8to", "Nimman  RISTR8TO"]],
    ["no-39-cafe", ["no39", "No.39 Cafe", "ＮＯ３９"]],
    ["blue-noodle", ["블루누들", "ก๋วยเตี๋ยวเนื้อสีฟ้า", "old-city Blue"]],
    ["cherng-doi-roast-chicken", ["청더이", "Cherng-Doi"]],
  ])
    for (const term of terms) assert(matchesPlaceQuery(corpus(id), term), term);
  const blue = corpus("blue-noodle");
  assert(matchesPlaceQuery(blue, "   "));
  assert(
    matchesPlaceQuery(
      blue,
      city.dishes.find((d) => d.id === "noodle-soup").name.ko,
    ),
  );
  assert(!matchesPlaceQuery(blue, "Nimman blue"));
});

test("distance estimates and immutable evidence bands", () => {
  assert.equal(haversineKm(center, center), 0);
  assert(
    Math.abs(haversineKm({ lat: 0, lng: 0 }, { lat: 1, lng: 0 }) - 111.195) <
      0.01,
  );
  assert.equal(walkMinutes(1), 18);
  assert.equal(driveMinutes(1), 3);
  assert(score(2, true, 0) < score(3, false, 1000));
});
test("initial state has no origin; thresholds and remote coordinates are local-only", () => {
  assert.deepEqual(initialOrigin(), { mode: "none" });
  assert.deepEqual(selectArea(center), { mode: "preset", point: center });
  assert.deepEqual([50, 50.01, 299.999, 300].map(distanceZone), [
    "local",
    "outside",
    "outside",
    "remote",
  ]);
  assert.equal(fromGPS(center, center, center).mode, "gps");
  assert.deepEqual(fromGPS({ lat: 37, lng: 127 }, center, center), {
    mode: "preset",
    point: center,
    notice: "remote",
  });
});
test("one-shot geolocation and denial", async () => {
  let calls = 0;
  const ok = await locate(center, center, {
    getCurrentPosition(resolve) {
      calls++;
      resolve({ coords: { latitude: center.lat, longitude: center.lng } });
    },
  });
  assert.equal(ok.mode, "gps");
  assert.equal(calls, 1);
  assert.equal(
    (
      await locate(center, center, {
        getCurrentPosition(_, reject) {
          reject({ code: 1 });
        },
      })
    ).notice,
    "denied",
  );
});
const schedule = Object.fromEntries(
  ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => [
    day,
    day === "Sat"
      ? [
          {
            open: "22:00",
            close: "02:00",
            breakStart: "23:45",
            breakEnd: "00:10",
          },
        ]
      : [],
  ]),
);
const hours = (at, confirmed = true) =>
  hoursStatus({ schedule, hoursConfirmed: confirmed }, new Date(at + "+07:00"));
test("Bangkok midnight shift, overnight break and exclusive close", () => {
  for (const [time, state] of [
    ["2026-12-12T21:59", "closed"],
    ["2026-12-12T22:00", "open_est"],
    ["2026-12-12T23:45", "break"],
    ["2026-12-13T00:09", "break"],
    ["2026-12-13T00:10", "open_est"],
    ["2026-12-13T02:00", "closed"],
  ])
    assert.equal(hours(time), state);
});
test("unknown is never open and a closed weekday stays closed", () => {
  assert.equal(hours("2026-12-12T22:15", false), "unknown");
  assert.equal(hours("2026-12-14T22:15"), "closed");
});
test("public maps destination only; no user origin", () => {
  const u = new URL(buildMapsUrl(p, true));
  assert.equal(u.origin, "https://www.google.com");
  assert.equal(u.searchParams.get("destination"), `${p.geo.lat},${p.geo.lng}`);
  assert(!u.searchParams.has("origin"));
  assert(
    new URL(buildMapsUrl(p)).searchParams.get("query").includes(p.name.th),
  );
  const exact = new URL(buildGoogleReviewsUrl(p, "ChIJ_test_place_0001"));
  assert.equal(exact.searchParams.get("query_place_id"), "ChIJ_test_place_0001");
  assert(exact.searchParams.get("query").includes(p.name.th));
  for (const bad of [null, "", "x", "ChIJ bad/../id"])
    assert.equal(buildGoogleReviewsUrl(p, bad), buildMapsUrl(p));
});
test("sharing canonical URL caps five and ignores duplicates, invalid or unknown ids", () => {
  const input = [ids[0], "BAD", "not-known", ...ids];
  assert.equal(
    picksPath("ko", input, known),
    "/ko/chiangmai/picks/?p=" + ids.slice(0, 5).join(","),
  );
  assert.deepEqual(
    parseShared("?p=" + input.join(","), known),
    ids.slice(0, 5),
  );
  assert.deepEqual(parseShared("?p=%2Fbad", known), []);
});
test("reading shared picks never mutates storage; explicit merge keeps existing first", () => {
  let value = null;
  const store = {
    getItem: () => value,
    setItem: (_, v) => {
      value = v;
    },
  };
  writePicks([ids[5]], known, store);
  const shared = parseShared("?p=" + ids.join(","), known);
  assert.deepEqual(readPicks(known, store), [ids[5]]);
  assert.deepEqual(mergePicks([ids[5]], shared, known), [
    ids[5],
    ...ids.slice(0, 4),
  ]);
  value = "broken";
  assert.deepEqual(readPicks(known, store), []);
});
test("reject fake platforms, duplicate publishers and disguised domains", () => {
  for (const patch of [
    { platform: "osm_survey" },
    { referenceUrl: "https://www.reviewchiangmai.com.evil.invalid/news/" },
    {
      referenceUrl: "https://www.reviewchiangmai.com/other/",
      platform: "thai_local_media",
    },
  ]) {
    const x = structuredClone(p);
    Object.assign(x.localEvidence.signals[1], patch);
    assert.equal(placeSchema.safeParse(x).success, false);
  }
});
test("two-track evidence: one publisher needs 30 combined blog/cafe hits; web and trend do not count", () => {
  const x = structuredClone(p);
  x.localEvidence = {
    distinctSourceCount: 1,
    signals: [p.localEvidence.signals[0]],
  };
  x.naverSignals = {
    ...p.naverSignals,
    blogTotal: 20,
    cafeTotal: 9,
    webTotal: 500,
    trendLatest: 75,
  };
  assert.equal(placeSchema.safeParse(x).success, false);
  x.naverSignals.cafeTotal++;
  assert.equal(placeSchema.safeParse(x).success, true);
  delete x.naverSignals;
  assert.equal(placeSchema.safeParse(x).success, false);
  x.localEvidence = p.localEvidence;
  assert.equal(placeSchema.safeParse(x).success, true);
});
test("reject bad dates, intervals, unpaired or out-of-shift breaks", () => {
  for (const s of [
    { open: "00:00", close: "24:40" },
    { open: "22:00", close: "01:00", breakStart: "22:15" },
    { open: "22:00", close: "01:00", breakStart: "00:10", breakEnd: "02:00" },
  ]) {
    const x = structuredClone(p);
    x.ops.schedule.Thu = [s];
    assert.equal(placeSchema.safeParse(x).success, false);
  }
  const x = structuredClone(p);
  x.ops.verifiedAt = "2026-02-31";
  assert.equal(placeSchema.safeParse(x).success, false);
});

import {
  searchStays,
  parseGoogleMapsCoords,
  createStayOrigin,
  STAY_KEY,
} from "../src/lib/stay.ts";
import { projectChiangMai } from "../src/lib/map-projection.ts";
import { getPlaceArtUrl } from "../src/lib/place-art.ts";
import { checkResources, fontURL } from "./dist-resources.mjs";
const stays = JSON.parse(readFileSync("src/data/stays.chiangmai.json", "utf8"));
test("Stay search matches partial bilingual hotel and neighborhood names", () => {
  for (const q of ["멜리", "melia", "나이트바자", "night baz"])
    assert(searchStays(stays, q).some((s) => s.id === "melia-chiang-mai"));
  assert.equal(searchStays(stays, "산티탐").length, 2);
  assert.equal(searchStays(stays, "").length, 15);
  assert.deepEqual(searchStays(stays, "not a hotel"), []);
});
test("Parse full Maps camera URLs and direct coordinates without network access", () => {
  const expected = { ok: true, lat: 18.789, lng: 98.997 };
  for (const s of [
    "18.789, 98.997",
    "https://www.google.com/maps/place/Hotel/@18.789,98.997,16z/data=test",
  ])
    assert.deepEqual(parseGoogleMapsCoords(s), expected);
  assert(parseGoogleMapsCoords("18.65,99.10").ok);
  assert(!parseGoogleMapsCoords("18.95,99.1001").ok);
});
test("Explicitly reject short links, out-of-bounds, malformed and non-Maps URLs", () => {
  for (const [s, reason] of [
    ["https://maps.app.goo.gl/example", "short_url"],
    ["https://goo.gl/maps/sample", "short_url"],
    ["37.56,126.97", "out_of_bounds"],
    ["https://www.google.com/maps/@37.56,126.97,12z", "out_of_bounds"],
    ["18.8,", "invalid_coordinates"],
    ["https://example.org/maps/@18.8,99", "unsupported_url"],
    ["https://www.google.com@invalid.example/maps/@18.8,99", "unsupported_url"],
    ["https://www.google.com/search?q=/@18.8,99", "unsupported_url"],
  ])
    assert.deepEqual(parseGoogleMapsCoords(s), { ok: false, reason });
});
test("GPS override never writes storage; release restores saved stay, including across reload", () => {
  const mem = new Map(),
    store = {
      getItem: (k) => mem.get(k) ?? null,
      setItem: (k, v) => mem.set(k, v),
      removeItem: (k) => mem.delete(k),
    };
  const c = createStayOrigin(store),
    saved = {
      id: stays[0].id,
      label: stays[0].name.ko,
      lat: stays[0].lat,
      lng: stays[0].lng,
      source: "preset",
    };
  assert.deepEqual(c.state(), { mode: "none" });
  c.setStay(saved);
  const before = mem.get(STAY_KEY);
  assert(before);
  assert.equal(c.useGPS(center).mode, "gps");
  assert.equal(mem.get(STAY_KEY), before);
  assert.deepEqual(createStayOrigin(store).state(), {
    mode: "stay",
    stay: saved,
  });
  assert.deepEqual(c.clearGPS(), { mode: "stay", stay: saved });
  assert.equal(c.clearStay().mode, "none");
  assert.equal(mem.size, 0);
});
test("Bad stored state and denied storage degrade to in-memory recommendation/stay", () => {
  const c = createStayOrigin({
    getItem: () => "{bad",
    setItem: () => {
      throw Error();
    },
    removeItem: () => {
      throw Error();
    },
  });
  assert.equal(c.state().mode, "none");
  assert.equal(
    c.setStay({ label: "숙소", ...center, source: "url" }).mode,
    "stay",
  );
  c.clearStay();
  c.useGPS(center);
  assert.equal(c.clearGPS().mode, "none");
});
test("Projection matches RTC 390×290 canvas, north/east orientation and edge clamps", () => {
  const middle = projectChiangMai(18.821 - 145 / 7100, 98.948 + 195 / 6380);
  assert(
    Math.abs(middle.xPct - 50) < 1e-7 && Math.abs(middle.yPct - 50) < 1e-7,
  );
  assert.deepEqual(projectChiangMai(19, 98), { xPct: 4, yPct: 4 });
  assert.deepEqual(projectChiangMai(18, 100), { xPct: 96, yPct: 96 });
  for (const a of places)
    for (const b of places) {
      const A = projectChiangMai(a.geo.lat, a.geo.lng),
        B = projectChiangMai(b.geo.lat, b.geo.lng);
      if (a.geo.lng < b.geo.lng) assert(A.xPct <= B.xPct);
      if (a.geo.lat > b.geo.lat) assert(A.yPct <= B.yPct);
    }
});
test("Catalog art URLs resolve to local 4:3 SVGs", () => {
  for (const p of places)
    assert.match(
      readFileSync("public" + getPlaceArtUrl(p), "utf8"),
      /viewBox="0 0 600 450"/,
    );
  assert.equal(
    getPlaceArtUrl({ id: "uncommissioned", primaryDishId: "khao-soi" }),
    "/art/dishes/khao-soi.svg",
  );
  assert.throws(() =>
    getPlaceArtUrl({ id: "../invalid", primaryDishId: "khao-soi" }),
  );
});
test("Resource gate admits only the pinned CDN stylesheet and origin preconnect", () => {
  const verify = (html) =>
    checkResources("index.html", html, "https://localseat.wingcraft.co");
  verify(
    `<link rel="preconnect" href="https://cdn.jsdelivr.net"><link rel="stylesheet" href="${fontURL}">`,
  );
  for (const html of [
    `<script src="${fontURL}"></script>`,
    `<link rel="stylesheet" href="${fontURL.replace("1.3.9", "latest")}">`,
    '<img src="//invalid.example/x">',
    "<style>p{background:url(https://invalid.example/p)}</style>",
    '<iframe src="/"></iframe>',
  ])
    assert.throws(() => verify(html));
});

import { curationIssues } from "./validate-places.mjs";
test("curation gate rejects sparse legacy records and invented tag combinations", () => {
  const record = {
    id: "fixture",
    venueType: "restaurant",
    primarySignal: "value",
    typicalSpend: { currency: "THB", amount: 100, unit: "per_person" },
    whyRecommended: { ko: "테스트", en: "Fixture" },
    watchOuts: [{ ko: "테스트", en: "Fixture" }],
    attributes: {
      wifi: "unknown",
      ac: "unknown",
      outlets: "unknown",
      waiting: "unknown",
      localRatio: "unknown",
    },
    curationTags: ["best-value"],
    naverSignals: {
      blogTotal: 0,
      cafeTotal: 0,
      webTotal: 0,
      checkedAt: "2026-12-09",
    },
  };
  assert.deepEqual(curationIssues([record], false), []);
  for (const changed of [
    { typicalSpend: { ...record.typicalSpend, amount: 101 } },
    { venueType: "cafe" },
    { curationTags: [] },
    { curationTags: ["best-value", "best-value"] },
    { attributes: {} },
    { watchOuts: [] },
    { curationTags: ["clean-comfy"] },
    { venueType: "cafe", curationTags: ["nomad-work"] },
  ])
    assert(curationIssues([{ ...record, ...changed }], false).length > 0);
  assert(curationIssues([record]).some((s) => s.includes("vibe-space: 0/10")));
});

import { createLookup, makeBudget } from "../server/stay-proxy.mjs";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const token = "11111111-2222-4333-8444-555555555555",
  placeID = "example_hotel_id";
const call = (kind, value) => ({
  ip: "127.0.0.1",
  url: `/api/stay-${kind}?${kind === "search" ? "q" : "id"}=${encodeURIComponent(value)}&lang=en&session=${token}`,
});
const miss = { ok: false, fallback: true, items: [] };
const prediction = {
  suggestions: [
    {
      placePrediction: {
        placeId: placeID,
        text: { text: "Sample Hotel, Chiang Mai" },
        structuredFormat: {
          mainText: { text: "Sample Hotel" },
          secondaryText: { text: "Chiang Mai" },
        },
      },
    },
  ],
};
test("autocomplete and Essentials details use a single session; provider fields never escape", async () => {
  const requests = [];
  const run = createLookup({
    key: "test",
    reserve: () => true,
    upstream: async (u, o) => {
      requests.push({ u, o });
      return Response.json(
        requests.length === 1
          ? prediction
          : {
              id: placeID,
              location: { latitude: 18.8, longitude: 98.95 },
              extra: "not returned",
            },
      );
    },
  });
  assert.deepEqual(await run(call("search", "Sample")), {
    ok: true,
    items: [{ id: placeID, label: "Sample Hotel", sub: "Chiang Mai" }],
  });
  assert.deepEqual(await run(call("detail", placeID)), {
    ok: true,
    stay: { id: placeID, label: "Sample Hotel", lat: 18.8, lng: 98.95 },
  });
  assert.equal(requests.length, 2);
  const [ac, de] = requests;
  assert.equal(ac.u, "https://places.googleapis.com/v1/places:autocomplete");
  assert.deepEqual(JSON.parse(ac.o.body), {
    input: "Sample",
    languageCode: "en",
    sessionToken: token,
    locationRestriction: {
      rectangle: {
        low: { latitude: 18.65, longitude: 98.85 },
        high: { latitude: 18.95, longitude: 99.1 },
      },
    },
  });
  assert.equal(
    ac.o.headers["X-Goog-FieldMask"],
    "suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat",
  );
  assert.equal(de.o.headers["X-Goog-FieldMask"], "id,location");
  assert.equal(new URL(de.u).searchParams.get("sessionToken"), token);
  assert.deepEqual(await run(call("detail", placeID)), miss);
});
test("lookup falls back without billing on invalid, unselected, disabled or exhausted requests", async () => {
  let paid = 0;
  const fn = async () => {
    paid++;
    return Response.json({});
  };
  const run = createLookup({ key: "test", upstream: fn, reserve: () => true });
  for (const x of [
    call("search", "a"),
    call("search", "x".repeat(81)),
    call("detail", "invalid"),
    call("detail", placeID),
    { ...call("search", "hotel"), method: "POST" },
  ])
    assert.deepEqual(await run(x), miss);
  for (const opts of [{ key: "" }, { key: "on", reserve: () => false }])
    assert.deepEqual(
      await createLookup({ ...opts, upstream: fn })(call("search", "hotel")),
      miss,
    );
  assert.equal(paid, 0);
});
test("lookup rejects out-of-region, handles upstream errors and limits each IP to 30/minute", async () => {
  let t = 10000,
    calls = 0;
  const run = createLookup({
    key: "test",
    reserve: () => true,
    now: () => t,
    upstream: async (u) => {
      calls++;
      return Response.json(
        u.endsWith(":autocomplete")
          ? prediction
          : { id: placeID, location: { latitude: 0, longitude: 98.9 } },
      );
    },
  });
  await run(call("search", "hotel"));
  assert.deepEqual(await run(call("detail", placeID)), miss);
  for (let i = 0; i < 28; i++) await run(call("search", "hotel"));
  assert.deepEqual(await run(call("search", "hotel")), miss);
  assert.equal(calls, 30);
  t += 60000;
  assert((await run(call("search", "hotel"))).ok);
  const failed = createLookup({
    key: "test",
    reserve: () => true,
    upstream: async () => {
      throw Error("upstream");
    },
  });
  assert.deepEqual(await failed(call("search", "hotel")), miss);
});
test("monthly reservations: last slot, restart, two handles, UTC rollover, invalid cap fails closed", () => {
  const dir = mkdtempSync(join(tmpdir(), "stay-budget-"));
  try {
    const dec = Date.UTC(2026, 11, 31, 23),
      jan = Date.UTC(2027, 0, 1);
    mkdirSync(join(dir, "2026-12"));
    writeFileSync(join(dir, "2026-12", "8999"), "");
    const a = makeBudget(dir, "99999"),
      b = makeBudget(dir);
    assert(a(dec));
    assert(!b(dec));
    assert(!a(dec));
    assert(a(jan));
    assert(b(jan));
    assert(!makeBudget(dir, "bad")(jan));
    assert(!makeBudget(dir, "0")(jan));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

import http from "node:http";
import { symlinkSync } from "node:fs";
import { createAppHandler } from "../server/app.mjs";

test("single-server contract before the Astro build", async (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "localseat-app-"));
  const distDir = join(tmp, "dist");
  for (const path of ["ko/chiangmai/picks", "_astro", "linked-index"])
    mkdirSync(join(distDir, path), { recursive: true });
  for (const path of [
    "ko/chiangmai/index.html",
    "ko/chiangmai/picks/index.html",
    "_astro/example.js",
  ])
    writeFileSync(join(distDir, path), "fixture");
  writeFileSync(join(tmp, "package.json"), "outside");
  symlinkSync(
    join(tmp, "package.json"),
    join(distDir, "linked-index/index.html"),
  );
  symlinkSync(tmp, join(distDir, "linked-dir"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const calls = [],
    offline = createLookup();
  const server = http.createServer(
    createAppHandler({
      distDir,
      gitSha: "local-test",
      lookup: (args) => {
        calls.push(args);
        return offline(args);
      },
      tiles: async (lang) => ({ ok: true, lang }),
      photo: async ({ id, ip }) => ({ ok: true, id, local: ip === "127.0.0.1" }),
    }),
  );
  await new Promise((ok, fail) =>
    server.once("error", fail).listen(0, "127.0.0.1", ok),
  );
  t.after(() => new Promise((ok) => server.close(ok)));
  // Supply the raw origin-form target: fetch/URL would remove the dot segments.
  const send = (path, method = "GET", headers = {}) =>
    new Promise((ok, fail) => {
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port: server.address().port,
          path,
          method,
          headers,
        },
        (res) => {
          let body = "";
          res.setEncoding("utf8");
          res.on("data", (s) => (body += s));
          res.on("end", () =>
            ok({ status: res.statusCode, h: res.headers, body }),
          );
        },
      );
      req.on("error", fail);
      req.end();
    });
  const health = await send("/api/health");
  assert.equal(health.status, 200);
  assert.equal(health.h["cache-control"], "no-store");
  assert.deepEqual(JSON.parse(health.body), {
    ok: true,
    service: "localseat",
    version: "local-test",
  });
  for (const [path, body] of [
    ["/api/map-tiles?lang=ko", { ok: true, lang: "ko" }],
    ["/api/map-tiles?lang=en", { ok: true, lang: "en" }],
    ["/api/map-tiles?lang=th", { ok: false }],
    ["/api/map-tiles?lang=ko&x=1", { ok: false }],
    ["/api/map-tiles", { ok: false }],
    ["/api/place-photo?id=ChIJabcdefghij", { ok: true, id: "ChIJabcdefghij", local: true }],
    ["/api/place-photo?id=a&id=b", { ok: false }],
    ["/api/place-photo?id=ChIJabcdefghij&w=1", { ok: false }],
    ["/api/place-photo", { ok: false }],
  ]) {
    const r = await send(path);
    assert.equal(r.status, 200);
    assert.equal(r.h["cache-control"], "no-store");
    assert.deepEqual(JSON.parse(r.body), body);
  }
  const head = await send("/api/health", "HEAD");
  assert.equal(head.status, 200);
  assert.equal(head.body, "");
  assert.equal(head.h["content-length"], health.h["content-length"]);
  const home = await send("/ko/chiangmai/");
  assert.equal(home.status, 200);
  assert.equal(home.body, "fixture");
  assert.equal(home.h["content-type"], "text/html; charset=utf-8");
  assert.equal(home.h["cache-control"], "no-cache");
  assert.equal(home.h["x-content-type-options"], "nosniff");
  assert.equal(home.h["x-frame-options"], "DENY");
  assert.equal(home.h["referrer-policy"], "strict-origin-when-cross-origin");
  const redirect = await send("/ko/chiangmai?a=1");
  assert.equal(redirect.status, 308);
  assert.equal(redirect.h.location, "/ko/chiangmai/?a=1");
  const picks = await send("/ko/chiangmai/picks/");
  assert.equal(picks.status, 200);
  assert.equal(picks.h["x-robots-tag"], "noindex, follow");
  assert.equal(picks.h["cache-control"], "no-cache");
  const asset = await send("/_astro/example.js");
  assert.equal(asset.status, 200);
  assert.equal(asset.h["cache-control"], "public, max-age=31536000, immutable");
  for (const path of [
    "/../package.json",
    "/%2e%2e/package.json",
    "/linked-index/",
    "/linked-dir/package.json",
  ])
    assert.ok([403, 404].includes((await send(path)).status), path);
  for (const path of ["/api/stay-search", "/api/stay-detail"]) {
    const r = await send(path, "GET", {
      "X-Forwarded-For": "::ffff:192.0.2.1, 127.0.0.1",
    });
    assert.equal(r.status, 200);
    assert.deepEqual(JSON.parse(r.body), {
      ok: false,
      fallback: true,
      items: [],
    });
    assert.equal(r.h["cache-control"], "no-store");
    assert.deepEqual(calls.at(-1), {
      url: path,
      method: "GET",
      ip: "192.0.2.1",
    });
  }
  assert.equal((await send("/api/health", "POST")).status, 405);
});

import { createTileSessions, STYLES } from "../server/map-tiles.mjs";
test("map tile sessions: disabled without key, one shared request, early renewal, failure backoff", async () => {
  const key = "test_browser_key_123";
  assert.deepEqual(await createTileSessions()("ko"), { ok: false });
  let t = Date.UTC(2026, 11, 10),
    n = 0,
    fail = false;
  const requests = [];
  const tiles = createTileSessions({
    key,
    now: () => t,
    upstream: async (u, o) => {
      requests.push({ u, o, body: JSON.parse(o.body) });
      await new Promise((r) => setTimeout(r, 5));
      if (fail) return new Response("{}", { status: 429 });
      return Response.json({
        session: `session_token_${++n}`,
        expiry: String(t / 1000 + 14 * 86400),
      });
    },
  });
  assert.deepEqual(await tiles("th"), { ok: false });
  const [a, b] = await Promise.all([tiles("ko"), tiles("ko")]);
  assert.deepEqual(a, b);
  assert.equal(requests.length, 1);
  assert.equal(a.ok, true);
  assert.equal(a.session, "session_token_1");
  assert.equal(a.key, key);
  const r = requests[0];
  assert.equal(r.u, "https://tile.googleapis.com/v1/createSession");
  assert.equal(r.o.method, "POST");
  assert.equal(r.o.headers["X-Goog-Api-Key"], key);
  assert.deepEqual(r.body, {
    mapType: "roadmap",
    language: "ko-KR",
    region: "KR",
    scale: "scaleFactor2x",
    highDpi: true,
    styles: STYLES,
  });
  assert.equal((await tiles("en")).session, "session_token_2");
  t += 12 * 86400000;
  assert.equal((await tiles("ko")).session, "session_token_1");
  // Inside the last day: answer with the valid token, renew in the background.
  t += 86400000 + 1;
  assert.equal((await tiles("ko")).session, "session_token_1");
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((await tiles("ko")).session, "session_token_3");
  // A failed renewal keeps the still-valid token and waits before retrying.
  t += 13 * 86400000;
  fail = true;
  const before = requests.length;
  assert.equal((await tiles("ko")).session, "session_token_3");
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((await tiles("ko")).session, "session_token_3");
  assert.equal(requests.length, before + 1);
  // Expired and Google still failing: no token, one attempt per backoff window.
  t += 86400000;
  assert.deepEqual(await tiles("ko"), { ok: false });
  assert.deepEqual(await tiles("ko"), { ok: false });
  assert.equal(requests.length, before + 2);
  t += 300001;
  fail = false;
  assert.equal((await tiles("ko")).ok, true);
});

import { createPhotoLookup } from "../server/place-photo.mjs";
test("place photo: catalog IDs only, free details then one capped photo call, safe output", async () => {
  const id = "ChIJ_test_place_0001",
    key = "test_server_key_123",
    ip = "203.0.113.9";
  const calls = [];
  let reserved = 0,
    allow = true,
    photos = [
      {
        name: `places/${id}/photos/AbCdEf_123-xyz`,
        authorAttributions: [
          { displayName: " Jane <b> ", uri: "https://maps.google.com/maps/contrib/1" },
          { displayName: "Evil", uri: "javascript:alert(1)" },
        ],
      },
    ],
    photoUri = "https://lh3.googleusercontent.com/p/abc=w800";
  const upstream = async (url, opts) => {
    calls.push({ url, mask: opts.headers["X-Goog-FieldMask"] });
    assert.equal(opts.headers["X-Goog-Api-Key"], key);
    assert.equal(opts.redirect, "error");
    if (url.endsWith("/media?maxWidthPx=800&skipHttpRedirect=true"))
      return { ok: true, json: async () => ({ photoUri }) };
    return { ok: true, json: async () => ({ photos }) };
  };
  const look = createPhotoLookup({
    key,
    known: new Set([id]),
    reserve: () => (allow ? (reserved++, true) : false),
    upstream,
  });
  assert.deepEqual(await createPhotoLookup()({ id, ip }), { ok: false });
  for (const bad of [
    { id: "ChIJ_not_in_catalog", ip },
    { id: "../../etc", ip },
    { id, ip: "unknown" },
  ])
    assert.deepEqual(await look(bad), { ok: false });
  assert.equal(calls.length, 0);
  const r = await look({ id, ip });
  assert.deepEqual(r, {
    ok: true,
    uri: photoUri,
    attributions: [
      { name: "Jane <b>", uri: "https://maps.google.com/maps/contrib/1" },
      { name: "Evil", uri: "" },
    ],
  });
  assert.deepEqual(calls[0], {
    url: `https://places.googleapis.com/v1/places/${id}`,
    mask: "photos",
  });
  assert.equal(calls[1].url, `https://places.googleapis.com/v1/places/${id}/photos/AbCdEf_123-xyz/media?maxWidthPx=800&skipHttpRedirect=true`);
  assert.equal(calls[1].mask, undefined);
  assert.equal(reserved, 1);
  // Budget exhausted: no billed media call.
  allow = false;
  calls.length = 0;
  assert.deepEqual(await look({ id, ip: "203.0.113.10" }), { ok: false });
  assert.equal(calls.length, 1);
  allow = true;
  // A photo name for another place, or a non-Google image host, is refused.
  photos = [{ name: "places/ChIJ_other_place_01/photos/AbCdEf_123" }];
  assert.deepEqual(await look({ id, ip: "203.0.113.11" }), { ok: false });
  photos = [{ name: `places/${id}/photos/AbCdEf_123-xyz` }];
  photoUri = "https://evil.example/x.jpg";
  assert.deepEqual(await look({ id, ip: "203.0.113.12" }), { ok: false });
  // Per-IP rate limit: 20 a minute.
  photoUri = "https://lh3.googleusercontent.com/p/abc=w800";
  let okCount = 0;
  for (let i = 0; i < 25; i++) if ((await look({ id, ip: "198.51.100.1" })).ok) okCount++;
  assert.equal(okCount, 20);
});
