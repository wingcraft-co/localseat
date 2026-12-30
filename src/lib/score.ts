import type { Place, Point } from "../schemas/types";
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

export function recommendationScore(
  p: Pick<Place, "localEvidence" | "naverSignals" | "ops" | "typicalSpend">,
): number {
  const sigs = p.localEvidence.signals.map((s) => s.platform);
  const hasMichelin = sigs.some((s) => s.startsWith("michelin"));
  const hasPantip = sigs.includes("pantip_public");
  const blog = p.naverSignals?.blogTotal ?? 0;
  const cafe = p.naverSignals?.cafeTotal ?? 0;
  const effBlog = Math.min(blog, 3500);
  const effCafe = Math.min(cafe, 350);
  const pop =
    Math.log10(1 + effBlog + 4 * effCafe) / Math.log10(1 + 3500 + 1400);
  const noiseDamp = blog > 25000 && !hasMichelin ? -0.18 : 0;
  const srcPts =
    Math.min(p.localEvidence.distinctSourceCount, 3) * 0.28 +
    (hasMichelin ? 0.75 : 0) +
    (hasPantip ? 0.15 : 0);
  const fieldPts = p.ops.fieldVerifiedAt ? 0.25 : 0;
  const completeness =
    (p.ops.hoursConfirmed ? 0.12 : 0) + (p.typicalSpend ? 0.08 : 0);
  return (
    Math.round(
      (srcPts + fieldPts + pop * 1.25 + completeness + noiseDamp) * 1e6,
    ) / 1e6
  );
}
