import type { Lang } from "../schemas/types";
const key = "paldo:v2:chiangmai:picks";
export function clean(ids: unknown, known: ReadonlySet<string>): string[] {
  if (!Array.isArray(ids)) return [];
  return [
    ...new Set(
      ids.filter(
        (s): s is string =>
          typeof s === "string" &&
          /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s) &&
          known.has(s),
      ),
    ),
  ].slice(0, 5);
}
export function picksPath(
  lang: Lang,
  ids: string[],
  known: ReadonlySet<string>,
) {
  const p = clean(ids, known).join(",");
  return `/${lang}/chiangmai/picks/${p ? "?p=" + p : ""}`;
}
export const parseShared = (query: string, known: ReadonlySet<string>) =>
  clean(new URLSearchParams(query).get("p")?.split(","), known);
export const mergePicks = (
  existing: string[],
  incoming: string[],
  known: ReadonlySet<string>,
) => clean([...existing, ...incoming], known);
export function readPicks(
  known: ReadonlySet<string>,
  store?: Pick<Storage, "getItem">,
) {
  try {
    return clean(
      JSON.parse((store ?? localStorage).getItem(key) ?? "[]"),
      known,
    );
  } catch {
    return [];
  }
}
export function writePicks(
  ids: string[],
  known: ReadonlySet<string>,
  store?: Pick<Storage, "setItem">,
) {
  try {
    (store ?? localStorage).setItem(key, JSON.stringify(clean(ids, known)));
    return true;
  } catch {
    return false;
  }
}
