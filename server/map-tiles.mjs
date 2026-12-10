// Google Map Tiles API (2D roadmap) sessions for the Leaflet basemap.
// The browser key is restricted to Map Tiles API and capped by a daily quota in
// Google Cloud, so it is handed to the client; it lives only in the server .env,
// never in the public repository or image. Session token and viewport requests
// are not billed; only returned tiles are.
const ENDPOINT = "https://tile.googleapis.com/v1/createSession";
export const TOKEN = /^[\w-]{10,400}$/;
const LOCALE = {
  ko: { language: "ko-KR", region: "KR" },
  en: { language: "en-US", region: "US" },
};
const OFF = Object.freeze({ ok: false });
// Business POIs would compete with the curated pins and their own labels.
export const STYLES = [
  { featureType: "poi.business", stylers: [{ visibility: "off" }] },
];
const DAY = 86400000,
  RETRY = 300000;

export function createTileSessions({
  key = "",
  upstream = fetch,
  now = Date.now,
} = {}) {
  const cache = new Map();
  async function create(lang) {
    const response = await upstream(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key },
      body: JSON.stringify({
        mapType: "roadmap",
        ...LOCALE[lang],
        scale: "scaleFactor2x",
        highDpi: true,
        styles: STYLES,
      }),
      signal: AbortSignal.timeout(4000),
      redirect: "error",
    });
    if (!response.ok) throw Error("session");
    const body = await response.json();
    const expiry = Number(body?.expiry) * 1000;
    if (!TOKEN.test(body?.session ?? "") || !(expiry > now() + DAY))
      throw Error("session");
    return { session: body.session, expiry };
  }
  return async function tiles(lang) {
    if (!TOKEN.test(key) || !Object.hasOwn(LOCALE, lang)) return OFF;
    let entry = cache.get(lang);
    if (!entry) cache.set(lang, (entry = { value: null, retry: 0, pending: null }));
    const t = now();
    // Renew a day early, keeping the old token meanwhile; after a failure wait
    // before asking Google again. Concurrent callers share one request.
    if (
      !entry.pending &&
      entry.retry <= t &&
      (!entry.value || entry.value.expiry - DAY <= t)
    )
      entry.pending = create(lang).then(
        (value) => {
          entry.value = value;
          entry.pending = null;
        },
        () => {
          entry.retry = now() + RETRY;
          entry.pending = null;
        },
      );
    if (entry.pending && !(entry.value?.expiry > t)) await entry.pending;
    const v = entry.value;
    return v && v.expiry > now()
      ? { ok: true, session: v.session, key, expiry: Math.floor(v.expiry / 1000) }
      : OFF;
  };
}
