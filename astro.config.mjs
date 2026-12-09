import { readdirSync } from "node:fs";
import { defineConfig } from "astro/config";
const site = new URL(
  process.env.PUBLIC_BASE_URL || "https://localseat.wingcraft.co",
);
if (
  !["http:", "https:"].includes(site.protocol) ||
  site.href !== site.origin + "/"
)
  throw Error("PUBLIC_BASE_URL must be an HTTP(S) origin");
export default defineConfig({
  output: "static",
  trailingSlash: "always",
  site: site.origin,
  devToolbar: { enabled: false },
  vite: {
    envDir: "src/build-env",
    define: {
      __DEDICATED_ART__: JSON.stringify(
        readdirSync(new URL("./public/art/places/", import.meta.url))
          .filter((f) => f.endsWith(".svg"))
          .map((f) => f.slice(0, -4)),
      ),
    },
  },
});
