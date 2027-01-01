import type { LayoutServerLoadEvent } from "./$types";

export const load = async ({ parent }: LayoutServerLoadEvent) => {
  const { breadcrumbs } = await parent();

  return {
    breadcrumbs: [...breadcrumbs, { title: "Billing", url: "/billing" }],
  };
};
