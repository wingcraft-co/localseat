import { build } from "vite";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
// Bundle the installed Leaflet ESM modules without loosening the dist resource
// gate. This raster-only view needs neither legacy VML/SVG probes nor HTML icons.
export async function GET() {
  const license = await readFile("node_modules/leaflet/LICENSE", "utf8");
  const out = await build({
    configFile: false,
    publicDir: false,
    logLevel: "error",
    plugins: [
      {
        name: "leaflet-raster-dom-only",
        transform(code, id) {
          if (id.endsWith("/leaflet/src/core/Browser.js"))
            return code.replace(
              /var inlineSvg = [\s\S]+?(?=\/\/ @property mac:)/,
              "var inlineSvg = false, vml = false;\n",
            );
          if (id.endsWith("/leaflet/src/layer/marker/DivIcon.js"))
            return code.replace(
              /(div\.)\w+ = options\.html !== false \? options\.html : '';/,
              "div.replaceChildren();",
            );
        },
      },
    ],
    build: {
      write: false,
      minify: "esbuild",
      rollupOptions: {
        input: resolve("src/components/leaflet-runtime.js"),
        preserveEntrySignatures: "strict",
        output: { format: "es", banner: `/*! Leaflet | ${license} */` },
      },
    },
  });
  const chunk = Array.isArray(out) ? out[0] : out;
  if (!("output" in chunk) || chunk.output[0].type !== "chunk")
    throw Error("Missing Leaflet module");
  return new Response(chunk.output[0].code, {
    headers: { "Content-Type": "text/javascript" },
  });
}
