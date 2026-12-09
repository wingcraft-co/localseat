import assert from "node:assert/strict";
import { parse } from "parse5";
import postcss from "postcss";
import values from "postcss-value-parser";
export const fontURL =
  "https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css";
// Audit fetched subresources, not outbound map/evidence hyperlinks.
export function checkResources(file, text, site, ga = "") {
  const base = new URL(file, site + "/");
  const check = (value, exception = false) => {
    const u = URL.parse(value, base);
    assert(
      u &&
        ((u.origin === base.origin &&
          /^https?:$/.test(u.protocol) &&
          !u.username &&
          !u.password) ||
          exception),
      `${file}: unexpected resource`,
    );
  };
  function css(input) {
    postcss.parse(input).walk((n) => {
      if (n.type === "atrule" && n.name.toLowerCase() === "import") {
        const arg = values(n.params).nodes[0];
        const target =
          arg.type === "function" ? arg.nodes[0]?.value : arg.value;
        check(target, target === fontURL);
      }
      if (n.type === "decl")
        values(n.value).walk((x) => {
          if (x.type === "function" && x.value.toLowerCase() === "url") {
            check(x.nodes[0]?.value);
            return false;
          }
        });
    });
  }
  if (file.endsWith(".css")) return css(text);
  function visit(node) {
    const tag = node.tagName,
      a = Object.fromEntries((node.attrs ?? []).map((x) => [x.name, x.value]));
    assert(
      !["iframe", "embed", "object", "base", "foreignObject"].includes(tag),
      `${file}: embedded resource`,
    );
    if (file.endsWith(".svg"))
      assert(
        tag !== "script" && !Object.keys(a).some((k) => /^on/i.test(k)),
        `${file}: active SVG`,
      );
    if (tag === "link" && a.href) {
      if (!["canonical", "alternate"].includes(a.rel))
        check(
          a.href,
          (a.rel === "stylesheet" && a.href === fontURL) ||
            (a.rel === "preconnect" && a.href === "https://cdn.jsdelivr.net") ||
            (a.rel === "icon" && a.href === "data:,"),
        );
      else check(a.href);
    }
    for (const key of ["src", "poster", "background"])
      if (a[key])
        check(
          a[key],
          tag === "script" &&
            !!ga &&
            a[key] === `https://www.googletagmanager.com/gtag/js?id=${ga}`,
        );
    for (const key of ["srcset", "imagesrcset"])
      if (a[key])
        for (const candidate of a[key].split(","))
          check(candidate.trim().split(/\s+/)[0]);
    if (a.href && node.namespaceURI === "http://www.w3.org/2000/svg")
      check(a.href);
    if (a.style) css(`x{${a.style}}`);
    if (tag === "style") css(node.childNodes.map((c) => c.value).join(""));
    for (const c of node.childNodes ?? []) visit(c);
    if (node.content) visit(node.content);
  }
  visit(parse(text));
}
