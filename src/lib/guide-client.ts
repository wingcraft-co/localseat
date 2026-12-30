import { city, places, stays } from "./catalog";
import {
  createStayOrigin,
  searchStays,
  parseGoogleMapsCoords,
  type SavedStay,
} from "./stay";
import { mountMap } from "../components/LeafletMap";
import { locate, tripEstimate, radiusKm, type Radius } from "./geo";
import { haversineKm } from "./score";
import { placeCorpus, matchesPlaceQuery } from "./place-search";
import { hoursStatus } from "./hours";
import {
  readPicks,
  writePicks,
  mergePicks,
  parseShared,
  picksPath,
} from "./shortlist";
import { track } from "./analytics";
import type { Place, Lang } from "../schemas/types";

import { pointSchema } from "../schemas/stay.schema";
import { displayText } from "./display-text";
import { stayLookup } from "./stay-search-client";
import { enhancePlacePhoto } from "./place-photo-client";
export function mount() {
  const lang: Lang = document.documentElement.lang === "en" ? "en" : "ko",
    t = (ko: string, en: string) => (lang === "ko" ? ko : en),
    base = `/${lang}/chiangmai/`;
  const q = <T extends HTMLElement = HTMLElement>(s: string) =>
      document.querySelector<T>(s)!,
    all = <T extends HTMLElement = HTMLElement>(s: string) =>
      Array.from(document.querySelectorAll<T>(s));
  const el = <K extends keyof HTMLElementTagNameMap>(k: K, text = "") => {
    const node = document.createElement(k);
    node.textContent = text;
    return node;
  };
  const byId = new Map(places.map((p) => [p.id, p])),
    known = new Set(byId.keys()),
    cards = all(".scan"),
    ranked = cards.map((card, rank) => {
      const p = byId.get(card.dataset.id!)!;
      return { card, p, rank, corpus: placeCorpus(p, city) };
    });
  const placeQuery = q<HTMLInputElement>("#place-query");
  const origin = createStayOrigin(),
    picksPage = q(".app").dataset.kind === "picks",
    placePage = q(".app").dataset.kind === "place",
    shared = picksPage
      ? parseShared(location.search.slice(0, 2048), known)
      : [];
  let saved = readPicks(known),
    selected = "",
    venue =
      q('[data-venue][aria-pressed="true"]')?.dataset.venue ?? "restaurant",
    radius: Radius = "all",
    tag = "",
    food = "",
    openOnly = false,
    draft = "",
    draftOpen = false,
    expanded = false,
    revision = 0;
  if (placePage) enhancePlacePhoto(document, lang);
  const messages = (s: string) => {
    q("#notice").textContent = s;
  };
  const returns = new WeakMap<
    HTMLDialogElement,
    { from: HTMLElement; scroll: number }
  >();
  function show(id: string, from: HTMLElement) {
    const d = q<HTMLDialogElement>("#" + id);
    if (d.open) return;
    if (id === "stay") lookup.begin();
    stopPicking();
    returns.set(d, { from, scroll: window.scrollY });
    d.showModal();
    document.body.style.overflow = "hidden";
    d.querySelector(".sheet-body")!.scrollTop = 0;
    d.querySelector<HTMLElement>("[data-close]")!.focus({
      preventScroll: true,
    });
  }
  for (const d of all<HTMLDialogElement>("dialog"))
    d.addEventListener("close", () => {
      if (!q("dialog[open]")) document.body.style.overflow = "";
      const r = returns.get(d);
      if (
        !d.open &&
        r &&
        (document.activeElement === document.body ||
          d.contains(document.activeElement) ||
          document.activeElement === r.from)
      ) {
        r.from.focus({ preventScroll: true });
        window.scrollTo(0, r.scroll);
      }
    });
  function point() {
    const o = origin.state();
    return o.mode === "gps" ? o.point : o.mode === "stay" ? o.stay : null;
  }
  function distance(p: Place) {
    const o = point();
    return o ? haversineKm(o, p.geo) : null;
  }
  function eta(p: Place) {
    const km = distance(p);
    return km === null ? "" : tripEstimate(km, lang);
  }
  function facts() {
    for (const a of all("[data-eta]"))
      a.textContent = eta(byId.get(a.dataset.eta!)!);
    for (const s of all("[data-hours]")) {
      const state = hoursStatus(byId.get(s.dataset.hours!)!.ops);
      s.dataset.state = state;
      s.hidden = state === "unknown";
      s.textContent = {
        open_est: t("영업 중", "Open now"),
        break: t("브레이크", "On break"),
        closed: t("영업 종료", "Closed"),
        unknown: t("미확인", "Unconfirmed"),
      }[state];
    }
  }
  function detail(id: string, from: HTMLElement) {
    const tpl = q<HTMLTemplateElement>(
      `template[data-template="${CSS.escape(id)}"]`,
    );
    if (!tpl) return;
    q("#detail-content").replaceChildren(tpl.content.cloneNode(true));
    enhancePlacePhoto(q("#detail-content"), lang);
    facts();
    saveButtons();
    show("detail", from);
  }
  function saveButtons() {
    for (const b of all("[data-save]")) {
      const id = b.dataset.save!,
        on = saved.includes(id);
      b.setAttribute("aria-pressed", String(on));
    }
  }
  function savedLists() {
    saveButtons();
    q("[data-picks-label]").textContent =
      t("저장", "Saved") + (saved.length ? ` ${saved.length}` : "");
    for (const host of all(".saved-list")) {
      host.replaceChildren();
      if (!saved.length)
        host.append(
          el(
            "p",
            t(
              "카드의 북마크로 최대 5곳을 담으세요.",
              "Bookmark up to five restaurants.",
            ),
          ),
        );
      for (const id of saved) {
        const row = el("div");
        row.className = "saved-row";
        const a = el("a", byId.get(id)!.name[lang]);
        a.href = base + "place/" + id + "/";
        const remove = el("button", t("빼기", "Remove"));
        remove.dataset.remove = id;
        row.append(a, remove);
        host.append(row);
      }
    }
    for (const b of all<HTMLButtonElement>("[data-share]"))
      b.disabled = !saved.length;
    for (const a of all(".share-copy")) a.remove();
  }
  function commit(ids: string[]) {
    saved = ids;
    const persisted = writePicks(saved, known);
    savedLists();
    if (!persisted)
      messages(
        t("이 화면에서만 저장됩니다.", "Picks are saved for this page only."),
      );
  }
  function toggle(id: string) {
    if (!known.has(id)) return;
    if (saved.includes(id)) commit(saved.filter((k) => k !== id));
    else if (saved.length < 5) commit([...saved, id]);
    else {
      const msg = t(
        "최대 5곳입니다. 먼저 한 곳을 빼 주세요.",
        "Five picks already. Remove one first.",
      );
      messages(msg);
      const d = q("dialog[open] .record-body");
      if (d) {
        let n = d.querySelector("[role=status]");
        if (!n) {
          n = el("p");
          n.setAttribute("role", "status");
          d.prepend(n);
        }
        n.textContent = msg;
      }
    }
  }
  for (const a of all<HTMLAnchorElement>("[data-lang]"))
    if (picksPage && shared.length)
      a.href = picksPath(a.dataset.lang as Lang, shared, known);
  if (picksPage && new URLSearchParams(location.search).has("p")) {
    q("#incoming").hidden = false;
    for (const id of shared) {
      const a = el("a", byId.get(id)!.name[lang]);
      a.href = base + "place/" + id + "/";
      q("#received").append(a);
    }
    if (!shared.length) {
      q("#merge").hidden = true;
      q("#received").textContent = t(
        "유효한 식당이 없습니다.",
        "No valid restaurants in this link.",
      );
    }
    q("#merge").onclick = () => {
      commit(mergePicks(saved, shared, known));
      q("#incoming").hidden = true;
    };
  }
  async function share(button: HTMLElement) {
    const url = new URL(picksPath(lang, saved, known), location.origin);
    try {
      await navigator.clipboard.writeText(url.href);
    } catch {
      /* selectable fallback */
    }
    const host = button.parentElement!;
    host.querySelector(".share-copy")?.remove();
    const link = el("a", t("공유 링크 열기 ↗", "Open share link ↗"));
    link.href = url.href;
    link.className = "share-copy";
    host.append(link);
    track("share_shortlist", lang);
  }
  let pendingFit = false;
  let camera: (center?: boolean | "fit") => void = (center) => {
    if (center === "fit") pendingFit = true;
  };
  let picking = false;
  function stopPicking() {
    picking = false;
    const bar = q(".map-pick-bar");
    if (bar) bar.hidden = true;
  }
  if (q(".camera"))
    void mountMap(
      q(".camera"),
      ranked.map(({ p }) => p),
      lang,
      () => {
        const o = origin.state();
        return {
          ids: new Set(
            cards.filter((c) => !c.hidden).map((c) => c.dataset.id!),
          ),
          selected,
          stay: o.mode === "none" ? null : o.stay,
          gps: o.mode === "gps" ? o.point : null,
          distance,
        };
      },
      (id) => {
        selected = selected === id ? "" : id;
        mini();
        camera();
      },
      (point) => {
        if (!picking) return;
        if (!pointSchema.safeParse(point).success) {
          messages(
            t("치앙마이 안에서 선택하세요.", "Choose a point in Chiang Mai."),
          );
          return;
        }
        stopPicking();
        setStay({
          ...point,
          label: t("지도에서 선택한 숙소", "Pinned stay on map"),
          source: "url",
        });
      },
    )
      .then((update) => {
        q<HTMLButtonElement>("#pick-on-map").disabled = false;
        camera = update;
        camera(pendingFit ? "fit" : false);
      })
      .catch(() =>
        messages(
          t(
            "지도 로드 실패, 목록에서 장소를 선택하세요.",
            "Map unavailable. Choose a place from the list.",
          ),
        ),
      );
  function mini() {
    const b = q("#mini");
    if (!b) return;
    b.hidden = !selected;
    if (selected) {
      const p = byId.get(selected)!;
      b.textContent =
        p.name[lang] +
        ", " +
        [eta(p), t("상세 보기 ›", "View details ›")].filter(Boolean).join(", ");
    }
  }
  function render(fit = false) {
    const o = origin.state(),
      local = o.mode !== "none",
      gps = o.mode === "gps";
    facts();
    q("#near-label").textContent = gps
      ? t("현재 위치 해제", "Stop using GPS")
      : t("현재 위치 사용", "Use my location");
    for (const b of all("[data-gps]"))
      b.setAttribute("aria-pressed", String(gps));
    if (!q(".grid")) return;
    const named =
      o.mode === "stay"
        ? (stays.find((s) => s.id === o.stay.id)?.name[lang] ??
          displayText(o.stay.label))
        : "";
    q("#origin-title").textContent = gps
      ? t("현재 내 위치 기준", "From my current location")
      : local
        ? t(named + " 기준", "From " + named)
        : t("어디에 머무시나요?", "Where are you staying?");
    q("#origin-sub").textContent = gps
      ? t("탭하여 숙소 기준으로 변경", "Tap to change your origin")
      : local
        ? t(
            "숙소에서 가까운 순, 탭해서 변경",
            "Nearest to your stay, tap to change",
          )
        : t(
            "내 숙소 입력 또는 현재 위치 사용",
            "Choose a stay or use your location",
          );
    q("#sort").textContent = local
      ? t("가까운 순", "Nearest first")
      : t("추천순", "Recommended");
    if (!local) radius = "all";
    q(".radius-bar").hidden = !local;
    const counts = { all: 0, walk: 0, grab: 0 };
    const query = placeQuery.value.trim();
    q("#place-query-clear").hidden = !placeQuery.value;
    const rows = ranked.map((row) => ({ ...row, km: distance(row.p) ?? 0 }));
    rows.sort((a, b) => (local ? a.km - b.km : 0) || a.rank - b.rank);
    let count = 0,
      otherCount = 0;
    for (const { card, p, km, corpus } of rows) {
      const sameVenue = card.dataset.venueType === venue;
      const eligible =
        (!query || matchesPlaceQuery(corpus, query)) &&
        (!food || p.dishIds.includes(food)) &&
        (!openOnly || hoursStatus(p.ops) === "open_est");
      if (query && !sameVenue && eligible && km <= radiusKm[radius])
        otherCount++;
      const match =
        sameVenue &&
        eligible &&
        (!tag || card.dataset.tags?.split(" ").includes(tag));
      if (match) {
        counts.all++;
        if (km <= radiusKm.walk) counts.walk++;
        if (km <= radiusKm.grab) counts.grab++;
      }
      card.hidden = !match || km > radiusKm[radius];
      if (!card.hidden) count++;
      else if (selected === p.id) selected = "";
    }
    for (const b of all("[data-radius]")) {
      const k = b.dataset.radius as Radius;
      b.querySelector("span")!.textContent = String(counts[k]);
      b.setAttribute("aria-pressed", String(k === radius));
    }
    if (rows.some(({ card: c }, i) => q(".grid").children[i] !== c))
      q(".grid").append(...rows.map((r) => r.card));
    q("#count").textContent = t(`${count}곳`, String(count));
    const hint = q(".search-hint");
    hint.hidden = count > 0 || otherCount === 0;
    if (!hint.hidden) {
      const cafes = venue === "restaurant";
      hint.querySelector("span")!.textContent = t(
        `${cafes ? "카페" : "식당"} 탭에 ${otherCount}곳이 있습니다`,
        `${otherCount} ${otherCount === 1 ? "match" : "matches"} in ${cafes ? "Cafes" : "Restaurants"}`,
      );
      q("#switch-venue").textContent = cafes
        ? t("카페 결과 보기", "Switch to Cafes")
        : t("식당 결과 보기", "Switch to Restaurants");
    }
    q("#empty").hidden = count > 0 || !hint.hidden;
    q("#clear-empty-query").hidden = !query;
    q("#empty a").hidden = !!query;
    for (const b of all("[data-venue]"))
      b.setAttribute("aria-pressed", String(b.dataset.venue === venue));
    for (const b of all("[data-tag]")) {
      b.hidden = b.dataset.group !== venue;
      b.setAttribute("aria-pressed", String(b.dataset.tag === tag));
    }
    camera(fit ? "fit" : false);
    mini();
  }
  function switchVenue(next: string) {
    venue = next;
    tag = "";
    selected = "";
    q(".rail").scrollLeft = 0;
    render();
  }
  if (placeQuery) {
    placeQuery.oninput = () => render();
    q("#place-query-clear").onclick = q("#clear-empty-query").onclick = () => {
      placeQuery.value = "";
      render();
      placeQuery.focus({ preventScroll: true });
    };
    q("#switch-venue").onclick = () => {
      switchVenue(venue === "restaurant" ? "cafe" : "restaurant");
      q("#place-query-clear").focus({ preventScroll: true });
    };
  }
  function expand(on: boolean) {
    expanded = on;
    document.body.classList.toggle("expanded", on);
    if (q("#grip")) {
      q("#grip").setAttribute("aria-expanded", String(on));
      q("#map-toggle").hidden = !on;
    }
    window.scrollTo(0, 0);
  }
  const grip = q("#grip");
  if (grip) {
    let y: number | null = null,
      dragged = false;
    grip.onpointerdown = (e) => {
      y = e.clientY;
      dragged = false;
      grip.setPointerCapture(e.pointerId);
    };
    grip.onpointerup = (e) => {
      if (y !== null && Math.abs(e.clientY - y) > 28) {
        dragged = true;
        expand(e.clientY < y);
      }
      y = null;
    };
    grip.onpointercancel = () => (y = null);
    grip.onclick = (e) => {
      if (!dragged || e.detail === 0) expand(!expanded);
      dragged = false;
    };
    q("#map-toggle").onclick = () => {
      expand(false);
      grip.focus({ preventScroll: true });
    };
    q("#mini").onclick = (e) =>
      detail(selected, e.currentTarget as HTMLElement);
  }
  function setStay(s: SavedStay | null) {
    revision++;
    origin.clearGPS();
    radius = "all";
    if (s) origin.setStay(s);
    else origin.clearStay();
    messages("");
    q<HTMLDialogElement>("#stay").close();
    render();
    expand(false);
  }
  const stayInput = q<HTMLInputElement>("#stay-query");
  const lookup = stayLookup(
    lang,
    q<HTMLDialogElement>("#stay"),
    q("#live-stays"),
    setStay,
  );
  const pick = q("#pick-on-map");
  if (pick) {
    pick.onclick = () => {
      revision++;
      q<HTMLDialogElement>("#stay").close();
      expand(false);
      picking = true;
      q(".map-pick-bar").hidden = false;
      q(".camera").focus({ preventScroll: true });
    };
    q("#cancel-map-pick").onclick = () => {
      stopPicking();
      q(".origin").focus();
    };
    document.addEventListener("keydown", (e) => {
      if (picking && e.key === "Escape") {
        stopPicking();
        q(".origin").focus();
      }
    });
  }
  function suggestions() {
    lookup.cancel();
    const input = stayInput.value.trim(),
      list = q("#stay-list");
    list.replaceChildren();
    const note = q("#stay-help");
    const row = (s: SavedStay, sub: string) => {
      const b = el("button");
      b.className = "stay-option";
      b.append(el("strong", s.label), el("small", sub));
      b.onclick = () => setStay(s);
      list.append(b);
    };
    if (/^(?:https?:|maps\.|goo\.gl|[+-]?\d+\s*[.,])/.test(input)) {
      const match = parseGoogleMapsCoords(input);
      if (match.ok) {
        note.textContent = t(
          "지도 중심이 숙소와 일치하는지 확인한 뒤 선택하세요.",
          "Confirm the map center is your stay before selecting.",
        );
        row(
          {
            label: t("지도에서 지정한 숙소", "Map location"),
            lat: match.lat,
            lng: match.lng,
            source: "url",
          },
          t("이 위치를 출발지로 사용", "Use this location"),
        );
      } else
        note.textContent =
          match.reason === "short_url"
            ? t(
                "짧은 링크 대신 @위도,경도가 있는 전체 링크를 입력하세요.",
                "Use the full link with @lat,lng, not a short link.",
              )
            : t(
                "치앙마이 좌표를 확인하세요.",
                "Check the Chiang Mai coordinates.",
              );
      return;
    }
    lookup.search(input);
    const hits = searchStays(stays, input);
    note.textContent = hits.length
      ? t(`검색 결과 ${hits.length}곳`, `${hits.length} stays`)
      : t("일치하는 기본 숙소가 없습니다.", "No matching preset stays.");
    for (const s of hits)
      row(
        {
          id: s.id,
          label: s.name[lang],
          lat: s.lat,
          lng: s.lng,
          source: "preset",
        },
        s.name[lang === "ko" ? "en" : "ko"],
      );
  }
  stayInput.oninput = suggestions;
  q("#clear-stay").onclick = () => setStay(null);
  async function gps(b: HTMLElement) {
    const n = ++revision;
    if (origin.state().mode === "gps") {
      if (b.dataset.gps === "center") {
        camera(true);
        return;
      }
      origin.clearGPS();
      radius = "all";
      messages("");
      render();
      if (q<HTMLDialogElement>("#stay").open)
        q<HTMLDialogElement>("#stay").close();
      return;
    }
    const result = await locate(city.center, city.center);
    if (n !== revision) return;
    let ok = false;
    if (result.mode === "gps" && result.point) {
      try {
        origin.useGPS(result.point);
        ok = true;
      } catch {
        /* city catalog bounds are tighter than 50km */
      }
    }
    if (ok) {
      radius = "all";
      messages("");
      if (q<HTMLDialogElement>("#stay").open)
        q<HTMLDialogElement>("#stay").close();
      expand(false);
      render();
      camera(true);
    } else {
      const msg =
        result.notice === "denied"
          ? t(
              "위치 권한이 없습니다. 숙소를 선택하세요.",
              "Location denied. Choose your stay instead.",
            )
          : t(
              "치앙마이 내 위치를 사용할 수 없습니다. 숙소 기준은 유지됩니다.",
              "Local position unavailable. Your stay is unchanged.",
            );
      if (!q<HTMLDialogElement>("#stay").open) {
        stayInput.value = "";
        suggestions();
        show("stay", b);
      }
      q("#stay-help").textContent = msg;
    }
    track("gps_sort", lang);
  }
  function filterUI() {
    for (const b of all("[data-draft]"))
      b.setAttribute("aria-pressed", String(draft === b.dataset.draft));
    q("#open-only").setAttribute("aria-pressed", String(draftOpen));
  }
  q("#reset").onclick = () => {
    draft = "";
    draftOpen = false;
    filterUI();
  };
  q("#open-only").onclick = () => {
    draftOpen = !draftOpen;
    filterUI();
  };
  q("#apply").onclick = () => {
    food = draft;
    openOnly = draftOpen;
    render();
    q<HTMLDialogElement>("#filters").close();
  };
  document.addEventListener("click", (e) => {
    const b = (e.target as Element).closest<HTMLElement>("button,a");
    if (!b) return;
    const d = b.dataset;
    if ("close" in d) {
      b.closest("dialog")?.close();
      return;
    }
    if (d.sheet) {
      if (d.sheet === "stay") {
        stayInput.value = "";
        suggestions();
      }
      if (d.sheet === "filters") {
        draft = food;
        draftOpen = openOnly;
        filterUI();
      }
      show(d.sheet, b);
    } else if (d.gps) void gps(b);
    else if (d.radius && Object.hasOwn(radiusKm, d.radius)) {
      radius = d.radius as Radius;
      render(true);
    } else if (d.venue) {
      food = "";
      switchVenue(d.venue);
    } else if ("tag" in d) {
      tag = d.tag!;
      render();
    } else if ("draft" in d) {
      draft = d.draft!;
      filterUI();
    } else if (d.detail) {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      detail(d.detail, b);
    } else if (d.order) {
      q("#thai").textContent = d.thai!;
      q("#translation").textContent = d.translation!;
      q("#order-name").textContent = byId.get(d.order)!.name.th;
      q("#added").replaceChildren();
      all("[data-phrase]").forEach((c) =>
        c.setAttribute("aria-pressed", "false"),
      );
      show("order", b);
      track("menu_show_local", lang);
    } else if (d.general) {
      q("#general-thai").textContent = d.th!;
      q("#general-translation").textContent = b.textContent;
      for (const chip of all("[data-general]"))
        chip.setAttribute("aria-pressed", String(chip === b));
    } else if (d.phrase) {
      const active = b.getAttribute("aria-pressed") !== "true";
      if (active && ["for_here", "to_go"].includes(d.phrase))
        for (const c of all('[data-phrase="for_here"],[data-phrase="to_go"]'))
          c.setAttribute("aria-pressed", "false");
      b.setAttribute("aria-pressed", String(active));
      q("#added").replaceChildren(
        ...all("[data-phrase][aria-pressed=true]").map((c) =>
          el("p", c.dataset.th!),
        ),
      );
    } else if (d.save || d.remove) toggle((d.save || d.remove)!);
    else if ("share" in d) void share(b);
    else if ("mapLink" in d) track("map_open", lang);
  });
  savedLists();
  render();
  window.addEventListener("storage", () => {
    saved = readPicks(known);
    savedLists();
  });
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) {
      saved = readPicks(known);
      savedLists();
      render();
    }
  });
  window.setInterval(() => {
    if (!document.hidden) render();
  }, 60000);
}
