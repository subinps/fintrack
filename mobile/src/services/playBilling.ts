import { Linking, Platform } from 'react-native';
import api from '../lib/api';

/**
 * Must match the subscription Product ID created in Google Play Console.
 */
export const CLOUD_SUBSCRIPTION_PRODUCT_ID = 'fynd_cloud_monthly';
export const ANDROID_PACKAGE_NAME = 'money.fynd.app';
export const PLAY_STORE_SUBSCRIPTIONS_URL =
  `https://play.google.com/store/account/subscriptions?sku=${CLOUD_SUBSCRIPTION_PRODUCT_ID}&package=${ANDROID_PACKAGE_NAME}`;

export interface PlaySubscriptionOffer {
  id?: string | null;
  basePlanIdAndroid?: string | null;
  offerTokenAndroid?: string | null;
  paymentMode?: string | null;
}

export interface PlaySubscriptionProduct {
  id: string;
  productId?: string;
  subscriptionOffers?: PlaySubscriptionOffer[] | null;
}

interface PlayPurchase {
  id?: string;
  purchaseToken?: string | null;
  productId?: string;
  isAcknowledgedAndroid?: boolean | null;
  platform?: string;
}

interface ExpoIapModule {
  initConnection: () => Promise<boolean>;
  endConnection: () => Promise<void>;
  fetchProducts: (args: {
    skus: string[];
    type?: 'in-app' | 'subs' | 'all';
  }) => Promise<PlaySubscriptionProduct[] | null>;
  requestPurchase: (args: {
    type: 'subs';
    request: {
      google?: {
        skus: string[];
        subscriptionOffers?: Array<{ sku: string; offerToken: string }>;
      };
    };
  }) => Promise<PlayPurchase[] | PlayPurchase | null>;
  getAvailablePurchases: (args?: {
    alsoPublishToEventListenerIOS?: boolean;
    onlyIncludeActiveItemsIOS?: boolean;
  }) => Promise<PlayPurchase[]>;
  finishTransaction: (args: { purchase: PlayPurchase; isConsumable?: boolean }) => Promise<void>;
}

function loadIap(): ExpoIapModule | null {
  if (Platform.OS !== 'android') return null;
  try {
    // Loaded lazily so Jest, Expo Go, and web do not crash when the native module is absent.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-iap') as Partial<ExpoIapModule>;
    return typeof mod?.initConnection === 'function' && typeof mod?.fetchProducts === 'function'
      ? (mod as ExpoIapModule)
      : null;
  } catch {
    return null;
  }
}

export function isPlayBillingAvailable(): boolean {
  return loadIap() !== null;
}

/**
 * Prefers a free-trial or introductory offer token when available; falls back
 * to the base plan offer token. Works with OpenIAP / expo-iap SubscriptionOffer.
 */
export function pickPreferredOfferToken(product?: PlaySubscriptionProduct | null): string | undefined {
  const offers = product?.subscriptionOffers;
  if (!Array.isArray(offers) || offers.length === 0) return undefined;

  const validOffers = offers.filter((o) => Boolean(o.offerTokenAndroid));
  if (validOffers.length === 0) return undefined;

  const freeTrialOffer = validOffers.find(
    (o) =>
      String(o.paymentMode ?? '').toLowerCase().includes('free') ||
      (Boolean(o.id) && o.id !== o.basePlanIdAndroid),
  );
  if (freeTrialOffer?.offerTokenAndroid) return freeTrialOffer.offerTokenAndroid;

  return validOffers[0]?.offerTokenAndroid ?? undefined;
}

function isUserCancelledError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = String((err as { code?: unknown }).code ?? '').toLowerCase();
  const message = String((err as { message?: unknown }).message ?? '').toLowerCase();
  return (
    code === 'user-cancelled' ||
    code === 'e_user_cancelled' ||
    code.includes('cancel') ||
    message.includes('user cancel')
  );
}

