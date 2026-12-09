import type { Point } from "../schemas/types";
export function haversineKm(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) *
      Math.cos(b.lat * rad) *
      Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}
export const walkMinutes = (km: number) => Math.ceil((km * 1300) / 75);
export const driveMinutes = (km: number) => Math.ceil(((km * 1.5) / 30) * 60);
// Each additional independent publisher is one band; proximity can never buy a band.
export function score(
  sourceCount: number,
  fieldVerified: boolean,
  km?: number,
) {
  return (
    sourceCount +
    (fieldVerified ? 0.5 : 0) +
    (km === undefined ? 0 : 0.4 * Math.exp(-km / 2))
  );
}
