import { haversineKm, walkMinutes } from "./score.ts";
import type { Point } from "../schemas/types";
// Distances are straight-line radii, not road routing or live traffic estimates.
export const radiusKm = { walk: 1.15, grab: 3.5, all: Infinity } as const;
export type Radius = keyof typeof radiusKm;
export function tripEstimate(km: number, lang: "ko" | "en") {
  const d = km < 1 ? `${Math.round(km * 1000)}m` : `${km.toFixed(1)}km`;
  if (km <= radiusKm.walk) {
    const m = walkMinutes(km);
    return lang === "ko" ? `도보 ${m}분, ${d}` : `~${m} min walk, ${d}`;
  }
  const m = Math.max(4, Math.round(((km * 1.35) / 22) * 60));
  return lang === "ko" ? `그랩 약 ${m}분, ${d}` : `~${m} min Grab, ${d}`;
}
export const distanceZone = (km: number) =>
  km <= 50 ? "local" : km >= 300 ? "remote" : "outside";
export type Origin = {
  mode: "none" | "gps" | "preset";
  point?: Point;
  notice?: "remote" | "outside" | "denied" | "unavailable";
};
export const initialOrigin = (): Origin => ({ mode: "none" });
export const selectArea = (point: Point): Origin => ({ mode: "preset", point });
export function fromGPS(point: Point, center: Point, fallback: Point): Origin {
  const zone = distanceZone(haversineKm(point, center));
  return zone === "local"
    ? { mode: "gps", point }
    : { mode: "preset", point: fallback, notice: zone };
}
// Call from an explicit click only. Never watch, store or return the remote coordinates.
export function locate(
  center: Point,
  fallback: Point,
  api = navigator.geolocation,
): Promise<Origin> {
  return new Promise((resolve) => {
    if (!api)
      return resolve({
        mode: "preset",
        point: fallback,
        notice: "unavailable",
      });
    api.getCurrentPosition(
      (p) =>
        resolve(
          fromGPS(
            { lat: p.coords.latitude, lng: p.coords.longitude },
            center,
            fallback,
          ),
        ),
      (e) =>
        resolve({
          mode: "preset",
          point: fallback,
          notice: e.code === 1 ? "denied" : "unavailable",
        }),
      { enableHighAccuracy: false, maximumAge: 0, timeout: 8000 },
    );
  });
}
