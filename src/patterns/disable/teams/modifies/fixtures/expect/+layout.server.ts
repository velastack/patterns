import { requireUser } from "@velastack/pocketbase/auth";

export const load = () => {
  const user = requireUser();
  const breadcrumbs = [{ title: "Home", url: "/dashboard" }];

  return {
    user,
    breadcrumbs,
  };
};
