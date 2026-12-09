// One upstream attempt consumes one durable reservation, including timeouts. No requests, labels or IPs are logged.
import http from "node:http";
import { isIP } from "node:net";
import { closeSync, mkdirSync, openSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = "https://places.googleapis.com/v1/places",
  FALLBACK = Object.freeze({ ok: false, fallback: true, items: [] });
const ID = /^[A-Za-z0-9_-]{10,128}$/,
  UUID =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RECT = {
  low: { latitude: 18.65, longitude: 98.85 },
  high: { latitude: 18.95, longitude: 99.1 },
};
export const AUTO_FIELDS =
  "suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat";
// displayName is Pro, not Essentials. Reuse the ephemeral autocomplete label on selection.
export const DETAIL_FIELDS = "id,location";
export function makeBudget(dir, capValue = "9000") {
  const cap = /^\d+$/.test(String(capValue))
    ? Math.min(Number(capValue), 9000)
    : 0;
  let period = "",
    next = 1;
  return (time) => {
    try {
      const month = new Date(time).toISOString().slice(0, 7),
        folder = join(dir, month);
      if (month !== period) {
        mkdirSync(folder, { recursive: true, mode: 0o700 });
        const used = readdirSync(folder);
        if (used.some((s) => !/^\d{1,4}$/.test(s))) return false;
        next = used.reduce((n, f) => Math.max(n, +f + 1), 1);
        period = month;
      }
      while (next <= cap) {
        try {
          closeSync(openSync(join(folder, String(next++)), "wx", 0o600));
          return true;
        } catch (e) {
          if (e.code !== "EEXIST") return false;
        }
      }
    } catch {}
    return false;
  };
}
const short = (s) => (typeof s === "string" ? s.trim().slice(0, 240) : "");
export function createLookup({
  key = "",
  reserve = () => false,
  upstream = fetch,
  now = Date.now,
} = {}) {
  const rates = new Map(),
    sessions = new Map();
  let sweep = 0;
  return async function lookup({ url, method = "GET", ip }) {
    try {
      if (
        !key ||
        method !== "GET" ||
        !isIP(ip ?? "") ||
        typeof url !== "string" ||
        url.length > 1500 ||
        !url.startsWith("/api/")
      )
        return FALLBACK;
      const { pathname, searchParams: p } = new URL(url, "http://localhost");
      const search = pathname === "/api/stay-search";
      if (!search && pathname !== "/api/stay-detail") return FALLBACK;
      const session = p.get("session"),
        lang = p.get("lang"),
        value = p.get(search ? "q" : "id")?.trim();
      if (
        !UUID.test(session ?? "") ||
        !["ko", "en"].includes(lang) ||
        p.size !== 3 ||
        !value ||
        (search
          ? Array.from(value).length < 2 ||
            Array.from(value).length > 80 ||
            /[\u0000-\u001f\u007f]/u.test(value)
          : !ID.test(value))
      )
        return FALLBACK;
      const t = now();
      if (t >= sweep) {
        sweep = t + 60000;
        for (const [k, v] of rates) if (v.at(-1) <= t - 60000) rates.delete(k);
        for (const [k, v] of sessions) if (v.until <= t) sessions.delete(k);
      }
      if (!rates.has(ip) && rates.size >= 4096) return FALLBACK;
      const recent = (rates.get(ip) ?? []).filter((x) => x > t - 60000);
      if (recent.length >= 30) return FALLBACK;
      recent.push(t);
      rates.set(ip, recent);
      const sk = session + ":" + lang + ":" + ip;
      let known = sessions.get(sk);
      if (known?.until <= t) {
        sessions.delete(sk);
        known = undefined;
      }
      const label = known?.labels.get(value);
      if (!search && !label) return FALLBACK;
      if (!reserve(t)) return FALLBACK;
      const headers = {
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": search ? AUTO_FIELDS : DETAIL_FIELDS,
      };
      if (search) headers["Content-Type"] = "application/json";
      else sessions.delete(sk);
      const response = await upstream(
        search
          ? ROOT + ":autocomplete"
          : ROOT +
              "/" +
              value +
              "?" +
              new URLSearchParams({
                sessionToken: session,
                languageCode: lang,
              }),
        {
          method: search ? "POST" : "GET",
          headers,
          body: search
            ? JSON.stringify({
                input: value,
                languageCode: lang,
                sessionToken: session,
                locationRestriction: { rectangle: RECT },
              })
            : undefined,
          signal: AbortSignal.timeout(4000),
          redirect: "error",
        },
      );
      if (!response.ok) return FALLBACK;
      const data = await response.json();
      if (search) {
        if (!Array.isArray(data.suggestions ?? [])) return FALLBACK;
        const items = (data.suggestions ?? []).slice(0, 5).flatMap((s) => {
          const v = s.placePrediction,
            id = v?.placeId,
            label =
              short(v?.structuredFormat?.mainText?.text) ||
              short(v?.text?.text);
          return ID.test(id ?? "") && label
            ? [
                {
                  id,
                  label,
                  sub: short(v?.structuredFormat?.secondaryText?.text),
                },
              ]
            : [];
        });
        if (!known && sessions.size >= 2048)
          sessions.delete(sessions.keys().next().value);
        const labels = known?.labels ?? new Map();
        for (const item of items) labels.set(item.id, item.label);
        while (labels.size > 25) labels.delete(labels.keys().next().value);
        sessions.set(sk, { labels, until: t + 180000 });
        return { ok: true, items };
      }
      const lat = data.location?.latitude,
        lng = data.location?.longitude;
      if (
        data.id !== value ||
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        lat < 18.65 ||
        lat > 18.95 ||
        lng < 98.85 ||
        lng > 99.1
      )
        return FALLBACK;
      return { ok: true, stay: { id: value, label, lat, lng } };
    } catch {
      return FALLBACK;
    }
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const lookup = createLookup({
    key: process.env.GOOGLE_MAPS_API_KEY,
    reserve: makeBudget(
      "/var/lib/stay-quota",
      process.env.STAY_SEARCH_MONTHLY_CAP,
    ),
  });
  http
    .createServer(
      { maxHeaderSize: 8192, requestTimeout: 6000, headersTimeout: 5000 },
      async (req, res) => {
        const ip = req.headers["x-real-ip"] ?? req.socket.remoteAddress;
        const data = await lookup({ url: req.url, method: req.method, ip });
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        });
        res.end(JSON.stringify(data));
      },
    )
    .listen(8081, "127.0.0.1");
}
