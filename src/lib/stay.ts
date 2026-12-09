import {
  pointSchema,
  savedStaySchema,
  stayAreas,
  type Stay,
  type SavedStay,
} from "../schemas/stay.schema.ts";
import type { Point } from "../schemas/types";
export type { Stay, SavedStay };
const normalize = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[\s-]+/g, "");
export function searchStays(stays: readonly Stay[], query: string): Stay[] {
  const q = normalize(query);
  return stays.filter((s) =>
    [
      s.name.ko,
      s.name.en,
      s.areaId,
      ...Object.values(stayAreas[s.areaId]),
    ].some((v) => normalize(v).includes(q)),
  );
}
export type CoordsResult =
  | ({ ok: true } & Point)
  | {
      ok: false;
      reason:
        | "short_url"
        | "unsupported_url"
        | "invalid_coordinates"
        | "out_of_bounds";
    };
const pair = String.raw`([+-]?\d{1,3}(?:\.\d+)?)\s*,\s*([+-]?\d{1,3}(?:\.\d+)?)`;
const direct = new RegExp(`^${pair}$`),
  camera = new RegExp(`/@${pair}(?=,|/|$)`);
// Parse only; even approved hosts are never contacted. Camera centers may differ from a venue's entrance.
export function parseGoogleMapsCoords(input: string): CoordsResult {
  const value = input.trim();
  let match = direct.exec(value);
  if (!match) {
    if (/^(?:https?:\/\/)?(?:maps\.app\.goo\.gl|goo\.gl)(?:\/|$)/i.test(value))
      return { ok: false, reason: "short_url" };
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return { ok: false, reason: "invalid_coordinates" };
    }
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      !/^(?:(?:www|maps)\.)?google\.(?:com|co\.kr|co\.th)$/.test(
        url.hostname,
      ) ||
      !/^\/maps(?:\/|$)/.test(url.pathname)
    )
      return { ok: false, reason: "unsupported_url" };
    match = camera.exec(url.pathname);
    if (!match) return { ok: false, reason: "invalid_coordinates" };
  }
  const lat = Number(match[1]),
    lng = Number(match[2]);
  return pointSchema.safeParse({ lat, lng }).success
    ? { ok: true, lat, lng }
    : { ok: false, reason: "out_of_bounds" };
}
export const STAY_KEY = "localseat:stay:chiangmai";
export type StayOriginState =
  | { mode: "none" }
  | { mode: "stay"; stay: SavedStay }
  | { mode: "gps"; point: Point; stay: SavedStay | null };
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
// One controller per mounted view. A denied storage write keeps the in-memory choice usable.
export function createStayOrigin(store?: Store) {
  let saved: SavedStay | null = null,
    gps: Point | null = null;
  try {
    const parsed = savedStaySchema.safeParse(
      JSON.parse((store ?? localStorage).getItem(STAY_KEY) ?? "null"),
    );
    if (parsed.success) saved = parsed.data;
  } catch {
    /* blocked storage or corrupt JSON */
  }
  const state = (): StayOriginState =>
    gps
      ? { mode: "gps", point: { ...gps }, stay: saved && { ...saved } }
      : saved
        ? { mode: "stay", stay: { ...saved } }
        : { mode: "none" };
  return {
    state,
    setStay(input: SavedStay) {
      saved = savedStaySchema.parse(input);
      gps = null;
      try {
        (store ?? localStorage).setItem(STAY_KEY, JSON.stringify(saved));
      } catch {}
      return state();
    },
    clearStay() {
      saved = null;
      try {
        (store ?? localStorage).removeItem(STAY_KEY);
      } catch {}
      return state();
    },
    useGPS(point: Point) {
      gps = pointSchema.parse(point);
      return state();
    },
    clearGPS() {
      gps = null;
      return state();
    },
  };
}
