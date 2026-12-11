// Google place photo for the detail view, on demand.
// - Only place IDs matched in our catalog are accepted (not a general proxy).
// - Photo list via Place Details with the `photos` field only: the unbilled
//   "Essentials IDs Only" SKU. The photo resource name is never stored.
// - One billed Place Photos request per answer, behind a durable monthly cap.
// - The browser loads the short-lived photoUri directly; nothing is cached here.
import { isIP } from "node:net";

const ROOT = "https://places.googleapis.com/v1/";
const OFF = Object.freeze({ ok: false });
const ID = /^[A-Za-z0-9_-]{10,128}$/,
  PHOTO = /^places\/[A-Za-z0-9_-]{10,128}\/photos\/[A-Za-z0-9_-]{10,600}$/;
const text = (s, n) => (typeof s === "string" ? s.trim().slice(0, n) : "");
const httpsUrl = (s) => {
  try {
    const u = new URL(s);
    return u.protocol === "https:" ? u.href : "";
  } catch {
    return "";
  }
};

export function createPhotoLookup({
  key = "",
  known = new Set(),
  reserve = () => false,
  upstream = fetch,
  now = Date.now,
} = {}) {
  const rates = new Map();
  let sweep = 0;
  return async function photo({ id, ip }) {
    try {
      if (!key || !ID.test(id ?? "") || !known.has(id) || !isIP(ip ?? ""))
        return OFF;
      const t = now();
      if (t >= sweep) {
        sweep = t + 60000;
        for (const [k, v] of rates) if (v.at(-1) <= t - 60000) rates.delete(k);
      }
      if (!rates.has(ip) && rates.size >= 4096) return OFF;
      const recent = (rates.get(ip) ?? []).filter((x) => x > t - 60000);
      if (recent.length >= 20) return OFF;
      recent.push(t);
      rates.set(ip, recent);
      const opts = (mask) => ({
        headers: { "X-Goog-Api-Key": key, ...(mask && { "X-Goog-FieldMask": mask }) },
        signal: AbortSignal.timeout(4000),
        redirect: "error",
      });
      const details = await upstream(ROOT + "places/" + id, opts("photos"));
      if (!details.ok) return OFF;
      const first = (await details.json())?.photos?.[0];
      if (!PHOTO.test(first?.name ?? "") || !first.name.startsWith(`places/${id}/`))
        return OFF;
      if (!reserve(t)) return OFF;
      const media = await upstream(
        ROOT + first.name + "/media?maxWidthPx=800&skipHttpRedirect=true",
        opts(),
      );
      if (!media.ok) return OFF;
      const uri = httpsUrl((await media.json())?.photoUri);
      if (!uri || !new URL(uri).hostname.endsWith(".googleusercontent.com"))
        return OFF;
      const attributions = (first.authorAttributions ?? [])
        .slice(0, 3)
        .map((a) => ({ name: text(a?.displayName, 80), uri: httpsUrl(a?.uri) }))
        .filter((a) => a.name);
      return { ok: true, uri, attributions };
    } catch {
      return OFF;
    }
  };
}
