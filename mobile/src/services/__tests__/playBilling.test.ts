import {
  ANDROID_PACKAGE_NAME,
  CLOUD_SUBSCRIPTION_PRODUCT_ID,
  PLAY_STORE_SUBSCRIPTIONS_URL,
  isPlayBillingAvailable,
  pickPreferredOfferToken,
  restoreGooglePlayPurchases,
  subscribeWithGooglePlay,
} from '../playBilling';

describe('playBilling helpers', () => {
  it('uses the expected Play Store product ID, package name, and manage URL', () => {
    expect(CLOUD_SUBSCRIPTION_PRODUCT_ID).toBe('fynd_cloud_monthly');
    expect(ANDROID_PACKAGE_NAME).toBe('money.fynd.app');
    expect(PLAY_STORE_SUBSCRIPTIONS_URL).toContain('sku=fynd_cloud_monthly');
    expect(PLAY_STORE_SUBSCRIPTIONS_URL).toContain('package=money.fynd.app');
  });

  it('prefers trial/intro offerTokenAndroid when available and falls back to base plan', () => {
    expect(pickPreferredOfferToken(undefined)).toBeUndefined();
    expect(pickPreferredOfferToken({ id: 'fynd_cloud_monthly', subscriptionOffers: [] })).toBeUndefined();
    expect(
      pickPreferredOfferToken({
        id: 'fynd_cloud_monthly',
        subscriptionOffers: [
          {
            id: 'monthly',
            basePlanIdAndroid: 'monthly',
            offerTokenAndroid: 'base-tok',
            paymentMode: 'pay-as-you-go',
          },
          {
            id: 'free-trial-1m',
            basePlanIdAndroid: 'monthly',
            offerTokenAndroid: 'trial-tok',
            paymentMode: 'free-trial',
          },
        ],
      }),
    ).toBe('trial-tok');
    expect(
      pickPreferredOfferToken({
        id: 'fynd_cloud_monthly',
        subscriptionOffers: [
          {
            id: 'monthly',
            basePlanIdAndroid: 'monthly',
            offerTokenAndroid: 'base-tok',
            paymentMode: 'pay-as-you-go',
          },
        ],
      }),
    ).toBe('base-tok');
  });

  it('safely degrades when native expo-iap module is absent in Jest', async () => {
    expect(isPlayBillingAvailable()).toBe(false);
    const sub = await subscribeWithGooglePlay();
    expect(sub.ok).toBe(false);
    const restore = await restoreGooglePlayPurchases();
    expect(restore.ok).toBe(false);
  });
});
