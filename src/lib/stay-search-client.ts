import { displayText } from "./display-text";
import { savedStaySchema } from "../schemas/stay.schema";
import type { SavedStay } from "./stay";
import type { Lang } from "../schemas/types";

/** Short-lived, same-origin lookup. Never send Maps URLs, coordinates or the user's location. */
export function stayLookup(
  lang: Lang,
  sheet: HTMLDialogElement,
  host: HTMLElement,
  save: (stay: SavedStay) => void,
) {
  let session = "",
    timer = 0,
    request: AbortController | undefined;
  function cancel() {
    clearTimeout(timer);
    request?.abort();
    request = undefined;
    host.replaceChildren();
  }
  function close() {
    cancel();
    session = "";
  }
  sheet.addEventListener("close", () => {
    if (!sheet.open) close();
  });
  async function fetchJSON(
    path: string,
    args: Record<string, string>,
    signal: AbortSignal,
  ) {
    const r = await fetch(
      `/api/stay-${path}?${new URLSearchParams({ ...args, lang, session })}`,
      {
        signal,
        cache: "no-store",
        referrerPolicy: "no-referrer",
        credentials: "omit",
        redirect: "error",
      },
    );
    return r.ok ? await r.json() : null;
  }
  return {
    cancel,
    begin() {
      close();
      if (typeof crypto.randomUUID === "function")
        session = crypto.randomUUID();
      else {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6] & 15) | 64;
        bytes[8] = (bytes[8] & 63) | 128;
        const h = Array.from(bytes, (b) =>
          b.toString(16).padStart(2, "0"),
        ).join("");
        session = [
          h.slice(0, 8),
          h.slice(8, 12),
          h.slice(12, 16),
          h.slice(16, 20),
          h.slice(20),
        ].join("-");
      }
    },
    search(input: string) {
      cancel();
      if (
        !session ||
        input.length < 2 ||
        input.length > 80 ||
        !navigator.onLine ||
        /[\/:@]|[+-]?\d{1,3}(?:\.\d+)?\s*,\s*[+-]?\d|\b\w+\.\w+\//.test(input)
      )
        return;
      request = new AbortController();
      const { signal } = request;
      timer = window.setTimeout(async () => {
        try {
          const result = await fetchJSON("search", { q: input }, signal);
          if (
            signal.aborted ||
            !sheet.open ||
            result?.ok !== true ||
            !Array.isArray(result.items)
          )
            return;
          for (const item of result.items.slice(0, 5)) {
            const id = item?.id,
              label = item?.label;
            if (
              typeof id !== "string" ||
              !id ||
              typeof label !== "string" ||
              !label.trim()
            )
              continue;
            const b = document.createElement("button");
            b.className = "stay-option live-option";
            const name = document.createElement("strong");
            name.textContent = displayText(label);
            b.append(name);
            if (typeof item.sub === "string" && item.sub) {
              const sub = document.createElement("small");
              sub.textContent = displayText(item.sub);
              b.append(sub);
            }
            b.onclick = async () => {
              if (signal.aborted) return;
              host.replaceChildren();
              try {
                const result = await fetchJSON("detail", { id }, signal);
                if (
                  signal.aborted ||
                  !sheet.open ||
                  result?.ok === false ||
                  !result?.stay
                )
                  return;
                const { lat, lng, label } = result.stay;
                if (typeof label !== "string") return;
                const parsed = savedStaySchema.safeParse({
                  label: displayText(label).slice(0, 100),
                  lat,
                  lng,
                  source: "url",
                });
                if (parsed.success) save(parsed.data);
              } catch {
                /* Local choices remain available. */
              }
            };
            host.append(b);
          }
          if (host.childElementCount) {
            const heading = document.createElement("h3");
            heading.textContent =
              lang === "ko" ? "Google Maps 검색 결과" : "Google Maps results";
            host.prepend(heading);
          }
        } catch {
          /* Missing proxy, offline, aborted or invalid response: keep presets. */
        }
      }, 280);
    },
  };
}
