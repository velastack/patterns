import type { LayoutServerLoadEvent } from "./$types";
import { requireUser } from "@velastack/pocketbase/auth";

export const load = async ({ locals, depends }: LayoutServerLoadEvent) => {
  const user = requireUser();
  // [!code highlight:3]
  const team = locals.team;
  const teams = await locals.pb.collection("teams").getFullList();
  depends("app:team");

  const breadcrumbs = [{ title: "Home", url: "/dashboard" }];

  return { user, team, teams, breadcrumbs };
};
