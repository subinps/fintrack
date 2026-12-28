import { useMutation, useQuery } from '@tanstack/react-query';
import api from '../lib/api';

export type SubscriptionState = 'SELF_HOSTED' | 'EXEMPT' | 'TRIAL' | 'ACTIVE' | 'PAST_DUE' | 'EXPIRED';

export interface BillingStatus {
  billingEnabled: boolean;
  hasCloudAccess: boolean;
  status: SubscriptionState;
  priceInr: number;
  trialDays: number;
  trialEndsAt: string | null;
  trialDaysLeft: number;
  currentPeriodEnd: string | null;
  provider: string | null;
  razorpayConfigured: boolean;
  canSubscribeWeb: boolean;
}

export function useBillingStatus(enabled = true) {
  return useQuery<BillingStatus>({
    queryKey: ['billing', 'status'],
    enabled,
    staleTime: 60_000,
    queryFn: async () => (await api.get('/billing/status')).data.data as BillingStatus,
  });
}

export function useStartRazorpaySubscription() {
  return useMutation({
    mutationFn: async () =>
      (await api.post('/billing/razorpay/subscribe')).data.data as {
        subscriptionId: string;
        shortUrl: string | null;
        keyId: string;
      },
  });
}

export function useCancelRazorpaySubscription() {
  return useMutation({
    mutationFn: async () =>
      (await api.post('/billing/razorpay/cancel')).data.data as {
        subscriptionId: string;
        status: string;
        cancelAtCycleEnd: boolean;
      },
  });
}
