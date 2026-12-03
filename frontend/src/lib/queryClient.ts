import { QueryClient } from '@tanstack/react-query';

/**
 * One client for the whole app. Defaults matter here: with the library defaults
 * (`staleTime: 0`, `retry: 3`, focus refetching) every tab switch refetched the
 * dashboard, and a failed request was retried three times before the error state
 * appeared. Data is treated as fresh for 30s, a failed request retries once with
 * a short backoff, and background polling hooks stay in charge of refreshes.
 */
export const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            staleTime: 30_000,
            gcTime: 5 * 60_000,
            retry: 1,
            refetchOnWindowFocus: false,
            refetchOnReconnect: true,
        },
        mutations: {
            // A ledger write is not idempotent: retrying a POST after a network
            // failure can post the same transaction twice.
            retry: 0,
        },
    },
});
