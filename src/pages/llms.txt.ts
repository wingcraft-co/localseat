import {brand} from "../lib/seo";
import type { APIRoute } from "astro";
export const GET: APIRoute = ({ site }) =>
  new Response(
    `# ${brand.name} (${brand.ko})\n\n> ${brand.description.ko} / ${brand.description.en}. Hours are estimates, not live availability.\n\n- [한국어](${new URL("/ko/chiangmai/", site)})\n- [English](${new URL("/en/chiangmai/", site)})\n`,
  );
