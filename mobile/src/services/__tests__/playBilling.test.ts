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

  it('defaults to the base plan offerToken to avoid stacking a second 30-day free trial', () => {
    const product = {
      id: 'fynd_cloud_monthly',
      subscriptionOfferDetailsAndroid: [
        {
          basePlanId: 'monthly',
          offerId: 'free-trial-1m',
          offerToken: 'trial-tok',
        },
        {
          basePlanId: 'monthly',
          offerId: null,
          offerToken: 'base-tok',
        },
      ],
    };
    expect(pickPreferredOfferToken(undefined)).toBeUndefined();
    expect(pickPreferredOfferToken({ id: 'fynd_cloud_monthly', subscriptionOfferDetailsAndroid: [] })).toBeUndefined();
    expect(pickPreferredOfferToken(product)).toBe('base-tok');
    expect(pickPreferredOfferToken(product, { preferTrialOffer: true })).toBe('trial-tok');
  });

  it('safely degrades when native expo-iap module is absent in Jest', async () => {
    expect(isPlayBillingAvailable()).toBe(false);
    const sub = await subscribeWithGooglePlay();
    expect(sub.ok).toBe(false);
    const restore = await restoreGooglePlayPurchases();
    expect(restore.ok).toBe(false);
  });
});
