import type * as Leaflet from "leaflet";
import type { Lang, Place, Point } from "../schemas/types";
import { badge, michelin } from "../lib/curation";
type State = {
  ids: Set<string>;
  selected: string;
  stay: Point | null;
  gps: Point | null;
  distance: (p: Place) => number | null;
};
type Box = { x: number; y: number; w: number; h: number };
const intersects = (a: Box, b: Box) =>
  Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 6 &&
  Math.abs(a.y - b.y) < (a.h + b.h) / 2 + 6;
export async function mountMap(
  host: HTMLElement,
  places: Place[],
  lang: Lang,
  state: () => State,
  select: (id: string) => void,
  pick: (point: Point) => void,
) {
  const modulePath = "/leaflet-map.js";
  // Google Map Tiles session from our server (key stays out of the build).
  const TOKEN = /^[\w-]{10,400}$/;
  const tiles = fetch(`/api/map-tiles?lang=${lang}`, { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((t) =>
      t?.ok && TOKEN.test(t.session) && TOKEN.test(t.key)
        ? (t as { session: string; key: string })
        : null,
    )
    .catch(() => null);
  const L: typeof Leaflet = await import(/* @vite-ignore */ modulePath);
  const map = L.map(host, {
    center: [18.792, 98.978],
    zoom: 13,
    minZoom: 10,
    maxZoom: 19,
    maxBounds: [
      [18.62, 98.8],
      [18.98, 99.15],
    ],
    zoomControl: false,
    attributionControl: false,
    zoomAnimation: false,
    fadeAnimation: false,
    markerZoomAnimation: false,
  });
  map.on("click", (e: Leaflet.LeafletMouseEvent) =>
    pick({ lat: e.latlng.lat, lng: e.latlng.lng }),
  );
  const tileNotice =
    host.parentElement!.querySelector<HTMLElement>(".tile-notice")!;
  const credit = host.parentElement!.querySelector<HTMLElement>(".credit")!,
    copyright = credit.querySelector<HTMLElement>("[data-copyright]")!;
  void tiles.then((t) => {
    if (!t) {
      tileNotice.hidden = false;
      layout();
      return;
    }
    const auth = new URLSearchParams({ session: t.session, key: t.key });
    // 2x tiles cover the same area as 256px tiles: one billed tile per slot.
    L.tileLayer(`https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?${auth}`, {
      maxZoom: 19,
      referrerPolicy: "no-referrer",
    })
      .on("tileerror", () => {
        tileNotice.hidden = false;
        layout();
      })
      .on("tileload", () => {
        tileNotice.hidden = true;
        layout();
      })
      .addTo(map);
    credit.hidden = false;
    // Google requires the data attribution for the visible viewport (not billed).
    let timer = 0,
      asked = "";
    const attribute = () => {
      clearTimeout(timer);
      timer = window.setTimeout(async () => {
        const b = map.getBounds(),
          q = new URLSearchParams({
            session: t.session,
            key: t.key,
            zoom: String(map.getZoom()),
            north: b.getNorth().toFixed(5),
            south: b.getSouth().toFixed(5),
            east: b.getEast().toFixed(5),
            west: b.getWest().toFixed(5),
          }).toString();
        if (q === asked) return;
        asked = q;
        try {
          const r = await fetch(
            "https://tile.googleapis.com/tile/v1/viewport?" + q,
            { referrerPolicy: "no-referrer", credentials: "omit" },
          );
          const v = r.ok ? await r.json() : null;
          if (typeof v?.copyright === "string")
            copyright.textContent = v.copyright.slice(0, 160);
        } catch {}
        layout();
      }, 300);
    };
    map.on("moveend zoomend", attribute);
    attribute();
    layout();
  });
  function marker(node: HTMLElement, geo: Point) {
    return L.marker(geo, {
      interactive: false,
      keyboard: false,
      icon: L.divIcon({
        html: node,
        className: "marker-wrap",
        iconSize: [0, 0],
      }),
    }).addTo(map);
  }
  const pins = places.map((p) => {
    const btn = document.createElement("button"),
      b = badge(p, lang);
    btn.className = "pin pin--pill";
    btn.type = "button";
    btn.textContent = b.text;
    btn.setAttribute("aria-label", b.label);
    btn.dataset.pin = p.id;
    btn.onclick = (e) => {
      e.stopPropagation();
      select(p.id);
    };
    const m = marker(btn, p.geo);
    return { p, btn, m, width: 0 };
  });
  const home = document
      .querySelector<HTMLTemplateElement>("#home-symbol")!
      .content.firstElementChild!.cloneNode(true) as HTMLElement,
    dot = document.createElement("span");
  dot.className = "gps-dot";
  dot.setAttribute("role", "img");
  dot.setAttribute(
    "aria-label",
    lang === "ko" ? "현재 위치" : "Current location",
  );
  const origins = [home, dot].map((n) =>
    marker(n, { lat: 18.792, lng: 98.978 }).setZIndexOffset(10000),
  );
  function layout() {
    if (!host.clientWidth) return;
    const s = state(),
      size = map.getSize(),
      reserved: Box[] = [],
      base = host.getBoundingClientRect(),
      pillHeight = parseFloat(
        getComputedStyle(host).getPropertyValue("--le-pin-h"),
      );
    // Do not place a pill under chrome or over either origin symbol.
    for (const el of host.parentElement!.querySelectorAll(
      ".recenter,.credit,.tile-notice:not([hidden])",
    )) {
      const r = el.getBoundingClientRect();
      reserved.push({
        x: r.x + r.width / 2 - base.x,
        y: r.y + r.height / 2 - base.y,
        w: r.width,
        h: r.height,
      });
    }
    [s.stay, s.gps].forEach((p, i) => {
      const n = i ? dot : home;
      n.hidden = !p;
      if (p) {
        origins[i].setLatLng(p);
        const pt = map.latLngToContainerPoint(p);
        reserved.push({
          x: pt.x,
          y: pt.y - (i ? 0 : 12),
          w: i ? 24 : 48,
          h: i ? 24 : 56,
        });
      }
    });
    const priority = (p: Place) =>
      +(s.selected === p.id) * 4 + +michelin(p) * 2 + +!!p.ops.fieldVerifiedAt;
    const ordered = [...pins].sort(
      (a, b) =>
        priority(b.p) - priority(a.p) ||
        (s.distance(a.p) ?? 0) - (s.distance(b.p) ?? 0) ||
        b.p.localEvidence.distinctSourceCount -
          a.p.localEvidence.distinctSourceCount ||
        a.p.id.localeCompare(b.p.id),
    );
    for (const item of ordered) {
      const { p, btn, m } = item,
        pt = map.latLngToContainerPoint(p.geo);
      btn.hidden =
        !s.ids.has(p.id) ||
        pt.x < 0 ||
        pt.x > size.x ||
        pt.y < 0 ||
        pt.y > size.y - 16;
      if (btn.hidden) continue;
      if (!item.width) {
        btn.className = "pin pin--pill";
        item.width = btn.getBoundingClientRect().width;
      }
      const box = { x: pt.x, y: pt.y, w: item.width, h: pillHeight };
      const active = p.id === s.selected,
        pill =
          active ||
          (pt.x >= box.w / 2 &&
            pt.x <= size.x - box.w / 2 &&
            pt.y >= box.h / 2 &&
            pt.y <= size.y - 16 - box.h / 2 &&
            !reserved.some((r) => intersects(r, box)));
      btn.className = pill ? "pin pin--pill" : "pin pin--dot";
      btn.setAttribute("aria-pressed", String(active));
      m.setZIndexOffset(active ? 8000 : pill ? 4000 : 0);
      if (pill) reserved.push(box);
    }
    host.dataset.zoom = String(map.getZoom());
  }
  map.on("moveend zoomend resize", layout);
  let needsFit = false;
  function fit() {
    needsFit = !host.clientWidth;
    if (needsFit) return;
    const s = state(),
      origin = s.gps ?? s.stay;
    if (!origin) return;
    const bounds: Leaflet.LatLngTuple[] = [
      origin,
      ...places.filter((p) => s.ids.has(p.id)).map((p) => p.geo),
    ].map((p) => [p.lat, p.lng]);
    const options = { padding: [32, 40] as Leaflet.PointTuple, maxZoom: 16 };
    map.stop();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches)
      map.fitBounds(bounds, options);
    else map.flyToBounds(bounds, { ...options, duration: 0.35 });
  }
  new ResizeObserver(() => {
    if (host.clientWidth) {
      map.invalidateSize({ pan: false });
      if (needsFit) fit();
      layout();
    }
  }).observe(host);
  document.fonts.ready.then(() => {
    pins.forEach((i) => (i.width = 0));
    layout();
  });
  layout();
  return (center: boolean | "fit" = false) => {
    const s = state(),
      p = s.gps ?? s.stay;
    if (center === "fit") fit();
    else if (center && p) map.panTo(p, { animate: false });
    layout();
  };
}
