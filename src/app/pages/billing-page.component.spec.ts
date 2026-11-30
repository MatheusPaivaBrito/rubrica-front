import { BillingPageComponent } from './billing-page.component';

describe('subscription actions', () => {
  const stripeAccount = { status: 'active', provider_customer_id: 'cus_test', provider_subscription_id: 'sub_test' };

  it.each([
    ['active Stripe subscription', stripeAccount, true, false],
    ['cancellation scheduled', { ...stripeAccount, cancel_at_period_end: true }, true, false],
    ['paid seed fixture', { status: 'active' }, false, true],
    ['missing Stripe customer', { status: 'active', provider_subscription_id: 'sub_test' }, false, false],
    ['cancelled subscription', { ...stripeAccount, status: 'cancelled' }, true, true],
    ['lifetime account', { ...stripeAccount, complimentary_lifetime: true }, false, false],
  ] as const)('%s has distinct management and checkout actions', (_label, account, portal, checkout) => {
    const state = {
      account: () => account,
      planSelectable: () => true,
    } as unknown as BillingPageComponent;

    expect(BillingPageComponent.prototype.showPortalAction.call(state)).toBe(portal);
    expect(BillingPageComponent.prototype.canSubscribe.call(state)).toBe(checkout);
  });
});

describe('plan price preview', () => {
  it.each([
    ['month', 490, 'USD', '$4.90'],
    ['year', 4900, 'USD', '$49.00'],
    ['month', 3990, 'JPY', '¥3,990'],
    ['year', 39900, 'JPY', '¥39,900'],
  ] as const)('formats %s price in %s minor units for %s', (interval, amount, currency, expected) => {
    const state = {
      planPrices: () => [
        { product_code: 'rubrica_base', billing_interval: interval, currency, unit_amount: amount },
      ],
      billingInterval: () => interval,
      i18n: { locale: () => 'en' },
    } as unknown as BillingPageComponent;
    expect(BillingPageComponent.prototype.planPrice.call(state, 'rubrica_base')).toBe(expected);
  });
});
