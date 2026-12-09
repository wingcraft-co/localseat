// RTC v3's north-up schematic: (98.948 E, 18.821 N) is its top left.
// Keep the SVG and the overlay in the same 390 × 290 stretching viewport.
const clamp = (n: number) => Math.min(96, Math.max(4, n));
export function projectChiangMai(lat: number, lng: number) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng))
    throw new RangeError("Invalid map coordinate");
  return {
    xPct: clamp((((lng - 98.948) * 6380) / 390) * 100),
    yPct: clamp((((18.821 - lat) * 7100) / 290) * 100),
  };
}
