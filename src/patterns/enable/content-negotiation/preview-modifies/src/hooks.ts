import type { Reroute } from "@sveltejs/kit/hooks";
import { reroute as negotiateReroute } from "#lib/negotiate.js";

export const reroute: Reroute = ({ url }) => negotiateReroute(url.pathname);
