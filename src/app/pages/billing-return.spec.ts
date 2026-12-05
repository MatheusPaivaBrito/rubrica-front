import { convertToParamMap } from '@angular/router';
import { Observable, Subject, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { BillingAccount, TenantItem } from '../core/models';
import { BillingPageComponent } from './billing-page.component';

const branch: TenantItem = {
  id: 'branch-id', name: 'Empresa de teste', slug: 'empresa', kind: 'business', role: 'admin', currency: 'BRL',
};
const canonical = '/t/empresa/a/account/plan';
const original: BillingAccount = {
  id: 'billing-id', tenant_id: branch.id, status: 'active', current_product_code: 'rubrica_base',
  provider_customer_id: 'cus_qa', provider_subscription_id: 'sub_qa', free_signatures_limit: 5,
  signatures_used: 1, signatures_remaining: 4, unlimited_signatures: false, complimentary_lifetime: false,
};

function setup(
  query: Record<string, string> = {}, legacy = false, account = original, workspaces: TenantItem[] = [branch],
) {
  const prices = new Subject<unknown>();
  const get = vi.fn((path: string): Observable<unknown> => {
    if (path === '/tenants') return of(workspaces);
    if (path.endsWith('/team')) return of({ export_until: null });
    if (path.endsWith('/account')) return of(account);
    if (path.endsWith('/plan-prices')) return prices;
    throw new Error(`Unexpected route: ${path}`);
  });
  const post = vi.fn((): Observable<unknown> => of({ ...account, current_product_code: 'rubrica_team' }));
  const feedback = { success: vi.fn(), warning: vi.fn(), error: vi.fn() };
  const router = { url: legacy ? '/plan' : canonical, navigate: vi.fn(), navigateByUrl: vi.fn().mockResolvedValue(true) };
  const component = new BillingPageComponent(
    ...([
      { text: (key: string, values?: { currency?: string }) => values?.currency ? `${key}:${values.currency}` : key, locale: () => 'pt-BR' },
      { get, post },
      { restore: vi.fn().mockResolvedValue({ account_public_slug: 'account' }) },
      feedback,
      { snapshot: {
        paramMap: convertToParamMap(legacy ? {} : { tenantSlug: 'empresa', accountSlug: 'account' }),
        queryParamMap: convertToParamMap(query),
      } },
      router,
    ] as unknown as ConstructorParameters<typeof BillingPageComponent>),
  );
  return { component, get, post, feedback, router, prices };
}

describe('billing return and localized plan prices', () => {
  it('lets the canonical page own the legacy Stripe return and avoids a redundant sync', async () => {
    const { component, router, post, get } = setup({ tenant: branch.id, billing: 'updated' }, true);

    await component.ngOnInit();

    expect(router.navigateByUrl).toHaveBeenCalledWith(`${canonical}?billing=updated`, { replaceUrl: true });
    expect(get.mock.calls).toEqual([['/tenants']]);
    expect(post).not.toHaveBeenCalled();
  });

  it.each(['billing', 'checkout'] as const)('drops a %s return for a workspace absent from the account', async (marker) => {
    const { component, router, feedback, post } = setup({
      tenant: 'former-workspace', [marker]: marker === 'billing' ? 'updated' : 'success',
    }, true);

    await component.ngOnInit();

    expect(router.navigateByUrl).toHaveBeenCalledWith(canonical, { replaceUrl: true });
    expect(post).not.toHaveBeenCalled();
    expect(feedback.success).not.toHaveBeenCalled();
  });

  it('keeps checkout confirmation separate from the persisted payment state', async () => {
    const pending = { ...original, status: 'pending', provider_subscription_id: null };
    const { component, feedback, post } = setup({ checkout: 'success' }, false, pending);

    await component.ngOnInit();

    expect(component.account()).toBe(pending);
    expect(component.account()?.status).toBe('pending');
    expect(feedback.success).toHaveBeenCalledOnce();
    expect(post).not.toHaveBeenCalled();
  });

  it('preserves the loaded subscription when a portal sync fails', async () => {
    const { component, post, feedback, router } = setup({ billing: 'updated' });
    const failure = new Error('synthetic Stripe timeout');
    post.mockReturnValueOnce(throwError(() => failure));

    await component.ngOnInit();

    expect(post).toHaveBeenCalledWith(`/billing/tenants/${branch.id}/account/sync`, {});
    expect(feedback.error).toHaveBeenCalledWith(failure);
    expect(feedback.success).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
    expect(component.account()).toBe(original);
    expect(component.loading()).toBe(false);
  });

  it('loads the current subscription before prices and selects the correct interval when they arrive', async () => {
    const { component, prices, post } = setup();

    await component.ngOnInit();

    expect(component.account()).toBe(original);
    expect(component.loading()).toBe(false);
    expect(component.planPrice('rubrica_team')).toBe('priceAtCheckout:BRL');
    component.selectInterval('year');
    prices.next([
      { product_code: 'rubrica_team', currency: 'BRL', unit_amount: 14990, billing_interval: 'month' },
      { product_code: 'rubrica_team', currency: 'BRL', unit_amount: 149900, billing_interval: 'year' },
    ]);
    await Promise.resolve();

    expect(component.planPrice('rubrica_team')).toMatch(/^R\$\s*1\.499,00$/);
    expect(component.planPrice('rubrica_intermediate')).toBe('priceAtCheckout:BRL');
    expect(post).not.toHaveBeenCalled();
  });

  it('discards stale plan prices when the business jurisdiction changes', async () => {
    const personal: TenantItem = { ...branch, kind: 'personal', country_code: 'BR' };
    const { component, get, post, prices } = setup({}, false, original, [personal]);
    const japan = new Subject<unknown>();
    get.mockImplementation(path => {
      if (path === '/tenants') return of([personal]);
      if (path.endsWith('/business-upgrade-review')) return of(null);
      if (path.endsWith('/account')) return of(original);
      if (path.endsWith('?business_country=JP')) return japan;
      if (path.endsWith('/plan-prices')) return prices;
      throw new Error(path);
    });
    await component.ngOnInit();
    component.setBusinessCountry('JP');
    expect(component.businessDocumentLabel()).toBe('Número corporativo');
    expect(component.planPrice('rubrica_team')).toBe('priceAtCheckout:JPY');
    japan.next([{ product_code: 'rubrica_team', currency: 'JPY', unit_amount: 3990, billing_interval: 'month' }]);
    await Promise.resolve();
    prices.next([{ product_code: 'rubrica_team', currency: 'BRL', unit_amount: 12990, billing_interval: 'month' }]);
    await Promise.resolve();

    expect(component.planPrices()).toEqual([{ product_code: 'rubrica_team', currency: 'JPY', unit_amount: 3990, billing_interval: 'month' }]);
    component.businessLegalName = 'Synthetic HQ';
    component.setBusinessNumber('8700110005901');
    await component.submitBusinessReview();
    expect(post).toHaveBeenCalledWith('/tenants/branch-id/business-upgrade-review', {
      legal_name: 'Synthetic HQ', registration_country: 'JP', registration_value: '8700110005901',
    });
  });

  it('shares workspace choices with the sidebar even when billing is restricted to administrators', async () => {
    const memberWorkspace = { ...branch, id: 'member-workspace', slug: 'membro', role: 'member', workspace_selectable: true };
    const { component, get } = setup({}, false, original, [memberWorkspace, branch]);

    await component.ngOnInit();

    expect(component.tenants()).toEqual([branch]);
    expect(component.availableWorkspaces()).toEqual([memberWorkspace, branch]);
    expect(get.mock.calls.filter(([path]) => path === '/tenants')).toHaveLength(1);
  });

  it('keeps the plan page available when the price preview fails', async () => {
    const { component, prices, feedback } = setup();
    await component.ngOnInit();
    prices.error(new Error('synthetic catalog timeout'));
    await Promise.resolve();

    expect(component.account()).toBe(original);
    expect(component.loading()).toBe(false);
    expect(component.planPrice('rubrica_team')).toBe('priceAtCheckout:BRL');
    expect(feedback.error).not.toHaveBeenCalled();
  });
});
