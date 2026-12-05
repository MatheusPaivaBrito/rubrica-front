import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { ApiService } from '../core/api.service';
import { FeedbackService } from '../core/feedback.service';
import { I18nService } from '../core/i18n.service';
import { BillingBranchesComponent } from './billing-branches.component';

describe('Branch billing', () => {
  const branch = {
    id: 'review-a', business_tenant_id: 'branch-a', legal_name: 'Filial A',
    cnpj_masked: '••.•••.•••/••••-81', status: 'approved' as const, workspace_active: true,
  };
  const get = vi.fn();
  const post = vi.fn();

  beforeEach(() => {
    get.mockReset().mockImplementation((path: string) => {
      if (path.endsWith('/branches')) return of([branch]);
      if (path.endsWith('/account')) return of({ provider: 'stripe', provider_subscription_id: 'sub_branch' });
      if (path.endsWith('/capacity')) return of({
        currency: 'BRL', billing_interval: 'month', lines: [], recurring_subtotal_minor: 9990,
        can_purchase: true, can_reduce: false, pending_payment: false,
      });
      if (path.endsWith('/payments')) return of([]);
      throw new Error(path);
    });
    post.mockReset();
    TestBed.configureTestingModule({
      imports: [BillingBranchesComponent],
      providers: [
        { provide: ApiService, useValue: { get, post } },
        { provide: FeedbackService, useValue: { error: vi.fn() } },
        { provide: I18nService, useValue: { locale: () => 'pt-BR', text: () => 'Carregando' } },
      ],
    });
  });

  it('shows the monthly price before review and preserves the first charge until checkout', async () => {
    const fixture = TestBed.createComponent(BillingBranchesComponent);
    fixture.componentRef.setInput('tenantId', 'headquarters');
    fixture.componentRef.setInput('canCreate', true);
    fixture.componentRef.setInput('price', { currency: 'BRL', unit_amount: 9990 });
    fixture.detectChanges();
    await fixture.whenStable();
    const form: HTMLFormElement = fixture.nativeElement.querySelector('form');
    expect(form.parentElement?.textContent).toContain('99,90 / mês por filial');
    expect(form.parentElement?.textContent).toContain('quando você confirma a assinatura');

    fixture.componentRef.setInput('price', undefined);
    fixture.detectChanges();
    await fixture.componentInstance.request();
    expect(post).not.toHaveBeenCalled();

    fixture.componentRef.setInput('price', { currency: 'JPY', unit_amount: 2990 });
    post.mockReturnValue(throwError(() => new Error('Price changed')));
    await fixture.componentInstance.checkout('approved-review');
    expect(post).toHaveBeenCalledWith('/billing/tenants/headquarters/branches/approved-review/checkout', {
      confirmed_price: { currency: 'JPY', unit_amount: 2990 },
    });
  });

  it('sends a foreign branch using its headquarters registration without a second identifier', async () => {
    const fixture = TestBed.createComponent(BillingBranchesComponent);
    fixture.componentRef.setInput('tenantId', 'headquarters');
    fixture.componentRef.setInput('registrationCountry', 'JP');
    fixture.componentRef.setInput('canCreate', true);
    fixture.componentRef.setInput('price', { currency: 'JPY', unit_amount: 2990 });
    post.mockReturnValue(of(branch));
    fixture.detectChanges();
    await fixture.whenStable();
    const component = fixture.componentInstance;
    component.legalName = 'Osaka';
    component.cnpj = '8700110005901';
    component.useParentRegistration = true;
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('input[name="registrationNumber"]')).toBeNull();
    await component.request();
    expect(post).toHaveBeenCalledWith('/tenants/headquarters/branches', {
      legal_name: 'Osaka', registration_country: 'JP', use_parent_registration: true,
    });
  });

  it('loads the selected branch capacity and invoice history using its workspace ID', async () => {
    const fixture = TestBed.createComponent(BillingBranchesComponent);
    fixture.componentRef.setInput('tenantId', 'headquarters');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(get.mock.calls.flat()).toEqual(['/tenants/headquarters/branches']);

    await fixture.componentInstance.toggleBilling(branch);
    fixture.detectChanges();
    await fixture.whenStable();
    const history: HTMLDetailsElement = fixture.nativeElement.querySelector('app-billing-payments details');
    history.open = true;
    history.dispatchEvent(new Event('toggle'));
    fixture.detectChanges();
    await fixture.whenStable();

    expect(get.mock.calls.flat()).toEqual([
      '/tenants/headquarters/branches', '/billing/tenants/branch-a/account',
      '/billing/tenants/branch-a/capacity', '/billing/tenants/branch-a/payments',
    ]);
  });
});
