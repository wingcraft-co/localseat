/** Normalize display copy only. Machine IDs, coordinates and evidence URLs stay intact. */
export const displayText = (value: string) =>
  value.replace(/\s*\u00b7\s*/gu, ", ");
export function localizedCopy<T>(json: T): T {
  return JSON.parse(JSON.stringify(json), (k, v) =>
    typeof v === "string" && ["ko", "en", "th"].includes(k)
      ? displayText(v)
      : v,
  );
}
