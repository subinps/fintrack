import { Platform } from 'react-native';
import api from '../lib/api';

/**
 * Must match the subscription Product ID created in Google Play Console.
 */
export const CLOUD_SUBSCRIPTION_PRODUCT_ID = 'fynd_cloud_monthly';

interface IapModule {
  initConnection: () => Promise<boolean>;
  endConnection: () => Promise<void>;
  getSubscriptions: (args: { skus: string[] }) => Promise<Array<{ productId: string }>>;
  requestSubscription: (args: { sku: string }) => Promise<
    Array<{ purchaseToken?: string; productId?: string }> | { purchaseToken?: string; productId?: string } | void
  >;
  getAvailablePurchases: () => Promise<Array<{ purchaseToken?: string; productId?: string }>>;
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

export async function subscribeWithGooglePlay(): Promise<{
  ok: boolean;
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
    await iap.getSubscriptions({ skus: [CLOUD_SUBSCRIPTION_PRODUCT_ID] });
    const raw = await iap.requestSubscription({ sku: CLOUD_SUBSCRIPTION_PRODUCT_ID });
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
      return { ok: true, message: 'Cloud Mode subscription active.' };
    }
    return { ok: false, message: 'Subscription could not be verified yet.' };
  } catch (err) {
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
