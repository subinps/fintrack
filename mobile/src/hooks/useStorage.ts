import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../lib/api';

export type StorageProviderId = 'google_drive' | 'telegram';
export type StorageChoice = 'platform' | StorageProviderId;

export const MOBILE_STORAGE_RETURN = 'fyndmoney://settings/storage';

export interface StorageProviderInfo {
  id: StorageProviderId;
  name: string;
  configured: boolean;
  authType: 'oauth' | 'bot_token';
}

export interface StorageConnection {
  id: string;
  provider: StorageProviderId;
  providerName: string;
  label: string;
  status: 'ACTIVE' | 'INACTIVE' | 'ERROR';
  lastError: string | null;
  lastCheckedAt: string | null;
  credentialHints: Record<string, string>;
  createdAt: string;
}

export function useStorageConnections(enabled = true) {
  return useQuery<StorageConnection[]>({
    queryKey: ['storage', 'connections'],
    queryFn: async () => {
      const res = await api.get('/storage/connections');
      return (res.data ?? []) as StorageConnection[];
    },
    enabled,
  });
}

export function useStorageProviders(enabled = true) {
  return useQuery<StorageProviderInfo[]>({
    queryKey: ['storage', 'providers'],
    queryFn: async () => {
      const res = await api.get('/storage/providers');
      return (res.data?.providers ?? []) as StorageProviderInfo[];
    },
    enabled,
  });
}

export function useStartGoogleDrive() {
  return useMutation({
    mutationFn: async (redirect?: string) => {
      const res = await api.get('/storage/google/start', {
        params: redirect ? { redirect } : undefined,
      });
      return res.data as { url: string };
    },
  });
}

export function useConnectTelegram() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { botToken: string; chatId: string }) => {
      const res = await api.post('/storage/telegram', input);
      return res.data as { id: string; provider: StorageProviderId; label: string; status: string };
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['storage'] });
      void queryClient.invalidateQueries({ queryKey: ['attachments', 'usage'] });
    },
  });
}

export function useDisconnectStorage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (provider: StorageProviderId) => {
      await api.delete(`/storage/${provider}`);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['storage'] });
      void queryClient.invalidateQueries({ queryKey: ['attachments', 'usage'] });
    },
  });
}

export function useTestStorage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (provider: StorageProviderId) => {
      const res = await api.post(`/storage/${provider}/test`);
      return res.data as { ok: boolean };
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['storage', 'connections'] });
    },
  });
}

export function useSetActiveStorage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (provider: StorageChoice) => {
      const res = await api.put('/storage/active', { provider });
      return res.data as { activeProvider: StorageChoice };
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['storage'] });
      void queryClient.invalidateQueries({ queryKey: ['attachments', 'usage'] });
    },
  });
}
