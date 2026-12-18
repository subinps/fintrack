import { useQuery } from '@tanstack/react-query';
import api from '../lib/api';

export interface RegisteredRoute {
  method: string;
  path: string;
}

export interface RouteCatalog {
  routes: RegisteredRoute[];
  counts: { total: number };
}

/**
 * The routes the running API answers, read from its own router stack through
 * the public catalog endpoint. The reference page compares its table with this
 * so the two cannot drift apart silently.
 */
export function useRouteCatalog() {
  return useQuery<RouteCatalog>({
    queryKey: ['catalog', 'routes'],
    staleTime: 5 * 60 * 1000,
    retry: false,
    queryFn: async () =>
      (await api.get('/catalog/routes', { signal: AbortSignal.timeout(8000) })).data.data as RouteCatalog,
  });
}
