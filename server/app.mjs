import http from "node:http";
import { isIP } from "node:net";
import { constants, readFileSync, realpathSync } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createLookup, makeBudget } from "./stay-proxy.mjs";
import { createTileSessions } from "./map-tiles.mjs";
import { createPhotoLookup } from "./place-photo.mjs";

const types = {
  ".html": "text/html; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};
const fallback = { ok: false, fallback: true, items: [] };
function clientIP(req) {
  // The loopback-only ingress must replace X-Forwarded-For with a trusted chain.
  let ip =
    req.headers["x-forwarded-for"]?.split(",")[0].trim() ||
    req.socket.remoteAddress;
  if (ip?.startsWith("::ffff:") && isIP(ip.slice(7)) === 4) ip = ip.slice(7);
  if (isIP(ip) === 6) return new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  return isIP(ip) === 4 ? ip : undefined;
}

export function createAppHandler({
  distDir,
  gitSha = "",
  lookup,
  tiles = async () => ({ ok: false }),
  photo = async () => ({ ok: false }),
}) {
  const root = realpathSync(distDir);
  return async function handle(req, res) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Cache-Control", "no-store");
    const empty = (code) => {
      res.writeHead(code);
      res.end();
    };
    const json = (value) => {
      const body = JSON.stringify(value);
      res.writeHead(200, {
        "Content-Type": types[".json"],
        "Content-Length": Buffer.byteLength(body),
      });
      res.end(req.method === "HEAD" ? undefined : body);
    };
    try {
      if (!["GET", "HEAD"].includes(req.method)) {
        res.setHeader("Allow", "GET, HEAD");
        return empty(405);
      }
      // Inspect the origin-form request target BEFORE any URL dot-segment normalization.
      const [raw] = req.url.split("?", 1);
      if (!raw.startsWith("/") || /\/\/|%2f|%5c/i.test(raw)) return empty(403);
      let path;
      try {
        path = decodeURIComponent(raw);
      } catch {
        return empty(404);
      }
      if (
        /[\\\x00-\x1f\x7f]/.test(path) ||
        path.split("/").some((s) => s.startsWith("."))
      )
        return empty(403);
      if (path === "/api/health")
        return json({ ok: true, service: "localseat", version: gitSha });
      if (path === "/api/stay-search" || path === "/api/stay-detail") {
        if (req.method !== "GET") {
          res.setHeader("Allow", "GET");
          return empty(405);
        }
        let result;
        try {
          result = await lookup({
            url: req.url,
            method: req.method,
            ip: clientIP(req),
          });
        } catch {
          result = fallback;
        }
        return json(result);
      }
      if (path === "/api/place-photo") {
        const q = new URLSearchParams(req.url.slice(raw.length + 1));
        let result;
        try {
          result =
            q.size === 1 && q.has("id")
              ? await photo({ id: q.get("id"), ip: clientIP(req) })
              : { ok: false };
        } catch {
          result = { ok: false };
        }
        return json(result);
      }
      if (path === "/api/map-tiles") {
        const q = new URLSearchParams(req.url.slice(raw.length + 1));
        let result;
        try {
          result =
            q.size === 1 && ["ko", "en"].includes(q.get("lang"))
              ? await tiles(q.get("lang"))
              : { ok: false };
        } catch {
          result = { ok: false };
        }
        return json(result);
      }
      const picks = /^\/(ko|en)\/chiangmai\/picks(?:\/|$)/.test(path);
      if (picks) res.setHeader("X-Robots-Tag", "noindex, follow");
      // dist is immutable in production. Reject symlinks anywhere in the requested path,
      // including index.html, not just links that currently point outside the root.
      let file = resolve(root, "." + path);
      if ((await realpath(file)) !== file) return empty(403);
      if ((await lstat(file)).isDirectory()) {
        if (!path.endsWith("/")) {
          res.setHeader("Location", raw + "/" + req.url.slice(raw.length));
          res.setHeader("Cache-Control", "no-cache");
          return empty(308);
        }
        file = join(file, "index.html");
      } else if (path.endsWith("/")) return empty(404);
      const fd = await open(
        file,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        const stat = await fd.stat();
        if (!stat.isFile()) return empty(404);
        const type =
          types[extname(file).toLowerCase()] ?? "application/octet-stream";
        const cache = path.startsWith("/_astro/")
          ? "public, max-age=31536000, immutable"
          : !picks && type.startsWith("image/") && type !== "image/svg+xml"
            ? "public, max-age=3600"
            : "no-cache";
        res.writeHead(200, {
          "Content-Type": type,
          "Cache-Control": cache,
          "Content-Length": stat.size,
        });
        if (req.method === "HEAD") res.end();
        else await pipeline(fd.createReadStream(), res);
      } finally {
        await fd.close();
      }
    } catch (err) {
      if (res.headersSent || res.destroyed) return res.destroy();
      return empty(
        ["ENOENT", "ENOTDIR", "ELOOP", "EACCES"].includes(err.code) ? 404 : 500,
      );
    }
  };
}

// A writable image layer is not persistent storage. Never bill against it even
// if the operator accidentally omits both the bind mount and --read-only.
function runtimeBudget(dir, cap) {
  if (dir === "/app/data" || dir.startsWith("/app/data/")) {
    try {
      if (
        !readFileSync("/proc/self/mountinfo", "utf8")
          .split("\n")
          .some((l) => l.split(" ")[4] === "/app/data")
      )
        return () => false;
    } catch {
      return () => false;
    }
  }
  return makeBudget(dir, cap);
}
const dataDir = (env, name) => resolve(process.env[env] || "/app/data/" + name);
function knownPlaceIds() {
  try {
    const file = new URL("../src/data/google-places.chiangmai.json", import.meta.url);
    return new Set(Object.values(JSON.parse(readFileSync(file, "utf8")).places));
  } catch {
    return new Set();
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const handler = createAppHandler({
    distDir: fileURLToPath(new URL("../dist", import.meta.url)),
    gitSha: process.env.LOCALSEAT_GIT_SHA || "",
    lookup: createLookup({
      key: process.env.GOOGLE_MAPS_API_KEY,
      reserve: runtimeBudget(
        dataDir("STAY_BUDGET_DIR", "stay-budget"),
        process.env.STAY_SEARCH_MONTHLY_CAP,
      ),
    }),
    photo: createPhotoLookup({
      key: process.env.GOOGLE_MAPS_API_KEY,
      known: knownPlaceIds(),
      reserve: runtimeBudget(
        dataDir("PHOTO_BUDGET_DIR", "photo-budget"),
        process.env.PLACE_PHOTO_MONTHLY_CAP ?? "900",
      ),
    }),
    tiles: createTileSessions({ key: process.env.GOOGLE_MAP_TILES_KEY }),
  });
  const server = http.createServer(
    { maxHeaderSize: 8192, headersTimeout: 10000, requestTimeout: 15000 },
    handler,
  );
  server.listen(Number(process.env.APP_PORT) || 8000, "0.0.0.0");
  const stop = () => {
    server.close();
    setTimeout(() => server.closeAllConnections(), 6000).unref();
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}
