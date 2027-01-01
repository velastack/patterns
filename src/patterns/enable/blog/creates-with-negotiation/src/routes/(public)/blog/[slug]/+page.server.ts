import type { PageServerLoadEvent } from "./$types";
import { negotiate } from "#lib/negotiate.js";
import { getBlogPostRaw } from "#lib/content.js";

export const load = async ({ params, locals }: PageServerLoadEvent) => {
  return {
    ...negotiate(locals, {
      "text/markdown": () => getBlogPostRaw(params.slug) ?? "",
    }),
  };
};
