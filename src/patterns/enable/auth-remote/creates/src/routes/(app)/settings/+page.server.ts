import type { PageServerLoadEvent } from './$types';

export const load = async ({ parent }: PageServerLoadEvent) => {
  const { user } = await parent();

  return { user };
};
