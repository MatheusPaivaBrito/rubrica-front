import { Component, OnInit, computed, signal, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import QRCode from 'qrcode';
import Swal from 'sweetalert2';

import { ApiService } from '../core/api.service';
import { AuthService, tenantDashboardUrl } from '../core/auth.service';
import { companyDocument, companyDocumentLabel, countryOptions, documentInput, formatDocument } from '../core/identity-documents';
import { RubricaSelectComponent } from '../components/rubrica-select.component';
import { FeedbackService } from '../core/feedback.service';
import { I18nService } from '../core/i18n.service';
import { BillingAccount, BillingCheckout, BillingPortal, TenantItem, TenantTeam } from '../core/models';
import { BillingCapacityComponent } from '../components/billing-capacity.component';
import { BillingBranchesComponent } from '../components/billing-branches.component';
import { BillingPaymentsComponent } from '../components/billing-payments.component';
import { WorkspaceSidebarComponent } from '../components/workspace-sidebar.component';

interface BillingPlanPrice {
  product_code: string;
  billing_interval: 'month' | 'year';
  currency: string;
  unit_amount: number;
}

interface BusinessUpgradeReview {
  legal_name: string;
  cnpj_masked: string;
  registration_country?: string;
  registration_type?: string;
  status: 'pending' | 'approved' | 'rejected';
}

@Component({
  standalone: true,
  imports: [FormsModule, RubricaSelectComponent, WorkspaceSidebarComponent, BillingCapacityComponent, BillingBranchesComponent, BillingPaymentsComponent],
  template: `
    <main class="shell">
      <div class="workspace-layout">
      <app-workspace-sidebar
        [tenant]="selectedTenant()"
        [availableWorkspaces]="availableWorkspaces()"
        [workspaceBilling]="account()?.tenant_id === tenantId() ? account() : null"
      />
      <section class="container dashboard-container billing-container">
      <header class="billing-heading">
        <h1>{{ i18n.text('billing') }}</h1>
        @if (selectedTenant(); as tenant) { <p class="muted">{{ tenant.name }}</p> }
      </header>
        @if (loading()) { <p class="notice">{{ i18n.text('loading') }}</p> }
        @else if (!tenants().length) { <p class="notice warning">{{ i18n.text('billingAdminOnly') }}</p> }
        @else {
          @if (account()) {
            <article class="card billing-summary">
              <div class="summary-header">
                <div><p class="muted">{{ sectionLabel('current') }}</p><h2>{{ planName() }}</h2><p class="muted">{{ planHelp() }}</p></div>
                <div class="summary-controls">
                  <span class="status" [attr.data-status]="account()!.complimentary_lifetime ? 'complimentary' : account()!.status">{{ account()!.complimentary_lifetime ? i18n.text('complimentary') : statusLabel(account()!.status) }}</span>
                  @if (showPortalAction()) {
                    <button type="button" class="button secondary" [disabled]="submitting()" (click)="manageSubscription()">
                      {{ manageSubscriptionLabel() }} <i class="bi bi-box-arrow-up-right" aria-hidden="true"></i>
                    </button>
                  }
                </div>
              </div>
              <dl class="metrics">
                <div><dt>{{ usageLabel() }}</dt><dd>{{ usageValue() }}</dd></div>
                <div><dt>{{ i18n.text('availableNow') }}</dt><dd>{{ availability() }}</dd></div>
                <div><dt>{{ account()!.cancel_at_period_end ? i18n.text('cancelsOn') : i18n.text('currentPeriod') }}</dt><dd>{{ i18n.formatDate(account()!.cancels_at || account()!.current_period_ends_at) }}</dd></div>
              </dl>
            </article>
            @if (businessCapacityPlan() || hasStripeSubscription() || (closureState()?.organization_root && closureState()?.can_manage)) {
              <div class="billing-panels" [class.billing-panels-split]="businessCapacityPlan() && (hasStripeSubscription() || (closureState()?.organization_root && closureState()?.can_manage))">
                @if (businessCapacityPlan(); as plan) {
                  <app-billing-capacity class="capacity-panel" [standaloneCard]="true" [tenantId]="tenantId()" [stripeSubscription]="hasStripeSubscription()"
                    [canActivateTestSubscription]="!!account()?.can_activate_test_subscription" [activating]="submitting()"
                    (changed)="reloadCapacityAccount()" (activate)="activateTestSubscription(plan)" />
                }
                @if (hasStripeSubscription() || (closureState()?.organization_root && closureState()?.can_manage)) {
                  <div class="billing-tools">
                    @if (hasStripeSubscription()) {
                      <app-billing-payments class="card billing-tool" [tenantId]="tenantId()" [revision]="billingRevision()" />
                    }
                    @if (closureState()?.organization_root && closureState()?.can_manage) {
                      <app-billing-branches class="card billing-tool" [tenantId]="tenantId()" [price]="branchPrice()" [registrationCountry]="selectedTenant()?.registration_country ?? 'BR'"
                        [canCreate]="!!closureState()?.can_request_branch" (priceChanged)="reloadBranchPrice()" />
                    }
                  </div>
                }
              </div>
            }
            @if ((canSubscribe() || showPortalAction()) && closureState()?.organization_root !== false) {
              <details class="card billing-plans" [open]="revealPlans() || !hasActivePlan()">
              <summary><span>{{ hasActivePlan() ? i18n.text('changePlan') : sectionLabel('plans') }}</span><i class="bi bi-chevron-down" aria-hidden="true"></i></summary>
              <div class="plans-body">
              <div class="billing-interval" role="group" [attr.aria-label]="sectionLabel('frequency')"><button type="button" [attr.aria-pressed]="billingInterval() === 'month'" (click)="selectInterval('month')">{{ monthlyLabel() }}</button><button type="button" [attr.aria-pressed]="billingInterval() === 'year'" (click)="selectInterval('year')">{{ annualLabel() }}</button></div>
              <div class="plans" [class.two-options]="availablePlans().length === 2">
                @for (plan of availablePlans(); track plan) {
                  <button type="button" class="plan-option" [attr.aria-pressed]="selectedPlan() === plan" [class.selected]="selectedPlan() === plan" (click)="selectPlan(plan)">
                    <strong>{{ planLabel(plan) }}</strong><span class="plan-price">{{ planPrice(plan) }}</span>
                    <ul>@for (feature of planFeatures(plan); track feature) { <li>{{ feature }}</li> }</ul>
                  </button>
                }
              </div>
            @if (needsBusinessReview()) {
              <section class="business-card">
                <h2>{{ newBusinessWorkspaceLabel() }}</h2>
                <p class="muted">{{ newBusinessWorkspaceHelp() }}</p>
                @if (businessReview() && businessReview()?.status !== 'rejected') {
                  <p>{{ businessReview()?.legal_name }} · {{ businessDocumentLabel() }} {{ businessReview()?.cnpj_masked }} · {{ businessReviewStatus() }}</p>
                } @else {
                  <form class="form business-registration-form" (ngSubmit)="submitBusinessReview()">
                    <label>{{ legalNameLabel() }}<input name="reviewLegalName" [(ngModel)]="businessLegalName" required /></label>
                    <div class="form-field">
                      <span class="field-label">{{ businessCountryLabel() }}</span>
                      <app-rubrica-select [value]="businessCountry()" [options]="businessCountryOptions()" [ariaLabel]="businessCountryLabel()"
                        [fitViewport]="true" [disabled]="submitting()" (valueChange)="setBusinessCountry($event)" />
                    </div>
                    <label>{{ businessDocumentLabel() }}<input name="reviewDocument" [ngModel]="businessCnpj" (ngModelChange)="setBusinessNumber($event)"
                      required [attr.inputmode]="businessDocumentRule().inputMode" [placeholder]="businessDocumentRule().placeholder"
                      [maxlength]="businessDocumentRule().maxLength" autocomplete="off" /></label>
                    <button class="button" [disabled]="submitting() || !businessLegalName.trim() || !businessCnpj.trim()">
                      {{ businessReviewLabel() }}
                    </button>
                  </form>
                }
              </section>
            }
            <div class="actions">
              @if (canSubscribe() || needsBusinessReview()) { <button class="button" [disabled]="submitting() || (needsBusinessReview() && businessReview()?.status !== 'approved')" (click)="checkout()"><i class="bi bi-box-arrow-up-right"></i> {{ needsBusinessReview() ? subscribeBusinessLabel() : i18n.text('subscribe') }}</button> }
              @if (showPortalAction() && !needsBusinessReview()) { <button class="button" [disabled]="submitting() || annualChangeBlocked()" (click)="portal()"><i class="bi bi-arrow-left-right"></i> {{ confirmChangeLabel() }}</button> }
            </div>
            @if (annualChangeBlocked()) { <p class="muted" role="status">{{ annualChangeHelp() }}</p> }
            @if (checkoutUrl()) { <div class="checkout-qr"><img [src]="checkoutQrCode()" [alt]="i18n.text('checkoutQrAlt')" /><div><strong>{{ i18n.text('checkoutFinalize') }}</strong><p>{{ i18n.text('checkoutScan') }}</p><button class="button" (click)="openCheckout()">{{ i18n.text('openStripe') }}</button></div></div> }
              </div>
              </details>
            }
            @if (selectedTenant()?.kind !== 'business' && businessEligible() && !needsBusinessReview()) {
              <section class="card business-card business-registration"><div><p class="eyebrow">{{ businessEyebrow() }}</p><h2>{{ businessPendingTitle() }}</h2><p class="muted">{{ businessFormHelp() }}</p></div><span class="status" data-status="pending">{{ pendingLabel() }}</span>
                <form class="form business-registration-form" (ngSubmit)="completeBusinessRegistration()">
                  <label>{{ legalNameLabel() }}<input name="businessLegalName" [(ngModel)]="businessLegalName" required autocomplete="organization" /></label>
                  <label>CNPJ<input name="businessCnpj" [ngModel]="businessCnpj" (ngModelChange)="setBusinessNumber($event, 'BR')" required inputmode="text" maxlength="18" placeholder="00.000.000/0000-00" autocomplete="off" /></label>
                  <button class="button" [disabled]="submitting() || !businessLegalName.trim() || !businessCnpj.trim()">{{ saveBusinessLabel() }}</button>
                </form>
              </section>
            }
          }
        }
          @if (closureState(); as state) {
            <details class="card closure-card" [open]="!!state.export_until || !!state.closure_requested_at">
              <summary><span>{{ closureLabel() }}</span><i class="bi bi-chevron-down" aria-hidden="true"></i></summary>
              <div class="closure-body">
              @if (state.export_until) {
                <p role="status">{{ exportNotice(state.export_until) }}</p>
              } @else {
                <p class="muted">{{ closureHelp() }}</p>
                @if (state.closure_requested_at) { <p role="status">{{ closurePendingText() }}</p> }
                <div class="actions closure-actions">
                @if (state.closure_requested_at) {
                  <button type="button" class="button" [disabled]="submitting()" (click)="confirmClosure()">
                    {{ confirmClosureLabel() }}
                  </button>
                }
                <button type="button" class="button secondary" [disabled]="submitting()"
                  (click)="changeClosureRequest(!state.closure_requested_at)">
                  {{ closureAction(!state.closure_requested_at) }}
                </button>
                </div>
              }
              </div>
            </details>
          }
      </section></div>
    </main>
  `,
  styles: [`
    .billing-container { max-width: 1050px; display: grid; align-content: start; gap: 1rem; padding-top: 2rem; padding-bottom: 3rem; }
    .billing-heading h1, .billing-heading p, .summary-header h2, .summary-header p { margin: 0; }
    .billing-heading p { margin-top: .3rem; }
    .billing-summary { padding: clamp(1rem, 2.2vw, 1.6rem); min-width: 0; }
    .summary-header { display: flex; align-items: flex-start; justify-content: space-between; gap: .75rem 1rem; flex-wrap: wrap; }
    .summary-header h2 { margin: .2rem 0 .35rem; font-size: clamp(1.45rem, 2.4vw, 2rem); }
    .summary-header > div > p:first-child { font-size: .85rem; font-weight: 700; }
    .status { align-self: flex-start; background: #eef2f7; color: #334155; padding: .4rem .7rem; border-radius: 999px; font-size: .82rem; font-weight: 750; }
    .status[data-status="active"], .status[data-status="complimentary"] { background: #e4f4ed; color: #17604b; }
    .status[data-status="past_due"], .status[data-status="pending"] { background: #fff2de; color: #7a4515; }
    .metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .85rem; margin: 1.2rem 0 0; }
    .metrics > div { min-width: 0; padding: .8rem; border-radius: 10px; background: #f4f7fb; }
    .metrics dt { color: #52647a; font-size: .85rem; }
    .metrics dd { margin: .3rem 0 0; font-weight: 750; }
    .plans { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .85rem; margin-top: 1rem; }
    .plans.two-options { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .plan-option { display: flex; flex-direction: column; align-items: flex-start; gap: .35rem; min-width: 0; padding: 1rem; border: 1px solid #d4deea; border-radius: 12px; color: #1c293b; background: #fff; text-align: left; cursor: pointer; }
    .plan-option.selected { border-color: #a82035; background: #fff8f8; box-shadow: 0 0 0 1px #a82035; }
    .plan-option:focus-visible, .billing-interval button:focus-visible, summary:focus-visible { outline: 2px solid #a82035; outline-offset: 3px; }
    .plan-option .plan-price { font-size: 1.2rem; font-weight: 750; }
    .plan-option ul { margin: .5rem 0 0; padding-left: 1.15rem; color: #475569; }
    .plan-option li + li { margin-top: .3rem; }
    .billing-interval { display: inline-flex; gap: .2rem; padding: .2rem; border-radius: 10px; background: #eef2f7; }
    .billing-interval button { padding: .45rem .75rem; border: 1px solid transparent; border-radius: 8px; background: transparent; font-weight: 700; color: #475569; cursor: pointer; }
    .billing-interval button[aria-pressed="true"] { color: #86172a; border-color: #eddcde; background: #fff; }
    .actions { display: flex; justify-content: flex-end; align-items: center; flex-wrap: wrap; gap: .65rem; }
    .actions:not(:empty) { margin-top: 1rem; }
    .summary-controls { display: flex; align-items: center; justify-content: flex-end; gap: .65rem; flex-wrap: wrap; }
    .summary-controls .status { align-self: center; }
    .summary-controls i { margin-inline-start: .25rem; }
    .billing-panels, .billing-tools { display: grid; align-items: start; gap: 1rem; min-width: 0; }
    .billing-panels-split { grid-template-columns: minmax(0, 1.75fr) minmax(0, 1fr); }
    .billing-tool { display: block; min-width: 0; }
    .billing-tool { padding: .85rem 1rem; }
    @media (max-width: 1040px) { .billing-panels-split { grid-template-columns: minmax(0, 1fr); } }
    .checkout-qr { display: flex; align-items: center; gap: 1rem; margin-top: 1rem; padding: 1rem; border: 1px solid #dde5ee; border-radius: 12px; }
    .checkout-qr img { width: min(150px, 100%); }
    .business-card { padding: 1rem; margin-top: 1rem; border: 1px solid #ebd9dc; border-radius: 12px; background: #fffafa; }
    .business-registration { margin-top: 0; }
    .business-card h2 { margin: 0 0 .5rem; }
    .business-registration-form { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, .7fr) auto; gap: .75rem; align-items: end; }
    .billing-plans, .closure-card { padding: 0; min-width: 0; }
    summary { display: flex; justify-content: space-between; align-items: center; gap: .75rem; padding: 1rem 1.25rem; list-style: none; font-weight: 750; cursor: pointer; }
    summary::-webkit-details-marker { display: none; }
    details[open] > summary i { transform: rotate(180deg); }
    .plans-body, .closure-body { padding: 0 1.25rem 1rem; }
    .closure-card { background: transparent; box-shadow: none; }
    .closure-card summary { color: #52647a; font-size: .9rem; }
    .closure-body p { margin: 0 0 .65rem; }
    .closure-actions { justify-content: flex-start; }
    @media (max-width: 700px) {
      .billing-container { padding-top: 1rem; }
      .plans, .plans.two-options, .business-registration-form { grid-template-columns: minmax(0, 1fr); }
      .metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .metrics > div:last-child { grid-column: 1 / -1; }
      .summary-controls { justify-content: flex-start; }
      .checkout-qr { flex-direction: column; align-items: flex-start; }
    }
  `],
})
export class BillingPageComponent implements OnInit {
  readonly tenants = signal<TenantItem[]>([]);
  readonly availableWorkspaces = signal<TenantItem[]>([]);
  readonly tenantId = signal('');
  readonly closureState = signal<TenantTeam | null>(null);
  readonly account = signal<BillingAccount | null>(null);
  readonly planPrices = signal<BillingPlanPrice[]>([]);
  readonly billingRevision = signal(0);
  readonly loading = signal(true);
  readonly submitting = signal(false);
  readonly selectedPlan = signal<'rubrica_base' | 'rubrica_intermediate' | 'rubrica_team'>('rubrica_base');
  readonly billingInterval = signal<'month' | 'year'>('month');
  readonly checkoutUrl = signal('');
  readonly checkoutQrCode = signal('');
  private checkoutAttempt: symbol | null = null;
  businessLegalName = '';
  businessCnpj = '';
  readonly businessCountry = signal('BR');
  private priceRequest = 0;
  readonly businessReview = signal<BusinessUpgradeReview | null>(null);
  readonly revealPlans = signal(false);
  readonly selectedTenantCurrency = computed(() => this.tenants().find(tenant => tenant.id === this.tenantId())?.currency ?? 'USD');
  readonly availability = computed(() => {
    const account = this.account();
    if (!account) return this.i18n.text('unavailable');
    if (account.unlimited_files) return this.i18n.text('unlimited');
    const limit = this.fileLimit(account);
    if (limit !== null) return this.i18n.text('filesRemainingOf', { remaining: account.files_remaining ?? Math.max(limit - this.filesUsed(account), 0), limit });
    return this.i18n.text('remainingOf', { remaining: account.signatures_remaining ?? 0, limit: account.free_signatures_limit });
  });

  constructor(readonly i18n: I18nService, private readonly api: ApiService, private readonly auth: AuthService, private readonly feedback: FeedbackService, private readonly route: ActivatedRoute, private readonly router: Router) {}

  async ngOnInit(): Promise<void> {
    const context = await this.auth.restore();
    if (!context) { await this.router.navigate(['/login'], { queryParams: { returnUrl: '/plan' } }); return; }
    try {
      const availableTenants = await firstValueFrom(this.api.get<TenantItem[]>('/tenants'));
      this.availableWorkspaces.set(availableTenants);
      const requestedSlug = this.route.snapshot.paramMap.get('tenantSlug');
      const requestedTenant = requestedSlug ? availableTenants.find(item => item.slug === requestedSlug) : undefined;
      if (requestedTenant && requestedTenant.role !== 'admin') {
        await this.router.navigateByUrl(tenantDashboardUrl(requestedTenant, context.account_public_slug), { replaceUrl: true });
        return;
      }
      const tenants = availableTenants.filter(item => item.role === 'admin');
      this.tenants.set(tenants);
      let billingReturn: string | null = null;
      let checkoutReturn: string | null = null;
      if (tenants.length) {
        const tenantSlug = this.route.snapshot.paramMap.get('tenantSlug');
        const accountSlug = this.route.snapshot.paramMap.get('accountSlug');
        const query = this.route.snapshot.queryParamMap;
        const legacyTenantId = query.get('tenant');
        const accountMatches = accountSlug === context.account_public_slug;
        const selectedTenant = accountMatches
          ? (tenantSlug ? tenants.find(item => item.slug === tenantSlug) : tenants.find(item => item.kind !== 'business'))
          : tenants.find(item => item.id === legacyTenantId);
        const tenant = selectedTenant ?? tenants[0];
        if (selectedTenant && (!legacyTenantId || legacyTenantId === selectedTenant.id)) {
          billingReturn = query.get('billing');
          checkoutReturn = query.get('checkout');
        }
        this.tenantId.set(tenant.id);
        const canonical = this.planUrl(tenant, context.account_public_slug);
        const currentPath = this.router.url.split('?')[0];
        if (currentPath !== canonical) {
          const suffix = billingReturn ? `?billing=${encodeURIComponent(billingReturn)}`
            : checkoutReturn ? `?checkout=${encodeURIComponent(checkoutReturn)}` : '';
          const navigated = await this.router.navigateByUrl(`${canonical}${suffix}`, { replaceUrl: true });
          // The canonical route initializes its own billing state when replacing /plan.
          if (navigated && currentPath === '/plan') return;
        }
        await this.loadAccount();
        if (await this.leaveComplimentaryBilling()) return;
      }
      if (billingReturn === 'updated' && this.account()?.provider_subscription_id) {
        await this.refreshSubscription();
      }
      if (checkoutReturn === 'success') await this.feedback.success(this.i18n.text('checkoutSuccess'));
      if (checkoutReturn === 'cancelled') await this.feedback.warning(this.i18n.text('checkoutCancelled'));
    } catch (error) { await this.feedback.error(error); }
    finally { this.loading.set(false); }
  }

  selectedTenantLabel(): string { const tenant = this.tenants().find(item => item.id === this.tenantId()); return tenant ? `${tenant.name} · ${tenant.currency}` : this.i18n.text('chooseTenant'); }
  selectedTenant(): TenantItem | undefined { return this.tenants().find(item => item.id === this.tenantId()); }
  selectPlan(plan: 'rubrica_base' | 'rubrica_intermediate' | 'rubrica_team'): void {
    if (plan === this.selectedPlan()) return;
    this.clearCheckout();
    this.selectedPlan.set(plan);
  }
  selectInterval(interval: 'month' | 'year'): void {
    if (interval === this.billingInterval()) return;
    this.clearCheckout();
    this.billingInterval.set(interval);
  }
  async selectTenant(id: string, menu?: HTMLDetailsElement): Promise<void> {
    if (menu) menu.open = false;
    const tenant = this.tenants().find(item => item.id === id);
    const accountSlug = this.auth.context()?.account_public_slug;
    if (!tenant || !accountSlug) return;
    if (id !== this.tenantId()) this.clearCheckout();
    this.tenantId.set(id);
    await this.router.navigateByUrl(this.planUrl(tenant, accountSlug));
    if (this.tenantId() !== id) return;
    await this.loadAccount();
    await this.leaveComplimentaryBilling();
  }
  statusLabel(status: string): string { const keys: Record<string, Parameters<I18nService['text']>[0]> = { active:'active', pending:'pending', past_due:'pastDue', cancelled:'cancelled', paused:'paused', not_configured:'notConfigured' }; return this.i18n.text(keys[status] ?? 'notConfigured'); }
  planName(): string {
    const account = this.account();
    if (account?.complimentary_lifetime) return this.i18n.text('lifetimePlan');
    const plan = account && this.fileLimit(account) !== null ? this.currentPlan(account) : null;
    if (plan === 'rubrica_team') return this.teamPlanLabel();
    if (plan === 'rubrica_intermediate') return this.i18n.text('intermediatePlan');
    if (plan === 'rubrica_base') return this.i18n.text('basePlan');
    return this.i18n.text('free');
  }
  planHelp(): string {
    const account = this.account();
    if (account?.complimentary_lifetime) return this.i18n.text('lifetimePlanHelp');
    const plan = account && this.fileLimit(account) !== null ? this.currentPlan(account) : null;
    if (plan === 'rubrica_team') return this.teamPlanHelp();
    if (plan === 'rubrica_intermediate') return this.i18n.text('intermediatePlanHelp');
    if (plan === 'rubrica_base') return this.i18n.text('basePlanHelp');
    return this.i18n.text('fiveFree');
  }
  usageLabel(): string { const account = this.account(); return account && this.fileLimit(account) !== null ? this.i18n.text('monthlyUsage') : this.i18n.text('usage'); }
  usageValue(): string { const account = this.account(); if (!account) return this.i18n.text('unavailable'); return this.fileLimit(account) !== null ? this.i18n.text('files', { count: this.filesUsed(account) }) : this.i18n.text('signatures', { count: account.signatures_used }); }
  hasActivePlan(): boolean {
    const account = this.account();
    return Boolean(account?.current_product_code && ['active', 'past_due', 'trialing'].includes(account.status));
  }
  canSubscribe(): boolean { const account = this.account(); return Boolean(account && !account.complimentary_lifetime && (!account.provider_subscription_id || ['cancelled', 'not_configured'].includes(account.status)) && (['rubrica_base', 'rubrica_intermediate', 'rubrica_team'] as const).some(plan => this.planSelectable(plan))); }
  planSelectable(plan: 'rubrica_base' | 'rubrica_intermediate' | 'rubrica_team'): boolean {
    const account = this.account();
    if (!account) return false;
    if (plan === 'rubrica_base' && this.selectedTenant()?.kind === 'business') return false;
    const current = account.current_product_code === 'rubrica_mvp' ? 'rubrica_base' : account.current_product_code;
    return account.status !== 'active' || plan !== current || !!account.can_activate_test_subscription;
  }
  availablePlans(): ('rubrica_base' | 'rubrica_intermediate' | 'rubrica_team')[] {
    return (['rubrica_base', 'rubrica_intermediate', 'rubrica_team'] as const).filter(plan => this.planSelectable(plan));
  }
  planLabel(plan: 'rubrica_base' | 'rubrica_intermediate' | 'rubrica_team'): string {
    if (plan === 'rubrica_base') return this.i18n.text('basePlan');
    if (plan === 'rubrica_intermediate') return this.i18n.text('intermediatePlan');
    return this.teamPlanLabel();
  }
  planFeatures(plan: 'rubrica_base' | 'rubrica_intermediate' | 'rubrica_team'): string[] {
    const features = {
      rubrica_base: {
        'pt-BR':['20 arquivos por mês','1 conta por tenant','Compartilhamento por link e QR Code'],
        en:['20 files per month','1 account per tenant','Sharing by link and QR Code'], es:['20 archivos al mes','1 cuenta por tenant','Compartir mediante enlace y QR'], 'ja-JP':['月20ファイル','テナントごとに1アカウント','リンクとQRコードで共有'],
      },
      rubrica_intermediate: {
        'pt-BR':['80 arquivos por mês','Até 3 contas por tenant','Convites por e-mail','Registro empresarial'],
        en:['80 files per month','Up to 3 accounts per tenant','Email invitations','Business registration'], es:['80 archivos al mes','Hasta 3 cuentas por tenant','Invitaciones por correo','Registro empresarial'], 'ja-JP':['月80ファイル','テナントごとに最大3アカウント','メール招待','法人登録'],
      },
      rubrica_team: {
        'pt-BR':['220 arquivos por mês','10 cadeiras incluídas','Convites e solicitações por e-mail','Registro empresarial'],
        en:['220 files per month','10 seats included','Email invitations and requests','Business registration'], es:['220 archivos al mes','10 asientos incluidos','Invitaciones y solicitudes por correo','Registro empresarial'], 'ja-JP':['月220ファイル','10シート込み','メール招待と依頼','法人登録'],
      },
    } as const;
    return [...features[plan][this.i18n.locale()]];
  }
  showPortalAction(): boolean { const account = this.account(); return Boolean(account && !account.complimentary_lifetime && account.provider_customer_id && account.provider_subscription_id); }
  portalActionLabel(): string { const account = this.account(); if (account?.cancel_at_period_end) return this.i18n.text('reactivateSubscription'); if (account?.current_product_code === 'rubrica_base' && this.fileLimit(account) !== null) return this.i18n.text('upgradePlan'); if (account?.current_product_code === 'rubrica_intermediate' && this.fileLimit(account) !== null) return this.i18n.text('changePlan'); return this.i18n.text('manageSubscription'); }
  annualChangeBlocked(): boolean {
    return this.billingInterval() === 'year' && !!this.capacityComponent?.summary()?.lines.some(line => line.kind !== 'plan' && line.quantity > 0);
  }
  annualChangeHelp(): string {
    return this.local({
      'pt-BR': 'Os adicionais são mensais. Para mudar para o anual, remova os adicionais e aguarde a próxima renovação.',
      en: 'Add-ons are monthly. To switch to annual billing, remove them and wait until renewal.',
      es: 'Los complementos son mensuales. Para pasar al plan anual, quítalos y espera hasta la renovación.',
      'ja-JP': '追加分は月払いです。年払いへ切り替えるには、追加分を削除して次回更新をお待ちください。',
    });
  }
  canQuoteMonthlyChange(): boolean {
    const businessPlan = this.businessCapacityPlan();
    const target = this.selectedPlan();
    return !!businessPlan && (target === 'rubrica_intermediate' || target === 'rubrica_team') && target !== businessPlan
      && this.billingInterval() === 'month' && this.capacityComponent?.summary()?.billing_interval === 'month'
      && !!this.closureState()?.organization_root;
  }
  confirmChangeLabel(): string {
    if (this.canQuoteMonthlyChange()) return this.local({ 'pt-BR': 'Ver cotação da troca', en: 'Get plan change quote', es: 'Ver cotización del cambio', 'ja-JP': 'プラン変更を見積もる' });
    return this.local({ 'pt-BR':'Confirmar troca no Stripe', en:'Confirm change in Stripe', es:'Confirmar cambio en Stripe', 'ja-JP':'Stripeで変更を確認' }); }
  planPrice(plan: 'rubrica_base' | 'rubrica_intermediate' | 'rubrica_team'): string {
    const price = this.planPrices().find(item =>
      item.product_code === plan && item.billing_interval === this.billingInterval(),
    );
    if (!price) {
      const currency = this.selectedTenant()?.kind === 'personal' && plan !== 'rubrica_base'
        ? companyDocument(this.businessCountry()).currency : this.selectedTenantCurrency();
      return this.i18n.text('priceAtCheckout', { currency });
    }

    const divisor = price.currency === 'JPY' ? 1 : 100;
    return new Intl.NumberFormat(this.i18n.locale(), {
      style: 'currency', currency: price.currency,
    }).format(price.unit_amount / divisor);
  }
  branchPrice(): BillingPlanPrice | undefined {
    return this.planPrices().find(price => price.product_code === 'rubrica_branch');
  }
  reloadBranchPrice(): void {
    this.planPrices.update(prices => prices.filter(price => price.product_code !== 'rubrica_branch'));
    void this.loadPlanPrices(this.tenantId());
  }
  async reloadCapacityAccount(): Promise<void> {
    const id = this.tenantId();
    try {
      const account = await firstValueFrom(this.api.get<BillingAccount>(`/billing/tenants/${id}/account`));
      if (id !== this.tenantId()) return;
      this.account.set(account);
      this.billingRevision.update(value => value + 1);
      this.selectedPlan.set(this.availablePlans()[0] ?? 'rubrica_base');
      void this.loadPlanPrices(id);
    } catch (error) {
      if (id === this.tenantId()) await this.feedback.error(error);
    }
  }
  businessEligible(): boolean { const account = this.account(); return Boolean(account?.complimentary_lifetime || (['rubrica_intermediate', 'rubrica_team'].includes(account?.current_product_code ?? '') && ['active', 'past_due'].includes(account?.status ?? ''))); }
  businessEyebrow(): string { return this.local({ 'pt-BR':'CONTA EMPRESARIAL', en:'BUSINESS ACCOUNT', es:'CUENTA EMPRESARIAL', 'ja-JP':'法人アカウント' }); }
  businessPendingTitle(): string { return this.local({ 'pt-BR':'Conclua o cadastro empresarial', en:'Complete the business registration', es:'Completa el registro empresarial', 'ja-JP':'法人登録を完了してください' }); }
  businessPendingHelp(): string { return this.local({ 'pt-BR':'O CNPJ e a razão social são importados do Stripe. A equipe será liberada assim que os dados válidos forem confirmados.', en:'The CNPJ and legal name are imported from Stripe. Team access is enabled after valid details are confirmed.', es:'El CNPJ y la razón social se importan de Stripe. El equipo se habilita después de confirmar datos válidos.', 'ja-JP':'CNPJと法人名はStripeから取得されます。有効な情報の確認後にチーム機能が有効になります。' }); }
  businessFormHelp(): string { return this.local({ 'pt-BR':'Informe a razão social e o CNPJ para liberar o Time desta conta.', en:'Enter the legal name and CNPJ to enable this account team.', es:'Ingresa la razón social y el CNPJ para habilitar el equipo.', 'ja-JP':'法人名とCNPJを入力してチームを有効にします。' }); }
  legalNameLabel(): string { return this.local({ 'pt-BR':'Razão social', en:'Legal name', es:'Razón social', 'ja-JP':'法人名' }); }
  saveBusinessLabel(): string { return this.local({ 'pt-BR':'Salvar cadastro', en:'Save registration', es:'Guardar registro', 'ja-JP':'登録を保存' }); }
  businessSavedLabel(): string { return this.local({ 'pt-BR':'Cadastro empresarial concluído. O Time foi liberado.', en:'Business registration completed. Team access is enabled.', es:'Registro empresarial completado. El equipo está habilitado.', 'ja-JP':'法人登録が完了し、チームが有効になりました。' }); }
  pendingLabel(): string { return this.local({ 'pt-BR':'Pendente', en:'Pending', es:'Pendiente', 'ja-JP':'保留中' }); }
  teamPlanLabel(): string { return this.local({ 'pt-BR':'Equipe', en:'Team', es:'Equipo', 'ja-JP':'チーム' }); }
  teamPlanHelp(): string { return this.local({ 'pt-BR':'10 cadeiras, 220 arquivos por mês e expansão por pacotes adicionais.', en:'10 seats, 220 files per month and expansion through additional packages.', es:'10 asientos, 220 archivos al mes y ampliación mediante paquetes adicionales.', 'ja-JP':'10シート、月220ファイル、追加パッケージで拡張可能。' }); }
  monthlyLabel(): string { return this.local({ 'pt-BR':'Mensal', en:'Monthly', es:'Mensual', 'ja-JP':'月払い' }); }
  annualLabel(): string { return this.local({ 'pt-BR':'Anual', en:'Annual', es:'Anual', 'ja-JP':'年払い' }); }
  private local(values: Record<'pt-BR' | 'en' | 'es' | 'ja-JP', string>): string { return values[this.i18n.locale()]; }

  businessCapacityPlan(): 'rubrica_intermediate' | 'rubrica_team' | null {
    const account = this.account();
    const plan = account?.current_product_code;
    if (this.selectedTenant()?.kind !== 'business' || account?.complimentary_lifetime) return null;
    return plan === 'rubrica_intermediate' || plan === 'rubrica_team' ? plan : null;
  }

  hasStripeSubscription(): boolean {
    const account = this.account();
    return Boolean(account?.provider === 'stripe' && account.provider_subscription_id);
  }

  activateTestSubscription(plan: 'rubrica_intermediate' | 'rubrica_team'): Promise<void> {
    this.selectPlan(plan);
    this.selectInterval('month');
    this.revealPlans.set(true);
    return this.checkout();
  }

  newBusinessWorkspaceLabel(): string {
    return this.local({ 'pt-BR': 'Novo workspace empresarial', en: 'New business workspace',
      es: 'Nuevo espacio de trabajo empresarial', 'ja-JP': '新しい法人ワークスペース' });
  }

  newBusinessWorkspaceHelp(): string {
    return this.local({
      'pt-BR': 'Informe a razão social e o registro da empresa para análise. Após a aprovação e o pagamento, você terá um novo workspace para a empresa, com seus próprios documentos e membros. Seu workspace pessoal e seus arquivos continuam disponíveis.',
      en: 'Submit the legal name and business identifier for review. After approval and payment, the business gets its own workspace, documents, and members. Your personal workspace and files remain available.',
      es: 'Envía la razón social y el número de registro de la empresa para revisión. Tras la aprobación y el pago, la empresa tendrá un espacio propio con sus documentos y miembros. Tu espacio personal y tus archivos seguirán disponibles.',
      'ja-JP': '法人名と登録番号を提出してください。審査と支払いの完了後、書類とメンバーを管理できる法人専用のワークスペースが作成されます。個人用ワークスペースと書類は引き続き利用できます。',
    });
  }

  subscribeBusinessLabel(): string {
    return this.local({ 'pt-BR': 'Contratar workspace empresarial', en: 'Subscribe for a business workspace',
      es: 'Contratar espacio empresarial', 'ja-JP': '法人ワークスペースを契約' });
  }

  needsBusinessReview(): boolean {
    return this.selectedTenant()?.kind === 'personal' && this.selectedPlan() !== 'rubrica_base';
  }

  businessReviewLabel(): string {
    return this.local({ 'pt-BR': 'Solicitar análise do registro', en: 'Request business review', es: 'Solicitar revisión del registro', 'ja-JP': '法人登録の審査を申請' });
  }

  businessReviewStatus(): string {
    return this.businessReview()?.status === 'approved'
      ? this.local({ 'pt-BR': 'Aprovado', en: 'Approved', es: 'Aprobado', 'ja-JP': '承認済み' })
      : this.local({ 'pt-BR': 'Em análise', en: 'Under review', es: 'En revisión', 'ja-JP': '審査中' });
  }

  businessCountryLabel(): string {
    return this.local({ 'pt-BR': 'País de registro da empresa', en: 'Country of business registration',
      es: 'País de registro de la empresa', 'ja-JP': '法人の登録国' });
  }

  businessCountryOptions() { return countryOptions(this.i18n); }
  businessDocumentLabel() { return companyDocumentLabel(companyDocument(this.businessCountry()).type, this.i18n.locale()); }
  businessDocumentRule() { return documentInput(companyDocument(this.businessCountry()).type); }
  setBusinessNumber(value: string, country = this.businessCountry()) {
    this.businessCnpj = formatDocument(companyDocument(country).type, value);
  }
  setBusinessCountry(country: string): void {
    if (!country || country === this.businessCountry()) return;
    this.businessCountry.set(country);
    this.businessCnpj = '';
    this.planPrices.update(prices => prices.filter(price => price.product_code === 'rubrica_base'));
    void this.loadPlanPrices(this.tenantId());
  }

  async submitBusinessReview(): Promise<void> {
    const id = this.tenantId();
    if (!id || this.submitting()) return;
    this.submitting.set(true);
    try {
      const review = await firstValueFrom(this.api.post<BusinessUpgradeReview>(`/tenants/${id}/business-upgrade-review`, {
        legal_name: this.businessLegalName.trim(), registration_country: this.businessCountry(), registration_value: this.businessCnpj.trim(),
      }));
      if (this.tenantId() === id) this.businessReview.set(review);
      this.businessCnpj = '';
      this.businessLegalName = '';
    } catch (error) { await this.feedback.error(error); }
    finally { this.submitting.set(false); }
  }

  async checkout(): Promise<void> {
    if (this.submitting()) return;
    this.clearCheckout();
    const attempt = Symbol();
    this.checkoutAttempt = attempt;
    this.submitting.set(true);
    try {
      const result = await firstValueFrom(this.api.post<BillingCheckout>(
        `/billing/tenants/${this.tenantId()}/checkout`,
        { product_code: this.selectedPlan(), billing_interval: this.billingInterval() },
      ));
      if (this.checkoutAttempt !== attempt) return;
      this.checkoutUrl.set(result.checkout_url);
      const qr = await QRCode.toDataURL(result.checkout_url, { width: 260, margin: 2 });
      if (this.checkoutAttempt === attempt) this.checkoutQrCode.set(qr);
    } catch (error) {
      if (this.checkoutAttempt === attempt) await this.feedback.error(error);
    } finally {
      if (this.checkoutAttempt === attempt) {
        this.checkoutAttempt = null;
        this.submitting.set(false);
      }
    }
  }
  private clearCheckout(): void {
    if (this.checkoutAttempt !== null) {
      this.checkoutAttempt = null;
      this.submitting.set(false);
    }
    this.checkoutUrl.set('');
    this.checkoutQrCode.set('');
  }
  async completeBusinessRegistration(): Promise<void> {
    this.submitting.set(true);
    try {
      const updated = await firstValueFrom(this.api.post<TenantItem>(`/tenants/${this.tenantId()}/business`, { legal_name: this.businessLegalName.trim(), cnpj: this.businessCnpj.trim() }));
      this.tenants.update(items => items.map(item => item.id === updated.id ? updated : item));
      this.businessLegalName = ''; this.businessCnpj = '';
      await this.feedback.success(this.businessSavedLabel());
    } catch (error) { await this.feedback.error(error); }
    finally { this.submitting.set(false); }
  }
  @ViewChild(BillingCapacityComponent) private capacityComponent?: BillingCapacityComponent;
  async portal(): Promise<void> {
    if (this.canQuoteMonthlyChange()) {
      const plan = this.selectedPlan();
      if (plan !== 'rubrica_base') await this.capacityComponent?.previewPlanChange(plan);
      return;
    }
    await this.redirect<BillingPortal>(`/billing/tenants/${this.tenantId()}/portal`, 'portal_url', {
      product_code: this.selectedPlan(), billing_interval: this.billingInterval(),
    });
  }
  openCheckout(): void { if (this.checkoutUrl()) window.location.assign(this.checkoutUrl()); }

  private async refreshSubscription(): Promise<void> {
    const id = this.tenantId();
    const current = this.account();
    try {
      const account = await firstValueFrom(this.api.post<BillingAccount>(`/billing/tenants/${id}/account/sync`, {}));
      if (id !== this.tenantId() || current !== this.account()) return;
      this.account.set(account);
      await this.feedback.success(this.i18n.text('planUpdateConfirmed'));
      if (id === this.tenantId()) await this.router.navigate([], { queryParams: {}, replaceUrl: true });
    } catch (error) {
      if (id === this.tenantId()) await this.feedback.error(error);
    }
  }

  private async loadAccount(): Promise<void> {
    const id = this.tenantId();
    this.businessReview.set(null);
    this.revealPlans.set(false);
    this.closureState.set(null);
    this.account.set(null);
    this.planPrices.set([]);
    this.businessCnpj = '';
    this.businessLegalName = '';
    const tenant = this.selectedTenant();
    this.businessCountry.set(tenant?.registration_country || tenant?.country_code || 'BR');
    if (tenant?.kind === 'business') {
      const state = await firstValueFrom(this.api.get<TenantTeam>(`/tenants/${id}/team`));
      if (id !== this.tenantId()) return;
      this.closureState.set(state);
      if (state.export_until) return;
    }
    const account = await firstValueFrom(this.api.get<BillingAccount>(`/billing/tenants/${id}/account`));
    if (id !== this.tenantId()) return;
    this.account.set(account);
    this.selectedPlan.set(this.availablePlans()[0] ?? 'rubrica_base');
    if (this.availablePlans().length || this.closureState()?.can_request_branch) void this.loadPlanPrices(id);
    if (this.selectedTenant()?.kind !== 'personal') return;
    const review = await firstValueFrom(this.api.get<BusinessUpgradeReview | null>(`/tenants/${id}/business-upgrade-review`));
    if (id === this.tenantId()) {
      this.businessReview.set(review);
      if (review?.registration_country && review.status !== 'rejected') this.setBusinessCountry(review.registration_country);
    }
  }
  private async loadPlanPrices(id: string): Promise<void> {
    const request = ++this.priceRequest;
    const tenant = this.selectedTenant();
    const country = this.businessCountry();
    const query = tenant?.kind === 'personal' && tenant.country_code && country !== tenant.country_code
      ? `?business_country=${encodeURIComponent(country)}` : '';
    try {
      const prices = await firstValueFrom(this.api.get<BillingPlanPrice[]>(`/billing/tenants/${id}/plan-prices${query}`));
      if (id === this.tenantId() && request === this.priceRequest && Array.isArray(prices)) this.planPrices.set(prices);
    } catch {
      // Leave checkout available if the price preview is temporarily unavailable.
    }
  }

  sectionLabel(section: 'current' | 'plans' | 'frequency'): string {
    return this.local({
      current: { 'pt-BR': 'Plano atual', en: 'Current plan', es: 'Plan actual', 'ja-JP': '現在のプラン' },
      plans: { 'pt-BR': 'Planos disponíveis', en: 'Available plans', es: 'Planes disponibles', 'ja-JP': '利用可能なプラン' },
      frequency: { 'pt-BR': 'Frequência de cobrança', en: 'Billing frequency', es: 'Frecuencia de cobro', 'ja-JP': '請求頻度' },
    }[section]);
  }
  manageSubscriptionLabel(): string {
    return this.local({ 'pt-BR': 'Gerenciar ou cancelar assinatura', en: 'Manage or cancel subscription', es: 'Gestionar o cancelar suscripción', 'ja-JP': '契約の管理・解約' });
  }
  async manageSubscription(): Promise<void> {
    await this.redirect<BillingPortal>(`/billing/tenants/${this.tenantId()}/subscription-management`, 'portal_url');
  }
  closureHelp(): string {
    return this.local({
      'pt-BR': 'Para parar a cobrança, cancele a assinatura no Stripe. Encerre o workspace se também quiser bloquear novos envios e iniciar o prazo de 30 dias para baixar os PDFs.',
      en: 'Cancel your Stripe subscription to stop billing. Close the workspace to also block new uploads and start the 30-day PDF download window.',
      es: 'Cancela la suscripción en Stripe para detener los cobros. Cierra el espacio para bloquear las cargas nuevas e iniciar los 30 días de descarga.',
      'ja-JP': '請求を止めるには Stripe で契約を解約します。ワークスペースを閉鎖すると新規アップロードが停止し、30日間PDFをダウンロードできます。',
    });
  }
  exportNotice(deadline: string): string {
    const date = new Intl.DateTimeFormat(this.i18n.locale(), { dateStyle: 'long', timeStyle: 'short' }).format(new Date(deadline));
    return this.local({
      'pt-BR': `Workspace encerrado. Baixe os PDFs pelo painel até ${date}.`,
      en: `Workspace closed. Download PDFs from the dashboard before ${date}.`,
      es: `Espacio cerrado. Descarga los PDF desde el panel antes del ${date}.`,
      'ja-JP': `ワークスペースは閉鎖されました。${date}までにダッシュボードからPDFをダウンロードしてください。`,
    });
  }
  confirmClosureLabel(): string {
    return this.local({ 'pt-BR': 'Confirmar encerramento', en: 'Confirm closure', es: 'Confirmar el cierre', 'ja-JP': '閉鎖を確認する' });
  }
  async confirmClosure(): Promise<void> {
    const tenant = this.selectedTenant();
    if (!tenant || this.submitting()) return;
    const result = await Swal.fire({
      title: this.confirmClosureLabel(),
      text: this.local({
        'pt-BR': 'As solicitações em aberto serão canceladas. Administradores poderão baixar os PDFs por 30 dias.',
        en: 'Open requests will be cancelled. Administrators can download PDFs for 30 days.',
        es: 'Se cancelarán las solicitudes abiertas. Los administradores podrán descargar los PDF durante 30 días.',
        'ja-JP': '進行中の署名依頼はキャンセルされます。管理者は30日間PDFをダウンロードできます。',
      }),
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: this.confirmClosureLabel(),
      cancelButtonText: this.i18n.text('cancel'),
    });
    if (!result.isConfirmed) return;
    this.submitting.set(true);
    try {
      this.closureState.set(await firstValueFrom(this.api.post<TenantTeam>(`/tenants/${tenant.id}/close`, {})));
      this.account.set(null);
    } catch (error) { await this.feedback.error(error); }
    finally { this.submitting.set(false); }
  }
  closureLabel(): string {
    return this.local({ 'pt-BR': 'Encerramento do workspace', en: 'Workspace closure', es: 'Cierre del espacio', 'ja-JP': 'ワークスペースの閉鎖' });
  }
  closurePendingText(): string {
    return this.local({
      'pt-BR': 'A solicitação foi registrada. O workspace continua ativo.',
      en: 'The request was recorded. The workspace remains active.',
      es: 'La solicitud quedó registrada. El espacio sigue activo.',
      'ja-JP': 'リクエストが記録されました。ワークスペースは引き続き利用できます。',
    });
  }
  closureAction(requested: boolean): string {
    return requested
      ? this.local({ 'pt-BR': 'Solicitar encerramento', en: 'Request closure', es: 'Solicitar el cierre', 'ja-JP': '閉鎖を申請する' })
      : this.local({ 'pt-BR': 'Retirar solicitação', en: 'Withdraw request', es: 'Retirar la solicitud', 'ja-JP': '申請を取り下げる' });
  }
  async changeClosureRequest(requested: boolean): Promise<void> {
    const tenant = this.selectedTenant();
    if (!tenant || this.submitting()) return;
    const result = await Swal.fire({
      title: this.closureAction(requested),
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: this.closureAction(requested),
      cancelButtonText: this.i18n.text('cancel'),
    });
    if (!result.isConfirmed) return;
    this.submitting.set(true);
    try {
      const team = await firstValueFrom(this.api.put<TenantTeam>(
        `/tenants/${tenant.id}/closure-request`, { requested },
      ));
      this.closureState.set(team);
    } catch (error) { await this.feedback.error(error); }
    finally { this.submitting.set(false); }
  }
  private planUrl(tenant: TenantItem, accountSlug: string): string { return tenantDashboardUrl(tenant, accountSlug).replace(/dashboard$/, 'plan'); }
  private async leaveComplimentaryBilling(): Promise<boolean> { return false; }
  private currentPlan(account: BillingAccount): string | null | undefined {
    const plan = account.plan_code ?? account.current_product_code;
    return plan === 'rubrica_mvp' ? 'rubrica_base' : plan;
  }
  private fileLimit(account: BillingAccount): number | null {
    if (account.files_limit !== undefined) return account.files_limit;
    if (!['active', 'past_due'].includes(account.status)) return null;
    const plan = this.currentPlan(account);
    if (plan === 'rubrica_base') return 20;
    if (plan === 'rubrica_intermediate') return 80;
    if (plan === 'rubrica_team') return 220;
    return null;
  }
  private filesUsed(account: BillingAccount): number { return account.files_uploaded_in_period ?? 0; }
  private async redirect<T extends BillingCheckout | BillingPortal>(path: string, key: keyof T, payload: object = {}): Promise<void> {
    this.submitting.set(true);
    try { const result = await firstValueFrom(this.api.post<T>(path, payload)); window.location.assign(String(result[key])); }
    catch (error) { await this.feedback.error(error); this.submitting.set(false); }
  }
}
