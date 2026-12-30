import {
  ANDROID_PACKAGE_NAME,
  CLOUD_SUBSCRIPTION_PRODUCT_ID,
  PLAY_STORE_SUBSCRIPTIONS_URL,
  extractPlayOfferDisplay,
  fetchPlaySubscriptionDisplay,
  formatIsoBillingPeriod,
  isPlayBillingAvailable,
  pickPreferredOfferToken,
  restoreGooglePlayPurchases,
  subscribeWithGooglePlay,
} from '../playBilling';
import { resolveLegalUrl } from '../../lib/docsUrl';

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

  it('extracts localized non-free recurring price and billing period', () => {
    expect(formatIsoBillingPeriod('P1W')).toBe('week');
    expect(formatIsoBillingPeriod('P1M')).toBe('month');
    expect(formatIsoBillingPeriod('P3M')).toBe('3 months');
    expect(formatIsoBillingPeriod('P6M')).toBe('6 months');
    expect(formatIsoBillingPeriod('P1Y')).toBe('year');
    expect(formatIsoBillingPeriod(undefined)).toBe('month');

    const display = extractPlayOfferDisplay({
      id: 'fynd_cloud_monthly',
      subscriptionOfferDetailsAndroid: [
        {
          basePlanId: 'monthly',
          offerId: 'free-trial-1m',
          offerToken: 'trial-tok',
          pricingPhases: {
            pricingPhaseList: [
              { formattedPrice: 'Free', priceAmountMicros: '0', priceCurrencyCode: 'INR', billingPeriod: 'P1M' },
              { formattedPrice: '₹99.00', priceAmountMicros: '99000000', priceCurrencyCode: 'INR', billingPeriod: 'P1M' },
            ],
          },
        },
        {
          basePlanId: 'monthly',
          offerId: null,
          offerToken: 'base-tok',
          pricingPhases: {
            pricingPhaseList: [
              { formattedPrice: '₹89.00', priceAmountMicros: '89000000', priceCurrencyCode: 'INR', billingPeriod: 'P1M' },
            ],
          },
        },
      ],
    });
    expect(display).toEqual({
      formattedPrice: '₹89.00',
      currencyCode: 'INR',
      periodLabel: 'month',
      offerToken: 'base-tok',
    });

    const fallback = extractPlayOfferDisplay({
      id: 'fynd_cloud_monthly',
      displayPrice: '$1.99',
      currency: 'USD',
    });
    expect(fallback).toEqual({
      formattedPrice: '$1.99',
      currencyCode: 'USD',
      periodLabel: 'month',
      offerToken: null,
    });
  });

  it('safely degrades when native expo-iap module is absent in Jest', async () => {
    expect(isPlayBillingAvailable()).toBe(false);
    const offer = await fetchPlaySubscriptionDisplay();
    expect(offer).toEqual({ ok: false, available: false, display: null });
    const sub = await subscribeWithGooglePlay();
    expect(sub.ok).toBe(false);
    const restore = await restoreGooglePlayPurchases();
    expect(restore.ok).toBe(false);
  });

  it('resolves legal URLs using hosted origin or self-hosted server origin', () => {
    expect(resolveLegalUrl('terms')).toBe('https://fynd.money/terms');
    expect(resolveLegalUrl('privacy')).toBe('https://fynd.money/privacy');
    expect(resolveLegalUrl('terms', 'https://books.example.com/api')).toBe('https://books.example.com/terms');
    expect(resolveLegalUrl('privacy', 'http://localhost:3000/api')).toBe('https://fynd.money/privacy');
  });
});
