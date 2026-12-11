// Detail view: replace the example dish photo with the venue's own Google photo
// when our server can provide one (matched place ID, monthly cap not reached).
// One request per place per page view; nothing is persisted.
type GooglePhoto = { uri: string; attributions: { name: string; uri: string }[] };
const ID = /^[A-Za-z0-9_-]{10,128}$/;
const pending = new Map<string, Promise<GooglePhoto | null>>();

function load(id: string) {
  let p = pending.get(id);
  if (!p) {
    p = fetch(`/api/place-photo?id=${encodeURIComponent(id)}`, {
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((v) =>
        v?.ok &&
        typeof v.uri === "string" &&
        /^https:\/\/[a-z0-9.-]+\.googleusercontent\.com\//.test(v.uri)
          ? ({
              uri: v.uri,
              attributions: Array.isArray(v.attributions) ? v.attributions : [],
            } as GooglePhoto)
          : null,
      )
      .catch(() => null);
    pending.set(id, p);
  }
  return p;
}

function link(text: string, href: string) {
  if (!/^https:\/\//.test(href)) return document.createTextNode(text);
  const a = document.createElement("a");
  a.href = href;
  a.target = "_blank";
  a.rel = "noreferrer";
  a.textContent = text;
  return a;
}

export function enhancePlacePhoto(root: ParentNode, lang: "ko" | "en") {
  const media = root.querySelector<HTMLElement>(".media[data-gphoto]");
  const id = media?.dataset.gphoto ?? "";
  if (!media || !ID.test(id)) return;
  void load(id).then((photo) => {
    if (!photo || !media.isConnected) return;
    const img = media.querySelector("img"),
      note = media.querySelector(".photo-note");
    if (!img || !note) return;
    const next = new Image();
    next.referrerPolicy = "no-referrer";
    next.onload = () => {
      if (!media.isConnected) return;
      img.referrerPolicy = "no-referrer";
      img.src = photo.uri;
      img.alt = lang === "ko" ? "가게 사진" : "Venue photo";
      media.dataset.photoSource = "google";
      const parts: Node[] = [
        document.createTextNode(
          (lang === "ko" ? "가게 사진" : "Venue photo") + ": ",
        ),
      ];
      photo.attributions.slice(0, 2).forEach((a, i) => {
        if (i) parts.push(document.createTextNode(", "));
        parts.push(link(String(a.name).slice(0, 80), String(a.uri ?? "")));
      });
      if (photo.attributions.length) parts.push(document.createTextNode(", "));
      parts.push(document.createTextNode("Google Maps"));
      note.replaceChildren(...parts);
    };
    next.src = photo.uri;
  });
}
