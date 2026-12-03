import type { Options, Result } from "../../../core/types";
import { VELASTACK_POCKETBASE } from "../../../core/constants";
import { teamCreates, teamCreatesWithEmail } from "./email";

export async function generate(options: Options) {
  // In a project that already has email, the invitation is sent by it.
  // enable-email writes the same files when it is the one to run second.
  const creates = options.features.email
    ? teamCreatesWithEmail()
    : teamCreates();

  return {
    creates,
    modifies: [],
    deletes: [],
    components: [
      "card",
      "button",
      "avatar",
      "badge",
      "table",
      "alert-dialog",
      "form",
      "input",
      "dialog",
      "select",
      "dropdown-menu",
    ],
    // `requireUser` in the generated code is new in this floor of
    // @velastack/pocketbase: a project on an older release is raised to it.
    packages: [VELASTACK_POCKETBASE],
    collections: [],
    collectionPatches: [],
    collectionDrops: [],
  } satisfies Result;
}
