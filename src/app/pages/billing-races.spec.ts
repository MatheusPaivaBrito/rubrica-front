import { of, Subject } from 'rxjs';
import QRCode from 'qrcode';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BillingPageComponent } from './billing-page.component';
import { BillingAccount, BillingCheckout, TenantItem } from '../core/models';

vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn() } }));
const renderQr = vi.mocked(QRCode.toDataURL as (value: string) => Promise<string>);

const primary: TenantItem = {
  id: 'first', slug: 'first-office', kind: 'business', role: 'admin', currency: 'BRL', name: 'First',
};
const secondary: TenantItem = {
  id: 'second', slug: 'second-office', kind: 'business', role: 'admin', currency: 'JPY', name: 'Second',
};

const checkoutResult = { checkout_url: 'https://checkout.example.test/synthetic' };

function account(overrides: Partial<BillingAccount> = {}): BillingAccount {
  return {
    id: 'billing-fixture', tenant_id: primary.id, status: 'active', free_signatures_limit: 5,
    signatures_used: 2, signatures_remaining: null, unlimited_signatures: false, complimentary_lifetime: false,
    current_product_code: 'rubrica_base', files_limit: 20, files_uploaded_in_period: 4,
    ...overrides,
  };
}

function fixture() {
  const checkout = new Subject<BillingCheckout>();
  const get = vi.fn((path: string) => path.endsWith('/team') ? of({}) : of(account({ tenant_id: secondary.id })));
  const post = vi.fn(() => checkout);
  const error = vi.fn();
  const navigate = vi.fn().mockResolvedValue(true);
  const component = new BillingPageComponent(
    ...([
      { text: (key: string, values?: { count?: number }) => values?.count === undefined ? key : `${key}:${values.count}` },
      { get, post },
      { context: () => ({ account_public_slug: 'qa' }) },
      { error },
      {},
      { navigateByUrl: navigate },
    ] as unknown as ConstructorParameters<typeof BillingPageComponent>),
  );
  component.tenants.set([primary, secondary]);
  component.tenantId.set(primary.id);
  return { component, checkout, post, error, navigate };
}

function finishCheckout(request: Subject<BillingCheckout>) {
  request.next(checkoutResult);
  request.complete();
}

