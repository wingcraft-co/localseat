import { getPlaceArtUrl, allDishPhotos } from "../src/lib/place-art.ts";
import { readdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { scan } from "./guards.mjs";
import { checkResources } from "./dist-resources.mjs";
const base = new URL(
  process.env.PUBLIC_BASE_URL || "https://localseat.wingcraft.co",
).origin;
const data = (f) => JSON.parse(readFileSync(`src/data/${f}.json`));
const [city] = data("cities"),
  places = data("places.chiangmai"),
  paths = ["/"];
for (const l of ["ko", "en"]) {
  const base = `/${l}/chiangmai/`;
  paths.push(
    base,
    base + "picks/",
    ...city.areas.map((a) => base + "area/" + a.id + "/"),
    ...city.dishes.map((d) => base + "dish/" + d.id + "/"),
    ...places.map((p) => base + "place/" + p.id + "/"),
  );
}
const required = new Set([
  ...paths.map((p) => p.slice(1) + "index.html"),
  "maps/chiangmai-terrain.svg",
  "leaflet-map.js",
  ...places.map((p) => getPlaceArtUrl(p).slice(1)),
  ...city.dishes.map((d) => `art/dishes/${d.id}.svg`),
  ...allDishPhotos().map((ph) => ph.file.slice(1)),
  "sitemap.xml",
  "robots.txt",
  "llms.txt",
]);
function walk(dir = "") {
  for (const ent of readdirSync("dist/" + dir, { withFileTypes: true })) {
    const f = dir + ent.name;
    if (
      ent.name.startsWith(".") ||
      ent.name === "worker" ||
      ent.isSymbolicLink()
    )
      throw Error("Forbidden dist entry");
    if (ent.isDirectory()) {
      walk(f + "/");
      continue;
    }
    if (
      !ent.isFile() ||
      (!required.has(f) && !/^_astro\/[\w.-]+\.(?:js|css)$/.test(f))
    )
      throw Error("File outside dist allowlist");
    if (f.startsWith("photos/")) {
      const b = readFileSync("dist/" + f);
      assert(
        /^photos\/dishes\/[a-z0-9-]+\.webp$/.test(f) &&
          b.toString("latin1", 0, 4) === "RIFF" &&
          b.toString("latin1", 8, 12) === "WEBP" &&
          b.length < 160_000,
        `${f}: dish photos must be small WebP files`,
      );
      required.delete(f);
      continue;
    }
    const raw = readFileSync("dist/" + f, "utf8");
    scan(raw, f);
    if (f.startsWith("art/"))
      assert(/viewBox="0 0 600 450"/.test(raw), `${f}: invalid 4:3 stage`);
    assert(
      !/innerHTML|aggregateRating|photoName/.test(raw),
      `${f}: unsafe output`,
    );
    if (/\.(?:css|html|svg)$/.test(f))
      checkResources(f, raw, base, process.env.GA4_MEASUREMENT_ID);
    required.delete(f);
  }
}
walk();
assert.equal(
  required.size,
  0,
  "Missing required artifacts: " + [...required].join(", "),
);
const sitemap = readFileSync("dist/sitemap.xml", "utf8");
for (const path of paths) {
  const html = readFileSync("dist" + path + "index.html", "utf8");
  assert(!html.includes("\u00b7"), `${path}: unexpected display separator`);
  assert(html.includes(`rel="canonical" href="${base + path}"`));
  for (const lang of ["ko", "en"]) assert(html.includes(`hreflang="${lang}"`));
  assert.equal(
    sitemap.includes(`<loc>${base + path}</loc>`),
    !path.endsWith("/picks/"),
  );
  assert.equal(
    html.includes('content="noindex, follow"'),
    path.endsWith("/picks/"),
  );
}
assert(readFileSync("dist/robots.txt", "utf8").includes(`${base}/sitemap.xml`));
const llms = readFileSync("dist/llms.txt", "utf8");
assert(
  llms.startsWith("# LocalsEat") &&
    llms.includes(`${base}/ko/chiangmai/`) &&
    llms.includes(`${base}/en/chiangmai/`),
);
console.log(
  `dist: ${paths.length} pages; sitemap, robots, llms and asset allowlist verified`,
);
