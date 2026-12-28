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
  offerId?: string | null;
  basePlanId?: string | null;
  basePlanIdAndroid?: string | null;
  offerToken?: string | null;
  offerTokenAndroid?: string | null;
  paymentMode?: string | null;
}

export interface PlaySubscriptionProduct {
  id: string;
  productId?: string;
  subscriptionOffers?: PlaySubscriptionOffer[] | null;
  subscriptionOfferDetails?: PlaySubscriptionOffer[] | null;
  subscriptionOfferDetailsAndroid?: PlaySubscriptionOffer[] | null;
}

interface PlayPurchase {
  id?: string;
  purchaseToken?: string | null;
  purchaseTokenAndroid?: string | null;
  productId?: string;
  isAcknowledgedAndroid?: boolean | null;
  platform?: string;
}

interface ExpoIapModule {
  initConnection: () => Promise<boolean>;
  endConnection: () => Promise<boolean>;
  fetchProducts: (args: {
    skus: string[];
    type?: 'inapp' | 'subs';
  }) => Promise<PlaySubscriptionProduct[] | null>;
  requestPurchase: (args: {
    type: 'subs';
    request: {
      android?: {
        skus: string[];
        subscriptionOffers: Array<{ sku: string; offerToken: string }>;
      };
    };
  }) => Promise<PlayPurchase[] | PlayPurchase | void>;
  getAvailablePurchases: () => Promise<PlayPurchase[]>;
  finishTransaction: (args: { purchase: PlayPurchase; isConsumable?: boolean }) => Promise<void>;
}

function loadIap(): ExpoIapModule | null {
  if (Platform.OS !== 'android') return null;
  try {
    // Loaded lazily so Jest, Expo Go, and web do not crash when the native module is absent.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-iap') as Partial<ExpoIapModule>;
    return typeof mod?.initConnection === 'function' && typeof mod?.requestPurchase === 'function'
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
 * Picks the base-plan offer token by default so users who already received the
 * app's built-in 30-day no-card free trial do not get a second 30-day Play
 * Store trial. Set `preferTrialOffer: true` only when no backend trial was given.
 */
export function pickPreferredOfferToken(
  product?: PlaySubscriptionProduct | null,
  options?: { preferTrialOffer?: boolean },
): string | undefined {
  const offers =
    product?.subscriptionOffers ??
    product?.subscriptionOfferDetailsAndroid ??
    product?.subscriptionOfferDetails;
  if (!Array.isArray(offers) || offers.length === 0) return undefined;

  const getToken = (o: PlaySubscriptionOffer) => o.offerTokenAndroid ?? o.offerToken ?? undefined;
  const validOffers = offers.filter((o) => Boolean(getToken(o)));
  if (validOffers.length === 0) return undefined;

  const isBasePlan = (o: PlaySubscriptionOffer) => {
    const basePlan = o.basePlanIdAndroid ?? o.basePlanId ?? '';
    const offerId = o.offerId ?? o.id ?? '';
    const mode = String(o.paymentMode ?? '').toLowerCase();
    return !mode.includes('free') && (!offerId || offerId === basePlan);
  };

  if (options?.preferTrialOffer) {
    const trialOffer = validOffers.find((o) => !isBasePlan(o));
    if (trialOffer) return getToken(trialOffer);
    return getToken(validOffers[0]);
  }

  const baseOffer = validOffers.find(isBasePlan);
  if (baseOffer) return getToken(baseOffer);
  return getToken(validOffers[0]);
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

function extractPlayVerifyError(err: unknown, fallback: string): string {
  const serverMsg = (err as { response?: { data?: { error?: unknown } } } | null)?.response?.data?.error;
  if (typeof serverMsg === 'string' && serverMsg.trim()) {
    return serverMsg.trim();
  }
  return err instanceof Error ? err.message : fallback;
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
        android: {
          skus: [CLOUD_SUBSCRIPTION_PRODUCT_ID],
          subscriptionOffers: offerToken
            ? [{ sku: CLOUD_SUBSCRIPTION_PRODUCT_ID, offerToken }]
            : [],
        },
      },
    });

    const purchase = Array.isArray(raw) ? raw[0] : raw;
    const token = purchase?.purchaseToken ?? purchase?.purchaseTokenAndroid;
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
    const msg = extractPlayVerifyError(err, 'Google Play purchase failed.');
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
      (p) =>
        p.productId === CLOUD_SUBSCRIPTION_PRODUCT_ID &&
        Boolean(p.purchaseToken ?? p.purchaseTokenAndroid),
    );
    const token = match?.purchaseToken ?? match?.purchaseTokenAndroid;
    if (!match || !token) {
      return { ok: false, message: 'No active Google Play subscription found for this account.' };
    }
    const res = await api.post('/billing/google-play/verify', {
      purchaseToken: token,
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
    const msg = extractPlayVerifyError(err, 'Could not restore purchases.');
    return { ok: false, message: msg };
  } finally {
    await iap.endConnection().catch(() => undefined);
  }
}