describe('billing state and checkout across plan or workspace changes', () => {
  beforeEach(() => {
    renderQr.mockReset();
    renderQr.mockResolvedValue('data:image/png;base64,synthetic');
  });

  it('QA1000-FE-01 uses free benefits when the backend reports that grace has ended', () => {
    const { component } = fixture();
    component.account.set(account({ status: 'past_due', files_limit: null, signatures_remaining: 3 }));
    expect(component.planName()).toBe('free');
    expect(component.usageLabel()).toBe('usage');
    expect(component.usageValue()).toBe('signatures:2');
  });

  it('QA1000-FE-02 treats an explicit zero file limit as a file limit', () => {
    const { component } = fixture();
    component.account.set(account({ files_limit: 0, files_uploaded_in_period: 0 }));
    expect(component.usageLabel()).toBe('monthlyUsage');
    expect(component.usageValue()).toBe('files:0');
  });

  it('QA1000-FE-03 keeps legacy usage presentation when the response omits the file limit', () => {
    const { component } = fixture();
    component.account.set(account({ files_limit: undefined }));
    expect(component.planName()).toBe('basePlan');
    expect(component.usageValue()).toBe('files:4');
  });

  it('QA1000-FE-04 identifies a legacy product using the normalized plan from the backend', () => {
    const { component } = fixture();
    component.account.set(account({ current_product_code: 'rubrica_mvp', plan_code: 'rubrica_base' }));
    expect(component.planName()).toBe('basePlan');
    expect(component.planHelp()).toBe('basePlanHelp');
  });

  it('QA1000-FE-05 keeps the paid file usage when the backend still grants it during grace', () => {
    const { component } = fixture();
    component.account.set(account({ status: 'past_due', files_limit: 20, files_uploaded_in_period: 19 }));
    expect(component.planName()).toBe('basePlan');
    expect(component.usageValue()).toBe('files:19');
  });

  it('QA1000-FE-06 retires an existing checkout when the plan changes', async () => {
    const { component, checkout } = fixture();
    const active = component.checkout();
    finishCheckout(checkout);
    await active;
    expect(component.checkoutUrl()).toBe(checkoutResult.checkout_url);
    component.selectPlan('rubrica_team');
    expect(component.selectedPlan()).toBe('rubrica_team');
    expect(component.checkoutUrl()).toBe('');
    expect(component.checkoutQrCode()).toBe('');
  });

  it('QA1000-FE-07 clears a prior workspace checkout before the destination loads', async () => {
    const { component, checkout, navigate } = fixture();
    const active = component.checkout();
    finishCheckout(checkout);
    await active;
    const selection = component.selectTenant(secondary.id);
    expect(component.checkoutUrl()).toBe('');
    expect(component.checkoutQrCode()).toBe('');
    await selection;
    expect(navigate).toHaveBeenCalledWith('/t/second-office/a/qa/plan');
    expect(component.account()?.tenant_id).toBe(secondary.id);
  });

  it('QA1000-FE-08 discards a checkout response that arrives after switching workspace', async () => {
    const { component, checkout, post } = fixture();
    const first = component.checkout();
    expect(post).toHaveBeenCalledWith('/billing/tenants/first/checkout', {
      product_code: 'rubrica_base', billing_interval: 'month',
    });
    await component.selectTenant(secondary.id);
    finishCheckout(checkout);
    await first;

    expect(component.checkoutUrl()).toBe('');
    expect(component.checkoutQrCode()).toBe('');
    expect(QRCode.toDataURL).not.toHaveBeenCalled();
    expect(component.submitting()).toBe(false);
  });

  it('QA1000-FE-09 never links an old QR if the workspace changes during QR generation', async () => {
    const { component, checkout } = fixture();
    let finishQr: (value: string) => void = () => undefined;
    renderQr.mockImplementation(() => new Promise(resolve => { finishQr = resolve; }));
    const action = component.checkout();
    finishCheckout(checkout);
    await Promise.resolve();
    expect(QRCode.toDataURL).toHaveBeenCalledTimes(1);
    await component.selectTenant(secondary.id);
    finishQr('data:image/png;base64,older');
    await action;
    expect(component.checkoutUrl()).toBe('');
    expect(component.checkoutQrCode()).toBe('');
  });

  it('QA1000-FE-10 retires a monthly checkout before requesting the annual version', async () => {
    const { component, checkout, post } = fixture();
    const first = component.checkout();
    finishCheckout(checkout);
    await first;

    component.selectInterval('year');
    expect(component.checkoutUrl()).toBe('');
    const renewal = new Subject<BillingCheckout>();
    post.mockReturnValueOnce(renewal);
    const second = component.checkout();
    expect(post).toHaveBeenLastCalledWith('/billing/tenants/first/checkout', {
      product_code: 'rubrica_base', billing_interval: 'year',
    });
    renewal.next({ checkout_url: 'https://checkout.example.test/annual' });
    await second;
    expect(component.checkoutUrl()).toBe('https://checkout.example.test/annual');
  });

  it('QA1000-FE-11 ignores an old checkout error in the new workspace', async () => {
    const { component, checkout, error } = fixture();
    const first = component.checkout();
    await component.selectTenant(secondary.id);
    checkout.error(new Error('synthetic failure for the previous workspace'));
    await first;
    expect(error).not.toHaveBeenCalled();
    expect(component.submitting()).toBe(false);
  });

  it('QA1000-FE-12 prevents two simultaneous checkout submissions for the same plan', async () => {
    const { component, checkout, post } = fixture();
    const first = component.checkout();
    const second = component.checkout();
    finishCheckout(checkout);
    await Promise.all([first, second]);
    expect(post).toHaveBeenCalledTimes(1);
    expect(QRCode.toDataURL).toHaveBeenCalledTimes(1);
    expect(component.submitting()).toBe(false);
  });
});
