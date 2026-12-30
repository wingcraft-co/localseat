// Test the built app on loopback: use an installed playwright package (or set PLAYWRIGHT_MODULE)
// and matching Chromium (or CHROMIUM_PATH). Run from the repo root after build.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve, sep, extname } from "node:path";

import { haversineKm } from "../../src/lib/score.ts";
const catalog = JSON.parse(
  await readFile("src/data/places.chiangmai.json", "utf8"),
);
const stays = JSON.parse(
  await readFile("src/data/stays.chiangmai.json", "utf8"),
);
const googleIds = JSON.parse(
  await readFile("src/data/google-places.chiangmai.json", "utf8"),
).places;
const nearest = (point) =>
  catalog.reduce((a, b) =>
    haversineKm(a.geo, point) <= haversineKm(b.geo, point) ? a : b,
  ).id;
const khaoSoi = catalog.filter((p) => p.dishIds.includes("khao-soi")).length;
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)(
  process.env.PLAYWRIGHT_MODULE || "playwright",
);
// Separate diagnostic for an owner-managed CSP that blocks the tile provider.
// Normal acceptance always requires intercepted tiles AND zero console errors.
const blockedPolicy = process.env.QA_EXPECT_TILE_CSP === "1";
const dest = resolve(process.env.QA_DIR || "/tmp/localseat-app-qa");
await mkdir(dest, { recursive: true });
const dist = resolve("dist");
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, "http://localhost").pathname;
    const file = resolve(
      dist,
      "." + path + (path.endsWith("/") ? "index.html" : ""),
    );
    if (!file.startsWith(dist + sep)) throw Error();
    const body = await readFile(file);
    res.writeHead(200, {
      "Content-Type":
        {
          ".js": "text/javascript",
          ".svg": "image/svg+xml",
          ".webp": "image/webp",
          ".css": "text/css",
          ".html": "text/html; charset=utf-8",
        }[extname(file)] || "text/plain",
    });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;
