import type { LayoutServerLoadEvent } from "./$types";
import { requireUser } from "@velastack/pocketbase/auth";

export const load = async ({ locals, depends }: LayoutServerLoadEvent) => {
  const user = requireUser();
  const breadcrumbs = [{ title: "Home", url: "/dashboard" }];
  const notificationsList = await locals.pb
    .collection("notifications")
    .getList(1, 5, {
      filter: locals.pb.filter("user = {:user} && read = false", {
        user: user.id,
      }),
      sort: "-created",
    });
  const notifications = {
    count: notificationsList.totalItems,
    items: notificationsList.items,
  };
  depends("app:notifications");

  return {
    user,
    breadcrumbs,
    notifications,
  };
};
