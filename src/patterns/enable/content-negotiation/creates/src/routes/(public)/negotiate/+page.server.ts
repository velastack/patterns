import type { PageServerLoadEvent } from "./$types";
import { negotiate } from "#lib/negotiate.js";

export const load = async ({ locals }: PageServerLoadEvent) => {
  const message = "Hello, content negotiation!";

  return {
    message,
    ...negotiate(locals, {
      "text/markdown": () => `# ${message}`,
    }),
  };
};