const results = [];
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ["--disable-background-networking"],
  });
  const fontResource =
    /^https:\/\/cdn\.jsdelivr\.net\/gh\/orioncactus\/pretendard@v1\.3\.9\/(dist\/web\/variable\/pretendardvariable-dynamic-subset\.min\.css|packages\/pretendard\/dist\/web\/variable\/woff2-dynamic-subset\/PretendardVariable\.subset\.\d+\.woff2)$/;
  for (const [width, height] of [
    [360, 740],
    [390, 844],
    [480, 844],
    [1280, 900],
  ])
    for (const lang of ["ko", "en"]) {
      const ctx = await browser.newContext({
        viewport: { width, height },
        screen: { width, height },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 1,
        locale: lang,
        timezoneId: "Asia/Bangkok",
        serviceWorkers: "block",
        permissions: ["geolocation", "clipboard-read", "clipboard-write"],
        geolocation: { latitude: 18.78972, longitude: 98.98645 },
      });
      const errors = [];
      let cspTileBlocks = 0;
      const calls = [];
      let tileRequests = 0;
      const photoCalls = [];
      await ctx.route(/^https?:/, (r) => {
        const u = new URL(r.request().url());
        if (
          u.origin === origin &&
          ["/api/stay-search", "/api/stay-detail"].includes(u.pathname)
        ) {
          calls.push({
            path: u.pathname,
            query: Object.fromEntries(u.searchParams),
          });
          const hit = u.searchParams.get("q") === "Taupe";
          return r.fulfill({
            json: u.pathname.endsWith("detail")
              ? {
                  ok: true,
                  stay: { label: "Taupe Hotel", lat: 18.79, lng: 98.98 },
                }
              : hit
                ? {
                    ok: true,
                    items: [{ id: "test-taupe", label: "Taupe Hotel" }],
                  }
                : { ok: false, fallback: true },
          });
        }
        if (u.origin === origin && u.pathname === "/api/place-photo") {
          photoCalls.push(u.searchParams.get("id"));
          return r.fulfill({
            json: {
              ok: true,
              uri: "https://lh3.googleusercontent.com/p/test_photo=w800",
              attributions: [
                { name: "Test Author", uri: "https://maps.google.com/maps/contrib/1" },
              ],
            },
          });
        }
        if (u.href === "https://lh3.googleusercontent.com/p/test_photo=w800")
          return r.fulfill({
            contentType: "image/png",
            body: Buffer.from(
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP49OUbAAW4At3ZZl5OAAAAAElFTkSuQmCC",
              "base64",
            ),
          });
        if (u.origin === origin && u.pathname === "/api/map-tiles")
          return r.fulfill({
            json: {
              ok: true,
              session: "test_session_token",
              key: "test_browser_key",
              expiry: 1900000000,
            },
          });
        if (
          u.href.startsWith("https://tile.googleapis.com/tile/v1/viewport?")
        )
          return r.fulfill({ json: { copyright: "Map data test" } });
        if (
          /^https:\/\/tile\.googleapis\.com\/v1\/2dtiles\/\d+\/\d+\/\d+\?session=test_session_token&key=test_browser_key$/.test(
            r.request().url(),
          )
        ) {
          tileRequests++;
          return r.fulfill({
            contentType: "image/png",
            body: Buffer.from(
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP49OUbAAW4At3ZZl5OAAAAAElFTkSuQmCC",
              "base64",
            ),
          });
        }
        if (
          new URL(r.request().url()).origin === origin ||
          fontResource.test(r.request().url())
        )
          return r.continue();
        errors.push("unexpected request");
        return r.abort();
      });
      const p = await ctx.newPage();
      p.setDefaultTimeout(5000);
      p.on("pageerror", (e) => errors.push(e.message));
      p.on("console", (m) => {
        if (m.type() !== "error") return;
        if (
          blockedPolicy &&
          /https:\/\/tile\.googleapis\.com\//.test(
            m.text(),
          ) &&
          m.text().includes("Content Security Policy")
        )
          cspTileBlocks++;
        else errors.push(m.text());
      });
      await p.clock.install({ time: new Date("2026-12-08T05:00:00Z") });
      const url = `${origin}/${lang}/chiangmai/`,
        other = lang === "ko" ? "en" : "ko",
        l = (s) => p.locator(s),
        tap = (s) => l(s).first().tap(),
        text = (s) => l(s).first().innerText(),
        go = async (u) => {
          await p.goto(u);
          await p.evaluate(() => document.fonts.ready);
        };
      const measured = [];
      async function audit(name, shot = false) {
        await p.evaluate(() => document.fonts.ready);
        const m = await p.evaluate(() => {
          const host =
            document.activeElement?.closest("dialog[open]") ?? document;
          if ((document.title + document.body.innerText).includes("\u00b7"))
            throw Error("Unexpected display separator");
          const sizes = {};
          for (const selector of [
            ".primary",
            ".secondary",
            ".identity button[data-save]",
            ".origin",
            ".circle, .sheet-head button",
            ".rail button, .options button",
            ".save",
            ".radius-bar button",
            ".pin--pill",
            "#map-toggle",
            ".langs a",
          ]) {
            sizes[selector] = [...host.querySelectorAll(selector)]
              .filter((e) => e.checkVisibility())
              .map((e) => {
                const { width, height } = e.getBoundingClientRect();
                return { width, height };
              });
          }
          return {
            sizes,
            overflow: document.documentElement.scrollWidth - innerWidth,
          };
        });
        assert.equal(m.overflow, 0, `${name} overflow`);
        const roles = {
          ".primary": [48],
          ".secondary": [44],
          ".identity button[data-save]": [40, 40],
          ".origin": [56],
          ".circle, .sheet-head button": [40, 40],
          ".rail button, .options button": [36],
          ".save": [32, 32],
          ".radius-bar button": [32],
          ".pin--pill": [30],
          "#map-toggle": [40],
          ".langs a": [32],
        };
        for (const [selector, boxes] of Object.entries(m.sizes))
          for (const box of boxes) {
            const [h, w] = roles[selector],
              label = `${lang} ${width} ${name} ${selector}`;
            if (selector === ".primary" || selector.startsWith(".secondary"))
              assert(box.height >= h, label);
            else assert.equal(box.height, h, label);
            if (w) assert.equal(box.width, w, label);
            if (selector.includes(".rail")) assert(box.width >= 54, label);
            if (selector === ".pin--pill") assert(box.width >= 44, label);
          }
        measured.push({ name, ...m });
        if (shot && width === 390) {
          /* Capture after the native tap highlight fades. */ await p.waitForTimeout(
            400,
          );
          await p.screenshot({ path: `${dest}/${lang}-390-${name}.png` });
        }
      }
      const dismiss = async (id) => {
        await tap(`#${id} [data-close]`);
        await l("#" + id).waitFor({ state: "hidden" });
      };
      const key = "localseat:stay:chiangmai";
      await go(origin);
      await audit("hub");
      await tap(`.hub a[href="/${lang}/chiangmai/"]`);
      await p.waitForURL(url);
      await l("[data-hours][data-state]:visible").first().waitFor();
      assert.equal(
        await text("#origin-title"),
        lang === "ko" ? "어디에 머무시나요?" : "Where are you staying?",
      );
      assert.equal(await l(".radius-bar").isVisible(), false);
      assert.equal(await l(".home-pin").isVisible(), false);
      assert.equal(await l(".grid .scan").count(), catalog.length);
      assert.deepEqual(
        await l(".tabs > *").allTextContents(),
        lang === "ko"
          ? ["검색", "저장", "주문카드"]
          : ["Explore", "Saved", "Order"],
      );
      assert.equal(
        await l(".scan .state[data-state=unknown]:visible").count(),
        0,
      );
      const hours = await l(
        ".scan .state:not([data-state=unknown])",
      ).allTextContents();
      assert(hours.length > 0);
      for (const label of hours)
        assert(
          (lang === "ko"
            ? ["영업 중", "브레이크", "영업 종료"]
            : ["Open now", "On break", "Closed"]
          ).includes(label),
        );
      await tap('.tabs [data-sheet="order-general"]');
      await audit("general-order", true);
      assert.equal(await l("[data-general]").count(), 10);
      await tap("[data-general=payment]");
      assert(/[ก-๛]/u.test(await text("#general-thai")));
      assert(
        await l("#general-thai").evaluate(
          (e) => parseFloat(getComputedStyle(e).fontSize) >= 36,
        ),
      );
      await dismiss("order-general");
      await l('.camera[data-zoom="13"]').waitFor();
      await p.evaluate(() => document.fonts.ready);
      async function checkPins() {
        return p.evaluate(() => {
          const pills = [
              ...document.querySelectorAll(".pin--pill:not([hidden])"),
            ],
            rects = pills.map((e) => e.getBoundingClientRect());
          return {
            pills: pills.length,
            dots: document.querySelectorAll(".pin--dot:not([hidden])").length,
            overlaps: rects.reduce(
              (n, a, i) =>
                n +
                rects
                  .slice(i + 1)
                  .filter(
                    (b) =>
                      a.left < b.right &&
                      a.right > b.left &&
                      a.top < b.bottom &&
                      a.bottom > b.top,
                  ).length,
              0,
            ),
            coveredCenters: pills.filter((e, i) => {
              const r = rects[i];
              return !e.contains(
                document.elementFromPoint(
                  r.x + r.width / 2,
                  r.y + r.height / 2,
                ),
              );
            }).length,
          };
        });
      }
      const overlayMetrics = await l(".scan:visible").evaluateAll((cards) =>
        cards.map((c) => {
          const frame = c.getBoundingClientRect(),
            source = c.querySelector(".source").getBoundingClientRect(),
            save = c.querySelector(".save").getBoundingClientRect();
          const relative = (r) => ({
            top: r.top - frame.top,
            height: r.height,
            centerY: r.top - frame.top + r.height / 2,
          });
          return {
            source: relative(source),
            save: relative(save),
            gap: save.left - source.right,
          };
        }),
      );
      for (const { source, save, gap } of overlayMetrics) {
        assert(Math.abs(source.centerY - save.centerY) <= 1);
        assert(gap >= 0);
        assert.equal(source.height, 26);
        assert.equal(save.height, 32);
      }
      const symbol = lang === "ko" ? "₩" : "฿";
      assert(
        (await l(".scan:visible .source").allTextContents()).some((x) =>
          x.includes(symbol),
        ),
      );
      assert(
        (await l(".pin--pill:visible").allTextContents()).some((x) =>
          x.includes(symbol),
        ),
      );
      const density = await checkPins();
      assert(density.pills > 0);
      assert.equal(density.overlaps, 0);
      assert.equal(density.coveredCenters, 0);
      const zoom = async (key, z) => {
        await l(".camera").focus();
        await p.keyboard.press(key);
        await l(`.camera[data-zoom="${z}"]`).waitFor();
      };
      await zoom("Minus", 12);
      await zoom("Minus", 11);
      const far = await checkPins();
      await zoom("Equal", 12);
      await zoom("Equal", 13);
      assert(density.pills > far.pills, "zoom resolves pill collisions");
      const reachableDot = await l(".pin--dot:visible").evaluateAll(
        (nodes) =>
          nodes.find((e) => {
            const r = e.getBoundingClientRect();
            return (
              e ===
              document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
            );
          })?.dataset.pin,
      );
      assert(reachableDot);
      await tap(`[data-pin="${reachableDot}"]`);
      assert(await l(`[data-pin="${reachableDot}"].pin--pill`).count());
      await tap(`[data-pin="${reachableDot}"]`);
      const geom = await p.evaluate(() => {
        const q = (s) => document.querySelector(s),
          rect = (s) =>
            (
              [...document.querySelectorAll(s)].find((e) =>
                e.checkVisibility(),
              ) ?? q(s)
            ).getBoundingClientRect(),
          grid = getComputedStyle(q(".grid"));
        return {
          columns: grid.gridTemplateColumns.split(" ").length,
          gap: rect(".scan h2").top - rect(".scan img").bottom,
          gutter: grid.columnGap,
          rowGap: grid.rowGap,
          header: rect(".mast").height,
          map: rect(".map").height,
          tab: rect(".tabs").height,
          origin: rect(".origin").height,
          circle: rect(".circle").width,
          chip: rect(".rail button").height,
          railGap: getComputedStyle(q(".rail")).columnGap,
          save: rect(".save").width,
          grip: rect("#grip").height,
          summaryGap: rect(".place-search").top - rect(".summary h1").bottom,
          queryHeight: rect("#place-query").height,
          queryGap: rect(".grid").top - rect(".place-search").bottom,
          smoothing: getComputedStyle(document.body).webkitFontSmoothing,
          art: [...document.querySelectorAll(".scan:not([hidden]) img")].every(
            (e) =>
              // Below-the-fold photos are lazy; everything on screen must be loaded.
              (e.naturalWidth ||
                (e.loading === "lazy" &&
                  e.getBoundingClientRect().top > innerHeight)) &&
              Math.abs(e.clientWidth / e.clientHeight - 4 / 3) < 0.02,
          ),
        };
      });
      assert.deepEqual(geom, {
        columns: 2,
        gap: 12,
        gutter: "12px",
        rowGap: "20px",
        header: 48,
        map: 296,
        tab: 65,
        origin: 56,
        circle: 40,
        chip: 36,
        railGap: "9px",
        save: 32,
        grip: 22,
        summaryGap: 14,
        queryHeight: 42,
        queryGap: 12,
        smoothing: "antialiased",
        art: true,
      });
      const expectedGroups = {
        restaurant: [
          "",
          "local-regulars",
          "best-value",
          "michelin-heritage",
          "clean-comfy",
          "morning-late",
        ],
        cafe: [
          "",
          "nomad-work",
          "serious-coffee",
          "vibe-space",
          "dessert-bakery",
        ],
      };
      const started = Date.now();
      let restaurants = 0;
      for (const v of ["restaurant", "cafe"]) {
        await tap(`[data-venue="${v}"]`);
        assert.deepEqual(
          await l(".rail button:visible").evaluateAll((ns) =>
            ns.map((n) => n.dataset.tag),
          ),
          expectedGroups[v],
        );
        for (const tag of expectedGroups[v]) {
          await tap(`[data-group="${v}"][data-tag="${tag}"]`);
          const expected = l(
            `.scan[data-venue-type="${v}"]${tag ? `[data-tags~="${tag}"]` : ""}`,
          );
          const ids = await expected.evaluateAll((a) =>
            a.map((e) => e.dataset.id).sort(),
          );
          if (!tag) {
            assert(ids.length > 0);
            if (v === "restaurant") restaurants = ids.length;
          }
          assert.deepEqual(
            await l(".scan:visible").evaluateAll((a) =>
              a.map((e) => e.dataset.id).sort(),
            ),
            ids,
          );
          assert.equal(parseInt(await text("#count")), ids.length);
          for (const id of await l(".pin:visible").evaluateAll((a) =>
            a.map((e) => e.dataset.pin),
          ))
            assert(ids.includes(id));
        }
      }
      await tap("[data-venue=restaurant]");
      const filterMs = Date.now() - started;
      // The dot promotion double-tap can also zoom the map. Test search at the initial viewport.
      await go(url);
      await l('.camera[data-zoom="13"]').waitFor();
      const visibleIds = () =>
        l(".scan:visible").evaluateAll((nodes) =>
          nodes.map((n) => n.dataset.id),
        );
      const recommended = await visibleIds();
      const query = l(".results #place-query");
      assert.equal(await query.getAttribute("data-clarity-mask"), "true");
      assert.equal(await l("#place-query-clear").isVisible(), false);
      if (width === 360) await p.screenshot({path:`${dest}/${lang}-360-place-search.png`});
      await query.fill("블루누들");
      assert.deepEqual(await visibleIds(), ["blue-noodle"]);
      assert.equal(parseInt(await text("#count")), 1);
      assert.equal(await l(".pin:visible").count(), 1);
      assert(await l("[data-pin=blue-noodle]").isVisible());
      await audit("place-search", true);
      await tap("[data-group=restaurant][data-tag=best-value]");
      await query.fill("no39");
      assert.equal(parseInt(await text("#count")), 0);
      assert.equal(await l(".pin:visible").count(), 0);
      assert.equal(
        await text("#switch-venue"),
        lang === "ko" ? "카페 결과 보기" : "Switch to Cafes",
      );
      await audit("search-hint", true);
      await tap("#switch-venue");
      assert.equal(await query.inputValue(), "no39");
      assert.deepEqual(await visibleIds(), ["no-39-cafe"]);
      assert.equal(
        await l("[data-venue=cafe]").getAttribute("aria-pressed"),
        "true",
      );
      assert(await l("[data-pin=no-39-cafe]").isVisible());
      await tap("#place-query-clear");
      const cafes = await visibleIds();
      assert.equal(cafes.length, catalog.length - restaurants);
      for (const id of [
        "ristr8to",
        "no-39-cafe",
        "graph-old-city",
        "fern-forest-cafe",
      ])
        assert(cafes.slice(0, 10).includes(id));
      assert.notEqual(cafes[0], "bob-coffee");
      await audit("cafe-ranking", true);
      await query.fill("ก๋วยเตี๋ยวเนื้อสีฟ้า");
      assert.equal(
        await text("#switch-venue"),
        lang === "ko" ? "식당 결과 보기" : "Switch to Restaurants",
      );
      await tap("#switch-venue");
      assert.deepEqual(await visibleIds(), ["blue-noodle"]);
      await query.fill("unmatchedxyz");
      assert(!(await l(".search-hint").isVisible()));
      await tap("#clear-empty-query");
      assert.deepEqual(await visibleIds(), recommended);
      assert.equal(calls.length, 0);
      const cdp = await ctx.newCDPSession(p);
      await cdp.send("DOM.enable");
      await cdp.send("CSS.enable");
      const { root } = await cdp.send("DOM.getDocument"),
        { nodeId } = await cdp.send("DOM.querySelector", {
          nodeId: root.nodeId,
          selector: "h1",
        }),
        { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
      assert(
        fonts.some(
          (f) =>
            f.familyName.includes("Pretendard") &&
            f.isCustomFont &&
            f.glyphCount,
        ),
      );
      await tap(".origin");
      assert.equal(
        await l("#stay-query").getAttribute("placeholder"),
        lang === "ko"
          ? "호텔 이름(영문 추천) 또는 Google Maps 링크"
          : "Hotel name or Google Maps link",
      );
      await audit("stay-sheet", true);
      assert.equal(await l(".stay-option").count(), 15);
      await l("#stay-query").fill("Taupe");
      await l(".live-option").waitFor();
      await audit("live-stay", true);
      await tap(".live-option");
      await l("#stay").waitFor({ state: "hidden" });
      assert.equal(
        await l("#origin-title")
          .textContent()
          .then((x) => x.includes("Taupe Hotel")),
        true,
      );
      const requests = calls.slice(-2);
      assert.deepEqual(
        requests.map((r) => r.path),
        ["/api/stay-search", "/api/stay-detail"],
      );
      assert.equal(requests[0].query.lang, lang);
      assert.match(
        requests[0].query.session,
        /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i,
      );
      assert.equal(requests[0].query.session, requests[1].query.session);
      assert.equal(requests[1].query.id, "test-taupe");
      await tap(".origin");
      await l("#stay-query").fill("Nimman");
      await p.waitForResponse((r) =>
        r.url().includes("/api/stay-search?q=Nimman"),
      );
      assert.notEqual(calls.at(-1).query.session, requests[0].query.session);
      assert((await l("#stay-list .stay-option").count()) > 0);
      await tap("#pick-on-map");
      await l(".map-pick-bar").waitFor();
      await tap("#cancel-map-pick");
      assert.equal(await l(".map-pick-bar").isVisible(), false);
      assert((await text("#origin-title")).includes("Taupe Hotel"));
      await tap(".origin");
      await tap("#pick-on-map");
      await audit("map-pick", true);
      await l(".camera").tap({ position: { x: 160, y: 130 } });
      await l(".map-pick-bar").waitFor({ state: "hidden" });
      const pinned = JSON.parse(
        await p.evaluate((k) => localStorage.getItem(k), key),
      );
      assert.equal(
        pinned.label,
        lang === "ko" ? "지도에서 선택한 숙소" : "Pinned stay on map",
      );
      assert.equal(pinned.source, "url");
      assert(
        pinned.lat > 18.65 &&
          pinned.lat < 18.95 &&
          pinned.lng > 98.85 &&
          pinned.lng < 99.1,
      );
      assert(await l(".home-pin").isVisible());
      await tap(".origin");
      await l("#stay-query").fill("https://maps.app.goo.gl/example");
      assert.equal(await l(".stay-option").count(), 0);
      await l("#stay-query").fill(
        "https://www.google.com/maps/place/Test/@18.7875,98.9866,17z",
      );
      await tap(".stay-option");
      assert.equal(
        JSON.parse(await p.evaluate((k) => localStorage.getItem(k), key))
          .source,
        "url",
      );
      assert.notDeepEqual(await visibleIds(), recommended);
      await query.fill("blue noodle");
      assert.equal(await text("[data-radius=all] span"), "1");
      assert.equal(await text("[data-radius=walk] span"), "1");
      await tap("#place-query-clear");
      await tap(".origin");
      await tap("#clear-stay");
      assert.equal(
        await text("#sort"),
        lang === "ko" ? "추천순" : "Recommended",
      );
      assert.deepEqual(await visibleIds(), recommended);
      assert.equal(await l(".radius-bar").isVisible(), false);
      const prev = await l(".home-pin").locator("..").getAttribute("style");
      await tap(".origin");
      await l("#stay-query").fill(lang === "ko" ? "님만 마이" : "Nimman Mai");
      assert.equal(await l(".stay-option").count(), 1);
      await tap(".stay-option");
      const stored = await p.evaluate((k) => localStorage.getItem(k), key);
      assert.equal(JSON.parse(stored).id, "nimman-mai");
      assert.notEqual(
        await l(".home-pin").locator("..").getAttribute("style"),
        prev,
      );
      await p.reload();
      await l(".home-pin").waitFor();
      const eta = await text(".scan[data-id=blackitch] [data-eta]");
      assert(eta.length > 0);
      assert.equal(
        await l(".scan").first().getAttribute("data-id"),
        nearest(stays.find((s) => s.id === "nimman-mai")),
      );
      assert.equal(
        await text("#sort"),
        lang === "ko" ? "가까운 순" : "Nearest first",
      );
      const eligibleIds = await l(".scan:not([hidden])").evaluateAll((nodes) =>
        nodes.map((n) => n.dataset.id),
      );
      const kmFromStay = (id) =>
        haversineKm(JSON.parse(stored), catalog.find((p) => p.id === id).geo);
      const farCard = eligibleIds.find((id) => kmFromStay(id) > 1.15);
      const farKm = kmFromStay(farCard),
        mins = Math.max(4, Math.round(((farKm * 1.35) / 22) * 60));
      assert.equal(
        await text(`.scan[data-id="${farCard}"] [data-eta]`),
        lang === "ko"
          ? `그랩 약 ${mins}분, ${farKm.toFixed(1)}km`
          : `~${mins} min Grab, ${farKm.toFixed(1)}km`,
      );
      assert.equal(
        await l("[data-radius=all]").getAttribute("aria-pressed"),
        "true",
      );
      for (const [mode, max] of [
        ["walk", 1.15],
        ["grab", 3.5],
        ["all", Infinity],
      ]) {
        const ids = eligibleIds.filter((id) => kmFromStay(id) <= max);
        assert.equal(
          await text(`[data-radius=${mode}] span`),
          String(ids.length),
        );
        const labels =
          lang === "ko"
            ? { walk: "도보", grab: "그랩", all: "전체" }
            : { walk: "Walk", grab: "Grab", all: "All" };
        assert.equal(
          await text(`[data-radius=${mode}]`),
          `${labels[mode]} ${ids.length}`,
        );
        await tap(`[data-radius=${mode}]`);
        assert.equal(
          await l(`[data-radius=${mode}]`).getAttribute("aria-pressed"),
          "true",
        );
        assert.deepEqual(
          await l(".scan:not([hidden])").evaluateAll((nodes) =>
            nodes.map((n) => n.dataset.id),
          ),
          ids,
        );
        assert.equal(parseInt(await text("#count")), ids.length);
        await p.waitForFunction(
          (expected) =>
            document.querySelectorAll(".pin:not([hidden])").length === expected,
          ids.length,
        );
        assert.deepEqual(
          (
            await l(".pin:not([hidden])").evaluateAll((nodes) =>
              nodes.map((n) => n.dataset.pin),
            )
          ).sort(),
          [...ids].sort(),
        );
      }
      if (width === 390) {
        // This preset + editorial chip puts both transport labels in the first row.
        await tap(".origin");
        await l("#stay-query").fill("Rachamankha");
        await tap(".stay-option");
        await tap('[data-tag="local-regulars"]');
        await tap("[data-radius=grab]");
        const bottom = await l(".scan:not([hidden]) [data-eta]")
          .nth(1)
          .evaluate((e) => e.getBoundingClientRect().bottom);
        await p.evaluate(
          (y) => window.scrollBy(0, Math.max(0, y)),
          bottom - (height - 80),
        );
        await audit("map-sheet", true);
        await p.reload();
        await l(".home-pin").waitFor();
        await tap(".origin");
        await l("#stay-query").fill("Nimman Mai");
        await tap(".stay-option");
      }
      await p.reload();
      await l(".home-pin").waitFor();
      await tap(".recenter");
      await l(".gps-dot").waitFor();
      assert.equal(
        await l(".scan").first().getAttribute("data-id"),
        nearest({ lat: 18.78972, lng: 98.98645 }),
      );
      assert.notEqual(eta, await text(".scan[data-id=blackitch] [data-eta]"));
      assert.equal(
        await p.evaluate((k) => localStorage.getItem(k), key),
        stored,
      );
      await tap(".origin");
      await tap("#stay [data-gps]");
      assert.equal(await l(".gps-dot").isVisible(), false);
      assert.equal(eta, await text(".scan[data-id=blackitch] [data-eta]"));
      await ctx.setGeolocation({ latitude: 37.5665, longitude: 126.978 });
      await tap(".recenter");
      await l("#stay[open]").waitFor();
      assert.equal(await l(".gps-dot").isVisible(), false);
      await dismiss("stay");
      await p.evaluate(() =>
        Object.defineProperty(navigator, "geolocation", {
          configurable: true,
          value: { getCurrentPosition: (_, deny) => deny({ code: 1 }) },
        }),
      );
      await tap(".origin");
      await tap("#stay [data-gps]");
      await l("#stay[open]").waitFor();
      assert.equal(eta, await text(".scan[data-id=blackitch] [data-eta]"));
      await dismiss("stay");
      assert.equal(
        await p.evaluate((k) => localStorage.getItem(k), key),
        stored,
      );
      const pinUnderTest = await l(".pin").evaluateAll(
        (nodes, symbol) =>
          nodes.find((e) => {
            const r = e.getBoundingClientRect();
            return (
              e.textContent.includes(symbol) &&
              e.contains(
                document.elementFromPoint(
                  r.x + r.width / 2,
                  r.y + r.height / 2,
                ),
              )
            );
          })?.dataset.pin,
        symbol,
      );
      assert(pinUnderTest, "at least one touch-accessible map pin");
      await tap(`[data-pin="${pinUnderTest}"]`);
      assert.equal(
        await l(`[data-pin="${pinUnderTest}"]`).getAttribute("aria-pressed"),
        "true",
      );
      await tap("#mini");
      async function checkDetail(host, tag) {
        const metrics = await l(host + " .record").evaluate((record) => {
          const style = (s) => getComputedStyle(record.querySelector(s));
          return {
            nameTag: record.querySelector(".detail-title").tagName,
            name: style(".detail-title").fontSize,
            heading: style(".recommend h3").fontSize,
            kicker: style(".detail-kicker").fontSize,
            body: style(".recommend p").fontSize,
            padding: style(".record-body").paddingLeft,
            rule: style(".detail-hero").borderBottomWidth,
            radius: style(".recommend").borderRadius,
            buttons:
              style(".verify-links").gridTemplateColumns.split(" ").length,
            primary: style(".record-actions .primary").height,
            secondary: style(".record-actions .secondary").height,
          };
        });
        assert.deepEqual(metrics, {
          nameTag: tag,
          name: "22px",
          heading: "16px",
          kicker: "12.5px",
          body: "15.5px",
          padding: "20px",
          rule: "1px",
          radius: "20px",
          buttons: 2,
          primary: "48px",
          secondary: "44px",
        });
      }
      await checkDetail("#detail", "H2");
      const save = l("#detail .identity [data-save]");
      const cardSave = l(`.grid [data-save="${pinUnderTest}"]`);
      const appearance = (button) =>
        button.evaluate((b) => {
          const css = getComputedStyle(b),
            svg = b.querySelector("svg");
          return {
            text: b.textContent,
            pressed: b.getAttribute("aria-pressed"),
            background: css.backgroundColor,
            border: css.borderWidth,
            color: css.color,
            fill: getComputedStyle(svg).fill,
            path: !!svg.querySelector("path"),
            shadow: css.boxShadow,
          };
        });
      const outline = await appearance(save),
        card = await appearance(cardSave);
      assert.equal(
        await save.getAttribute("aria-label"),
        (lang === "ko" ? "저장 " : "Save ") +
          (await text("#detail .detail-title")),
      );
      assert.deepEqual(outline, {
        text: "",
        pressed: "false",
        background: "rgba(0, 0, 0, 0)",
        border: "0px",
        color: "rgb(25, 31, 40)",
        fill: "none",
        path: true,
        shadow: "none",
      });
      assert.equal(card.background, "rgb(255, 255, 255)");
      assert.notEqual(card.shadow, "none");
      await save.tap();
      const active = {
        pressed: "true",
        color: "rgb(255, 75, 43)",
        fill: "rgb(255, 75, 43)",
      };
      assert.deepEqual(await appearance(save), { ...outline, ...active });
      assert.deepEqual(await appearance(cardSave), { ...card, ...active });
      const spend = catalog.find((x) => x.id === pinUnderTest).typicalSpend;
      const local = "฿" + spend.amount.toLocaleString("en-US");
      const won = Math.max(
        100,
        Math.round((spend.amount * 40) / 100) * 100,
      ).toLocaleString("ko-KR");
      const drink = spend.unit === "drink";
      const badgeSample = await text(
          `.scan[data-id="${pinUnderTest}"] .source`,
        ),
        detailSample = await text("#detail .amenities strong");
      assert(badgeSample.endsWith(lang === "ko" ? "₩" + won : local));
      assert(
        (
          await l(`[data-pin="${pinUnderTest}"]`).getAttribute("aria-label")
        ).includes(lang === "ko" ? `약 ${won}원 (${local})` : local),
      );
      assert.equal(
        detailSample,
        lang === "ko"
          ? `약 ${won}원 (${local}, ${drink ? "음료 한 잔 예상" : "1인 예상"})`
          : `${local} (${drink ? "estimated per drink" : "estimated per person"})`,
      );
      await audit("place-detail", true);
      await save.tap();
      assert.deepEqual(await appearance(save), outline);
      assert.deepEqual(await appearance(cardSave), card);
      assert.equal(
        await l("#detail [data-record]").getAttribute("data-record"),
        pinUnderTest,
      );
      assert.equal(
        await l("#detail .hours-note").count(),
        catalog.find((x) => x.id === pinUnderTest).ops.hoursConfirmed ? 0 : 1,
      );
      assert((await text("#detail .payment")).includes("PromptPay"));
      assert((await text("#detail .watch-outs")).length > 0);
      const verify = l("#detail .verify-links a");
      assert.equal(await verify.count(), 2);
      const gid = googleIds[pinUnderTest];
      assert.ok(gid, `${pinUnderTest}: missing Google place ID`);
      assert.equal(
        new URL(await verify.first().getAttribute("href")).searchParams.get(
          "query_place_id",
        ),
        gid,
      );
      await p.waitForFunction(
        () =>
          document.querySelector("#detail .media")?.dataset.photoSource ===
          "google",
      );
      assert.equal(photoCalls.at(-1), gid);
      const photoNote = await text("#detail .photo-note");
      assert(photoNote.includes("Test Author") && photoNote.includes("Google Maps"));
      assert.equal(
        await l("#detail .media img").getAttribute("src"),
        "https://lh3.googleusercontent.com/p/test_photo=w800",
      );
      for (let i = 0; i < 2; i++) {
        const a = verify.nth(i),
          u = new URL(await a.getAttribute("href"));
        assert.equal(
          u.hostname,
          i === 0
            ? "www.google.com"
            : lang === "ko"
              ? "search.naver.com"
              : "www.reddit.com",
        );
        assert.equal(await a.getAttribute("target"), "_blank");
        assert.equal(await a.getAttribute("rel"), "noreferrer");
      }

      const cta = await l("#detail .primary").evaluate((e) => [
        getComputedStyle(e).fontSize,
        getComputedStyle(e).fontWeight,
        e.getBoundingClientRect().height,
      ]);
      assert.deepEqual(cta, ["15.5px", "600", 48]);
      const payment = l("#detail .payment-accordion"),
        paymentSummary = payment.locator("summary"),
        note = payment.locator(".accordion-note");
      const paymentState = () =>
        paymentSummary.evaluate((e) => [
          e.parentElement.open,
          getComputedStyle(e, "::after").content,
        ]);
      assert.deepEqual(await paymentState(), [false, '"+"']);
      assert.equal(await note.isVisible(), false);
      assert(
        await paymentSummary.evaluate(
          (e) =>
            Math.abs(
              e.getBoundingClientRect().top -
                e.closest("dd").previousElementSibling.getBoundingClientRect()
                  .top,
            ) <= 1,
        ),
      );
      await paymentSummary.tap();
      assert.deepEqual(await paymentState(), [true, '"−"']);
      assert(await note.isVisible());
      assert.equal(
        await note.innerText(),
        catalog
          .find((x) => x.id === pinUnderTest)
          .ops.payment.paymentNote[lang].replaceAll("\u00b7", ","),
      );
      await paymentSummary.tap();
      assert.deepEqual(await paymentState(), [false, '"+"']);
      const summary = l("#detail .evidence summary");
      assert.deepEqual(
        await summary.evaluate((e) => [
          getComputedStyle(e).fontWeight,
          getComputedStyle(e).color,
          ...["fontWeight", "color", "fontSize"].map(
            (k) => getComputedStyle(e, "::after")[k],
          ),
        ]),
        ["400", "rgb(51, 61, 75)", "700", "rgb(255, 75, 43)", "18px"],
      );
      const icon = () =>
        summary.evaluate((e) => getComputedStyle(e, "::after").content);
      assert.equal(await icon(), '"+"');
      assert.equal(
        await l("#detail .watch-outs ul").evaluate(
          (e) => getComputedStyle(e).listStyleType,
        ),
        "none",
      );
      await tap("#detail .evidence summary");
      assert.equal(await icon(), '"−"');
      await l("#detail .sheet-body").evaluate(
        (e) => (e.scrollTop = e.scrollHeight),
      );
      const dy = await summary.evaluate(
        (e) =>
          e.getBoundingClientRect().top -
          e.closest("dd").previousElementSibling.getBoundingClientRect().top,
      );
      assert(Math.abs(dy) <= 4);
      const anchors = await l("#detail .evidence a:visible").evaluateAll(
        (nodes) =>
          nodes.map((e) => ({
            color: getComputedStyle(e).color,
            height: e.getBoundingClientRect().height,
          })),
      );
      assert(anchors.length >= 2);
      for (const a of anchors) {
        assert.equal(a.color, "rgb(200, 50, 20)");
        assert(a.height <= 28);
      }
      await audit("place-detail-bottom", true);
      await tap("#detail .evidence summary");
      const sheetScroll = await l("#detail .sheet-body").evaluate(
        (e) => e.scrollTop,
      );
      await tap("#detail [data-order]");
      await audit("order-sheet", true);
      assert.equal(await l("#thai").getAttribute("lang"), "th");
      await tap("[data-phrase]");
      assert.equal(await l("#added p").count(), 1);
      await p.keyboard.press("Escape");
      await p.waitForFunction(
        () =>
          document.activeElement ===
          document.querySelector("#detail [data-order]"),
      );
      assert.equal(
        await l("#detail .sheet-body").evaluate((e) => e.scrollTop),
        sheetScroll,
      );
      await dismiss("detail");
      await tap(`[data-pin="${pinUnderTest}"]`);
      const r = await l("#grip").boundingBox(),
        x = r.x + r.width / 2,
        y = r.y + 16;
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }],
      });
      for (const dy of [20, 50, 96])
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x, y: y - dy }],
        });
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
      await l("#map-toggle").waitFor();
      assert.equal(await l(".map").isVisible(), false);
      await audit("list-expanded", true);
      await tap("#map-toggle");
      assert(await l(".map").isVisible());
      await tap("[data-sheet=filters]");
      await tap("[data-draft=khao-soi]");
      await tap("#apply");
      assert.equal(await l(".scan:visible").count(), khaoSoi);
      assert((await l(".pin:visible").count()) <= khaoSoi);
      await tap("[data-sheet=filters]");
      await audit("filters");
      await tap("#reset");
      await tap("#open-only");
      await tap("#apply");
      assert.equal(
        await l(".scan:visible .state:not([data-state=open_est])").count(),
        0,
      );
      await tap("[data-sheet=filters]");
      await tap("#reset");
      await tap("#apply");
      assert.equal(await l(".scan:visible").count(), restaurants);
      await tap(".scan [data-save=blackitch]");
      assert.equal(
        await text("[data-picks-label]"),
        lang === "ko" ? "저장 1" : "Saved 1",
      );
      assert.equal(await l("#detail").isVisible(), false);
      await tap(".scan [data-detail=blackitch]");
      assert(await l("#detail").isVisible());
      await dismiss("detail");
      await tap("[data-sheet=picks]");
      await audit("picks");
      await tap("#picks [data-share]");
      await l(".share-copy").waitFor();
      const shared = await l(".share-copy").getAttribute("href");
      assert.equal(shared, url + "picks/?p=blackitch");
      await go(url + "picks/?p=kiat-o-cha");
      assert.equal(await l(".inbox .saved-row").count(), 1);
      await Promise.all([
        p.waitForURL(`**/${other}/chiangmai/picks/?p=kiat-o-cha`),
        tap(`[data-lang=${other}]`),
      ]);
      assert.equal(new URL(p.url()).pathname, `/${other}/chiangmai/picks/`);
      assert.equal(new URL(p.url()).search, "?p=kiat-o-cha");
      assert.equal(await l(".inbox .saved-row").count(), 1);
      await tap("#merge");
      assert.equal(await l(".inbox .saved-row").count(), 2);
      await go(url + "picks/?p=bad");
      assert.equal(await l("#merge").isVisible(), false);
      await audit("invalid-share");
      await tap(".inbox>a");
      await p.waitForURL(url);
      const unsaved = await l(
        ".grid .scan:visible [data-save][aria-pressed=false]",
      ).evaluateAll((nodes) => nodes.map((n) => n.dataset.save));
      for (const id of unsaved.slice(0, 6))
        await tap(`.grid [data-save="${id}"]`);
      assert.equal(await l(".grid [data-save][aria-pressed=true]").count(), 5);
      await tap("[data-sheet=picks]");
      assert.equal(await l("#picks .saved-row").count(), 5);
      await tap("#picks [data-remove]");
      assert.equal(await l("#picks .saved-row").count(), 4);
      await dismiss("picks");
      await go(url + "place/blackitch/");
      await checkDetail("main", "H1");
      await audit("standalone");
      await tap("main [data-order]");
      await dismiss("order");
      await Promise.all([
        p.waitForURL(`**/${other}/chiangmai/place/blackitch/`),
        tap(`.langs [data-lang=${other}]`),
      ]);
      assert(p.url().endsWith("/place/blackitch/"));
      for (const path of [
        "area/old-city/",
        "dish/khao-soi/",
        "dish/isaan-grilled/",
      ]) {
        await go(url + path);
        await l(".camera[data-zoom]").waitFor();
        await audit(path);
        assert(await query.isVisible());
        assert.equal(await l(".pin").count(), await l(".scan").count());
      }
      if (blockedPolicy) {
        assert.equal(tileRequests, 0);
        assert(cspTileBlocks > 0);
      } else assert(tileRequests > 0);
      assert.deepEqual(errors, []);
      results.push({
        lang,
        width,
        height,
        ...geom,
        overlay: overlayMetrics[0],
        badgeSample,
        detailSample,
        density,
        mode: blockedPolicy ? "blocked-policy" : "mock-tiles",
        tileRequests,
        photoCalls: photoCalls.length,
        cspTileBlocks,
        filterMs,
        maxOverflow: Math.max(...measured.map((m) => m.overflow)),
        errors,
        measured,
      });
      console.log(
        `${lang} ${width}: 2 columns, 12px caption gap, role sizes verified`,
      );
      await ctx.close();
    }
  await writeFile(
    resolve(dest, "metrics.json"),
    JSON.stringify(results, null, 2),
  );
} finally {
  await browser?.close();
  server.close();
}
