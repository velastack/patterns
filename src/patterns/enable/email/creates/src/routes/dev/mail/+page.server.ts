// @wc-ignore-file
import { previews } from './previews';

export const load = async () => {
	return {
		previews: (await previews()).map(({ id, name, kind, samples }) => ({ id, name, kind, samples }))
	};
};