export async function openGooglePlaySubscriptions(): Promise<boolean> {
  try {
    const canOpen = await Linking.canOpenURL(PLAY_STORE_SUBSCRIPTIONS_URL);
    if (!canOpen) return false;
    await Linking.openURL(PLAY_STORE_SUBSCRIPTIONS_URL);
    return true;
  } catch {
    return false;
  }
}

export async function subscribeWithGooglePlay(): Promise<{
  ok: boolean;
  cancelled?: boolean;
  message: string;
}> {
  const iap = loadIap();
  if (!iap) {
    return {
      ok: false,
      message: 'Google Play Billing is only available in the Play Store Android build.',
    };
  }
  try {
    await iap.initConnection();
    const products = await iap.fetchProducts({ skus: [CLOUD_SUBSCRIPTION_PRODUCT_ID], type: 'subs' });
    const target =
      (products ?? []).find((p) => (p.id ?? p.productId) === CLOUD_SUBSCRIPTION_PRODUCT_ID) ??
      products?.[0];
    const offerToken = pickPreferredOfferToken(target);

    const raw = await iap.requestPurchase({
      type: 'subs',
      request: {
        google: {
          skus: [CLOUD_SUBSCRIPTION_PRODUCT_ID],
          ...(offerToken
            ? {
                subscriptionOffers: [{ sku: CLOUD_SUBSCRIPTION_PRODUCT_ID, offerToken }],
              }
            : {}),
        },
      },
    });

    const purchase = Array.isArray(raw) ? raw[0] : raw;
    const token = purchase?.purchaseToken;
    if (!token) {
      return { ok: false, message: 'No purchase token returned by Google Play.' };
    }

    const res = await api.post('/billing/google-play/verify', {
      purchaseToken: token,
      productId: purchase?.productId ?? CLOUD_SUBSCRIPTION_PRODUCT_ID,
    });

    if (res.data?.verified) {
      // Acknowledge the purchase so Google Play does not auto-refund after 3 days.
      if (purchase && !purchase.isAcknowledgedAndroid) {
        await iap.finishTransaction({ purchase, isConsumable: false }).catch(() => undefined);
      }
      return { ok: true, message: 'fynd Plus subscription active.' };
    }
    return { ok: false, message: 'Subscription could not be verified yet. Try Restore purchases shortly.' };
  } catch (err) {
    if (isUserCancelledError(err)) {
      return { ok: false, cancelled: true, message: 'Purchase cancelled.' };
    }
    const msg = err instanceof Error ? err.message : 'Google Play purchase failed.';
    return { ok: false, message: msg };
  } finally {
    await iap.endConnection().catch(() => undefined);
  }
}

export async function restoreGooglePlayPurchases(): Promise<{
  ok: boolean;
  message: string;
}> {
  const iap = loadIap();
  if (!iap) {
    return {
      ok: false,
      message: 'Restore purchases is only available in the Play Store Android build.',
    };
  }
  try {
    await iap.initConnection();
    const purchases = await iap.getAvailablePurchases();
    const match = purchases.find(
      (p) => p.productId === CLOUD_SUBSCRIPTION_PRODUCT_ID && Boolean(p.purchaseToken),
    );
    if (!match?.purchaseToken) {
      return { ok: false, message: 'No active Google Play subscription found for this account.' };
    }
    const res = await api.post('/billing/google-play/verify', {
      purchaseToken: match.purchaseToken,
      productId: match.productId ?? CLOUD_SUBSCRIPTION_PRODUCT_ID,
    });
    if (res.data?.verified) {
      if (!match.isAcknowledgedAndroid) {
        await iap.finishTransaction({ purchase: match, isConsumable: false }).catch(() => undefined);
      }
      return { ok: true, message: 'Subscription restored.' };
    }
    return { ok: false, message: 'Subscription found, but it is no longer active.' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Could not restore purchases.';
    return { ok: false, message: msg };
  } finally {
    await iap.endConnection().catch(() => undefined);
  }
}
