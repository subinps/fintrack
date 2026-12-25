import { useQuery } from '@tanstack/react-query';
import api from '../lib/api';
import type { Insight, Digest, PortfolioAnalytics } from './useFinance';

export interface SearchHitTransaction {
  id: number;
  date: string;
  description: string;
  amount: string;
  accountName: string | null;
  tags: string[];
}

export interface SearchHitAccount {
  id: number;
  name: string;
  type: string;
  balance: string;
}

export interface SearchResults {
  query: string;
  transactions: SearchHitTransaction[];
  accounts: SearchHitAccount[];
  totals: { transactions: number; accounts: number };
}

/**
 * Server-side search across descriptions, tags, amounts and account names.
 * The backend mounts the insights router at /api with the search handler at
 * /search, so the canonical path is /search (same as web global search).
 * The old /insights/search path only existed in the local-mode router, so
 * hosted search 404ed on every attempt.
 */
export async function fetchSearchResults(term: string): Promise<SearchResults> {
  return (await api.get<SearchResults>('/search', { params: { q: term } })).data;
}

export function useSearch(query: string) {
  const term = query.trim();
  return useQuery<SearchResults>({
    queryKey: ['search', term],
    queryFn: () => fetchSearchResults(term),
    enabled: term.length >= 2,
    staleTime: 30_000,
  });
}

export function useInsights() {
  return useQuery<{ insights: Insight[]; generatedAt: string }>({
    queryKey: ['insights'],
    queryFn: async () => (await api.get('/insights')).data,
    staleTime: 5 * 60_000,
  });
}

export function useDigest() {
  return useQuery<Digest>({
    queryKey: ['insights', 'digest'],
    queryFn: async () => (await api.get('/insights/digest')).data,
    staleTime: 5 * 60_000,
  });
}

export function usePortfolioAnalytics() {
  return useQuery<PortfolioAnalytics>({
    queryKey: ['investments', 'analytics'],
    queryFn: async () => (await api.get('/investments/analytics')).data,
  });
}

export interface NetWorthPoint {
  date: string;
  netWorth: number;
  assets: number;
  liabilities: number;
}

/** `/analytics/net-worth-history` recomputes today's snapshot, then returns the series in paise. */
export function useNetWorthPoints() {
  return useQuery<NetWorthPoint[]>({
    queryKey: ['netWorthHistory'],
    queryFn: async () => (await api.get('/analytics/net-worth-history')).data,
    staleTime: 60_000,
  });
}

export interface NetWorthSnapshotRow {
  id?: number;
  date: string;
  netWorth: string;
  assets: string;
  liabilities: string;
}

/** Manually recorded snapshots (`/networth`). */
export function useNetWorthSnapshots() {
  return useQuery<NetWorthSnapshotRow[]>({
    queryKey: ['networth', 'snapshots'],
    queryFn: async () => {
      const { data } = await api.get('/networth');
      return Array.isArray(data) ? data : data?.data ?? [];
    },
  });
}
