import {
  ANDROID_PACKAGE_NAME,
  CLOUD_SUBSCRIPTION_PRODUCT_ID,
  PLAY_STORE_SUBSCRIPTIONS_URL,
  pickPreferredOfferToken,
} from '../playBilling';

describe('playBilling helpers', () => {
  it('uses the expected Play Store product ID, package name, and manage URL', () => {
    expect(CLOUD_SUBSCRIPTION_PRODUCT_ID).toBe('fynd_cloud_monthly');
    expect(ANDROID_PACKAGE_NAME).toBe('money.fynd.app');
    expect(PLAY_STORE_SUBSCRIPTIONS_URL).toContain('sku=fynd_cloud_monthly');
    expect(PLAY_STORE_SUBSCRIPTIONS_URL).toContain('package=money.fynd.app');
  });

  it('prefers trial/intro offerToken when available and falls back to base plan', () => {
    expect(pickPreferredOfferToken(undefined)).toBeUndefined();
    expect(pickPreferredOfferToken({ productId: 'fynd_cloud_monthly', subscriptionOfferDetails: [] })).toBeUndefined();
    expect(
      pickPreferredOfferToken({
        productId: 'fynd_cloud_monthly',
        subscriptionOfferDetails: [
          { basePlanId: 'monthly', offerId: null, offerToken: 'base-tok' },
          { basePlanId: 'monthly', offerId: 'free-trial-1m', offerToken: 'trial-tok' },
        ],
      }),
    ).toBe('trial-tok');
    expect(
      pickPreferredOfferToken({
        productId: 'fynd_cloud_monthly',
        subscriptionOfferDetails: [
          { basePlanId: 'monthly', offerId: null, offerToken: 'base-tok' },
        ],
      }),
    ).toBe('base-tok');
  });
});
