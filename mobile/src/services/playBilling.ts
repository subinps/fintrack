import { Linking, Platform } from 'react-native';
import api from '../lib/api';

/**
 * Must match the subscription Product ID created in Google Play Console.
 */
export const CLOUD_SUBSCRIPTION_PRODUCT_ID = 'fynd_cloud_monthly';
export const ANDROID_PACKAGE_NAME = 'money.fynd.app';
export const PLAY_STORE_SUBSCRIPTIONS_URL =
  `https://play.google.com/store/account/subscriptions?sku=${CLOUD_SUBSCRIPTION_PRODUCT_ID}&package=${ANDROID_PACKAGE_NAME}`;

interface PlayOfferDetail {
  offerToken?: string;
  basePlanId?: string;
  offerId?: string | null;
}

interface PlaySubscriptionProduct {
  productId: string;
  subscriptionOfferDetails?: PlayOfferDetail[];
}

interface PlayPurchase {
  purchaseToken?: string;
  productId?: string;
  transactionId?: string;
  isAcknowledgedAndroid?: boolean;
}

interface IapModule {
  initConnection: () => Promise<boolean>;
  endConnection: () => Promise<void>;
  getSubscriptions: (args: { skus: string[] }) => Promise<PlaySubscriptionProduct[]>;
  requestSubscription: (args: {
    sku: string;
    subscriptionOffers?: Array<{ sku: string; offerToken: string }>;
  }) => Promise<PlayPurchase[] | PlayPurchase | void>;
  getAvailablePurchases: () => Promise<PlayPurchase[]>;
  finishTransaction?: (args: { purchase: PlayPurchase; isConsumable: boolean }) => Promise<void>;
}

function loadIap(): IapModule | null {
  if (Platform.OS !== 'android') return null;
  try {
    // Loaded lazily so Jest, Expo Go, and web do not crash when the native module is absent.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native-iap') as IapModule;
    return typeof mod?.initConnection === 'function' ? mod : null;
  } catch {
    return null;
  }
}

export function isPlayBillingAvailable(): boolean {
  return loadIap() !== null;
}

export function pickPreferredOfferToken(product?: PlaySubscriptionProduct | null): string | undefined {
  const offers = product?.subscriptionOfferDetails;
  if (!Array.isArray(offers) || offers.length === 0) return undefined;
  // Prefer an introductory/trial offer (non-null offerId) when available, else base plan.
  const trialOffer = offers.find((o) => Boolean(o.offerId) && Boolean(o.offerToken));
  if (trialOffer?.offerToken) return trialOffer.offerToken;
  const baseOffer = offers.find((o) => Boolean(o.offerToken));
  return baseOffer?.offerToken;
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
    const products = await iap.getSubscriptions({ skus: [CLOUD_SUBSCRIPTION_PRODUCT_ID] });
    const target = products.find((p) => p.productId === CLOUD_SUBSCRIPTION_PRODUCT_ID) ?? products[0];
    const offerToken = pickPreferredOfferToken(target);

    const raw = await iap.requestSubscription(
      offerToken
        ? {
            sku: CLOUD_SUBSCRIPTION_PRODUCT_ID,
            subscriptionOffers: [{ sku: CLOUD_SUBSCRIPTION_PRODUCT_ID, offerToken }],
          }
        : { sku: CLOUD_SUBSCRIPTION_PRODUCT_ID },
    );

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
      if (purchase && iap.finishTransaction && !purchase.isAcknowledgedAndroid) {
        await iap.finishTransaction({ purchase, isConsumable: false }).catch(() => undefined);
      }
      return { ok: true, message: 'fynd Plus subscription active.' };
    }
    return { ok: false, message: 'Subscription could not be verified yet. Try Restore purchases shortly.' };
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === 'E_USER_CANCELLED') {
      return { ok: false, cancelled: true, message: 'Purchase cancelled.' };
    }
    const msg = err instanceof Error ? err.message : 'Google Play purchase cancelled or failed.';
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
    const match = purchases.find((p) => p.productId === CLOUD_SUBSCRIPTION_PRODUCT_ID && p.purchaseToken);
    if (!match?.purchaseToken) {
      return { ok: false, message: 'No active Google Play subscription found for this account.' };
    }
    const res = await api.post('/billing/google-play/verify', {
      purchaseToken: match.purchaseToken,
      productId: match.productId,
    });
    if (res.data?.verified) {
      if (iap.finishTransaction && !match.isAcknowledgedAndroid) {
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
