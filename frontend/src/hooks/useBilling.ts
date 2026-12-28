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
  canPayOneTimeWeb?: boolean;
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

export function useCreateRazorpayOrder() {
  return useMutation({
    mutationFn: async (payload: { amount: number; currency?: string; receipt?: string }) =>
      (await api.post('/billing/razorpay/create-order', payload)).data as {
        order_id: string;
        amount: number;
        currency: string;
        key_id: string;
      },
  });
}

export function useVerifyRazorpayPayment() {
  return useMutation({
    mutationFn: async (payload: {
      razorpay_order_id: string;
      razorpay_payment_id: string;
      razorpay_signature: string;
    }) =>
      (await api.post('/billing/razorpay/verify-payment', payload)).data as {
        verified: boolean;
        paymentId: string;
        orderId: string;
        subscriptionStatus: string;
        currentPeriodEnd: string;
      },
  });
}

export function useVerifyRazorpaySubscription() {
  return useMutation({
    mutationFn: async (payload: {
      razorpay_payment_id: string;
      razorpay_subscription_id: string;
      razorpay_signature: string;
    }) =>
      (await api.post('/billing/razorpay/verify-subscription', payload)).data as {
        verified: boolean;
        paymentId: string;
        subscriptionId: string;
        subscriptionStatus: string;
        currentPeriodEnd: string;
      },
  });
}
