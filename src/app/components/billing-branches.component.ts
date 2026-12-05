import { Component, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';

import { ApiService } from '../core/api.service';
import { FeedbackService } from '../core/feedback.service';
import { companyDocument, companyDocumentLabel, documentInput, formatDocument } from '../core/identity-documents';
import { I18nService } from '../core/i18n.service';
import { BillingAccount, BillingCheckout } from '../core/models';
import { BillingCapacityComponent } from './billing-capacity.component';
import { BillingPaymentsComponent } from './billing-payments.component';

interface Branch {
  id: string;
  legal_name: string;
  cnpj_masked: string;
  registration_type?: string;
  status: 'pending' | 'approved' | 'rejected';
  business_tenant_id?: string | null;
  workspace_active?: boolean;
  workspace_closed?: boolean;
}

const COPY = {
  'pt-BR': { branches: 'Filiais', create: 'Criar filial', legalName: 'Razão social', request: 'Enviar para análise',
    pay: 'Contratar no Stripe', pending: 'Registro em análise', approved: 'Aguardando contratação', rejected: 'Revise o registro e envie de novo',
    invoice: 'Após a aprovação do registro, a contratação fica disponível no Stripe. A primeira fatura da filial é emitida quando você confirma a assinatura.', active: 'Ativa', closed: 'Encerrada', month: '/ mês', noPrice: 'Preço indisponível no momento.', unavailable: 'Filiais indisponíveis no momento.' },
  en: { branches: 'Branches', create: 'Create branch', legalName: 'Legal name', request: 'Submit for review',
    pay: 'Subscribe in Stripe', pending: 'Registration under review', approved: 'Ready to subscribe', rejected: 'Review the registration and resubmit',
    invoice: 'Once the registration is approved, you can subscribe in Stripe. The first branch invoice is issued when you confirm the subscription.', active: 'Active', closed: 'Closed', month: '/ month', noPrice: 'Price temporarily unavailable.', unavailable: 'Branches temporarily unavailable.' },
  es: { branches: 'Sucursales', create: 'Crear sucursal', legalName: 'Razón social', request: 'Enviar para revisión',
    pay: 'Contratar en Stripe', pending: 'Registro en revisión', approved: 'Pendiente de contratación', rejected: 'Revise el registro y vuelva a enviar',
    invoice: 'Una vez aprobado el registro, puedes contratar en Stripe. La primera factura de la sucursal se emite al confirmar la suscripción.', active: 'Activa', closed: 'Cerrada', month: '/ mes', noPrice: 'Precio no disponible.', unavailable: 'Sucursales no disponibles.' },
  'ja-JP': { branches: '支店', create: '支店を作成', legalName: '法人名', request: '審査に送信',
    pay: 'Stripeで契約', pending: '登録番号を審査中', approved: '契約待ち', rejected: '登録番号を確認して再申請してください',
    invoice: '登録番号の承認後、Stripeで契約できます。契約を確定すると支店の初回請求書が発行されます。', active: '有効', closed: '閉鎖済み', month: '/ 月', noPrice: '料金を取得できません。', unavailable: '支店情報を取得できません。' },
} as const;

const BILLING_COPY = {
  'pt-BR': { perBranch: 'por filial', billing: 'Cobrança e adicionais', manage: 'Gerenciar assinatura da filial', price: 'Mensalidade da filial' },
  en: { perBranch: 'per branch', billing: 'Billing and add-ons', manage: 'Manage branch subscription', price: 'Branch monthly fee' },
  es: { perBranch: 'por sucursal', billing: 'Facturación y complementos', manage: 'Gestionar la suscripción de la sucursal', price: 'Cuota mensual de la sucursal' },
  'ja-JP': { perBranch: '支店ごと', billing: '請求と追加分', manage: '支店の契約を管理', price: '支店の月額料金' },
} as const;

@Component({
  selector: 'app-billing-branches',
  standalone: true,
  imports: [FormsModule, BillingCapacityComponent, BillingPaymentsComponent],
  template: `
    <section id="billing-branches">
      @if (canCreate()) {
        <details>
          <summary><span><i class="bi bi-building-add" aria-hidden="true"></i> {{ copy().create }}</span> <i class="bi bi-chevron-down" aria-hidden="true"></i></summary>
          @if (priceLabel(); as amount) {
            <p>{{ billingCopy().price }} <strong>{{ amount }} {{ copy().month }} {{ billingCopy().perBranch }}</strong></p>
          } @else {
            <p class="muted" role="status">{{ copy().noPrice }}</p>
          }
          <p class="muted">{{ copy().invoice }}</p>
          <form #registration="ngForm" class="form branch-form" (ngSubmit)="request()">
            @if (registrationCountry() !== 'BR') {
              <label class="branch-registration-source"><input type="checkbox" name="useParent" [(ngModel)]="useParentRegistration" /> {{ parentRegistrationLabel() }}</label>
            }
            <label>{{ useParentRegistration ? branchNameLabel() : copy().legalName }}<input name="legalName" [(ngModel)]="legalName" maxlength="240" required /></label>
            @if (!useParentRegistration) {
              <label>{{ documentLabel() }}<input name="registrationNumber" [ngModel]="cnpj" (ngModelChange)="setRegistrationNumber($event)"
                [attr.inputmode]="registrationRule().inputMode" [placeholder]="registrationRule().placeholder"
                [maxlength]="registrationRule().maxLength" required autocomplete="off" /></label>
            }
            <button class="button secondary" [disabled]="busy() || !price() || registration.invalid || !legalName.trim() || (!useParentRegistration && !cnpj.trim())">{{ copy().request }}</button>
          </form>
        </details>
      }
      @if (unavailable()) { <p class="muted">{{ copy().unavailable }}</p> }
      @if (branches().length) {
        <h3>{{ copy().branches }}</h3>
        <ul>
          @for (branch of branches(); track branch.id) {
            <li>
              <div class="branch-row">
                <div><strong>{{ branch.legal_name }}</strong><small>{{ documentLabel(branch.registration_type) }} {{ branch.cnpj_masked }} · {{ status(branch) }}</small></div>
                @if (branch.workspace_active && branch.business_tenant_id) {
                  <button type="button" class="button secondary" (click)="toggleBilling(branch)"
                    [attr.aria-expanded]="expanded() === branch.id" [attr.aria-controls]="'branch-billing-' + branch.id">
                    {{ billingCopy().billing }}
                  </button>
                } @else if (branch.status === 'approved' && !branch.workspace_closed) {
                  @if (priceLabel(); as amount) {
                    <div class="branch-price"><strong>{{ amount }} {{ copy().month }}</strong>
                      <button type="button" class="button secondary" [disabled]="busy()" (click)="checkout(branch.id)">{{ copy().pay }}</button></div>
                  } @else { <small>{{ copy().noPrice }}</small> }
                }
              </div>
              @if (expanded() === branch.id && branch.business_tenant_id; as workspaceId) {
                <div class="branch-billing" [id]="'branch-billing-' + branch.id">
                  @if (branchAccount(); as account) {
                    <app-billing-capacity [tenantId]="workspaceId" [stripeSubscription]="hasStripeSubscription(account)"
                      (changed)="refreshPayments()" />
                    <app-billing-payments [tenantId]="workspaceId" [revision]="billingRevision()" />
                    @if (hasStripeSubscription(account)) {
                      <button type="button" class="button secondary branch-portal" [disabled]="busy()" (click)="openPortal(workspaceId)">{{ billingCopy().manage }}</button>
                    }
                  } @else if (branchUnavailable()) {
                    <p class="muted" role="status">{{ copy().unavailable }}</p>
                  } @else {
                    <p role="status">{{ loadingLabel() }}</p>
                  }
                </div>
              }
            </li>
          }
        </ul>
      }
    </section>
  `,
  styles: [`
    section { margin-top: 1rem; border-top: 1px solid #e6ecf3; padding-top: .85rem; }
    details { border: 1px solid #e6ecf3; border-radius: .65rem; padding: .8rem; }
    summary { display: flex; justify-content: space-between; cursor: pointer; list-style: none; font-weight: 700; }
    summary::-webkit-details-marker { display: none; }
    :host(.billing-tool) section { margin: 0; padding: 0; border: 0; }
    :host(.billing-tool) section > details { border: 0; padding: 0; }
    label.branch-registration-source { grid-column: 1 / -1; display: flex; align-items: center; gap: .45rem; }
    summary span i { margin-inline-end: .25rem; }
    details[open] > summary > i { transform: rotate(180deg); }
    .branch-form { margin-top: .8rem; display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr) auto; gap: .6rem; align-items: end; }
    :host(.billing-tool) .branch-form { grid-template-columns: minmax(0, 1fr); }
    :host(.billing-tool) .branch-form button { justify-self: start; }
    h3 { font-size: 1rem; margin: 1rem 0 .4rem; }
    ul { list-style: none; margin: 0; padding: 0; }
    li { padding: .55rem 0; border-bottom: 1px solid #e6ecf3; }
    .branch-row { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: .55rem; }
    .branch-billing { padding: .45rem .75rem .75rem; margin-top: .55rem; background: #f7f9fc; border-radius: .55rem; }
    .branch-portal { margin-top: .7rem; }
    small { display: block; color: #52647a; }
    .branch-price { display: flex; align-items: center; gap: .55rem; flex-wrap: wrap; }
    @media (max-width: 620px) { .branch-form { grid-template-columns: 1fr; } .branch-form button { justify-self: start; } }
  `],
})
export class BillingBranchesComponent {
  readonly tenantId = input.required<string>();
  readonly registrationCountry = input('BR');
  readonly canCreate = input(false);
  readonly price = input<{ unit_amount: number; currency: string }>();
  readonly priceChanged = output<void>();
  private readonly api = inject(ApiService);
  private readonly feedback = inject(FeedbackService);
  private readonly i18n = inject(I18nService);
  readonly busy = signal(false);
  readonly unavailable = signal(false);
  readonly branches = signal<Branch[]>([]);
  readonly expanded = signal<string | null>(null);
  readonly branchAccount = signal<BillingAccount | null>(null);
  readonly branchUnavailable = signal(false);
  readonly billingRevision = signal(0);
  private branchAttempt = 0;
  legalName = '';
  cnpj = '';
  useParentRegistration = false;

  constructor() {
    effect(() => {
      const id = this.tenantId();
      this.legalName = '';
      this.cnpj = '';
      this.useParentRegistration = false;
      this.branches.set([]);
      this.expanded.set(null);
      this.branchAccount.set(null);
      this.unavailable.set(false);
      void this.load(id);
    });
  }

  documentLabel(type = companyDocument(this.registrationCountry()).type) { return companyDocumentLabel(type, this.i18n.locale()); }
  registrationRule() { return documentInput(companyDocument(this.registrationCountry()).type); }
  setRegistrationNumber(value: string) { this.cnpj = formatDocument(companyDocument(this.registrationCountry()).type, value); }
  parentRegistrationLabel() {
    return { 'pt-BR': 'Usar o registro da matriz', en: 'Use the headquarters registration',
      es: 'Usar el registro de la sede', 'ja-JP': '本社の登録番号を使用する' }[this.i18n.locale()];
  }
  branchNameLabel() {
    return { 'pt-BR': 'Nome da filial', en: 'Branch name', es: 'Nombre de la sucursal', 'ja-JP': '支店名' }[this.i18n.locale()];
  }

  copy() { return COPY[this.i18n.locale()]; }
  billingCopy() { return BILLING_COPY[this.i18n.locale()]; }
  loadingLabel(): string { return this.i18n.text('loading'); }
  refreshPayments(): void { this.billingRevision.update(value => value + 1); }

  hasStripeSubscription(account: BillingAccount): boolean {
    return account.provider === 'stripe' && !!account.provider_subscription_id;
  }

  async toggleBilling(branch: Branch): Promise<void> {
    const attempt = ++this.branchAttempt;
    if (this.expanded() === branch.id) {
      this.expanded.set(null);
      return;
    }
    if (!branch.workspace_active || !branch.business_tenant_id) return;
    const headquarters = this.tenantId();
    this.branchAccount.set(null);
    this.branchUnavailable.set(false);
    this.expanded.set(branch.id);
    try {
      const account = await firstValueFrom(this.api.get<BillingAccount>(`/billing/tenants/${branch.business_tenant_id}/account`));
      if (headquarters === this.tenantId() && attempt === this.branchAttempt) this.branchAccount.set(account);
    } catch {
      if (headquarters === this.tenantId() && attempt === this.branchAttempt) this.branchUnavailable.set(true);
    }
  }

  async openPortal(workspaceId: string): Promise<void> {
    if (this.busy()) return;
    const headquarters = this.tenantId();
    const branch = this.expanded();
    this.busy.set(true);
    try {
      const portal = await firstValueFrom(this.api.post<{ portal_url: string }>(`/billing/tenants/${workspaceId}/subscription-management`, {}));
      if (headquarters === this.tenantId() && branch === this.expanded()) window.location.assign(portal.portal_url);
    } catch (error) {
      if (headquarters === this.tenantId() && branch === this.expanded()) await this.feedback.error(error);
    } finally { this.busy.set(false); }
  }

  priceLabel(): string {
    const price = this.price();
    if (!price) return '';
    return new Intl.NumberFormat(this.i18n.locale(), { style: 'currency', currency: price.currency })
      .format(price.unit_amount / (price.currency === 'JPY' ? 1 : 100));
  }

  status(branch: Branch): string {
    return this.copy()[branch.workspace_closed ? 'closed' : branch.workspace_active ? 'active' : branch.status];
  }

  private async load(id: string): Promise<void> {
    try {
      const branches = await firstValueFrom(this.api.get<Branch[]>(`/tenants/${id}/branches`));
      if (id === this.tenantId()) {
        this.branches.set(branches);
        this.unavailable.set(false);
      }
    } catch {
      if (id === this.tenantId()) this.unavailable.set(true);
    }
  }

  async request(): Promise<void> {
    if (this.busy() || !this.canCreate() || !this.price()) return;
    const id = this.tenantId();
    this.busy.set(true);
    try {
      await firstValueFrom(this.api.post<Branch>(`/tenants/${id}/branches`, {
        legal_name: this.legalName.trim(), registration_country: this.registrationCountry(),
        ...(this.useParentRegistration ? { use_parent_registration: true } : { registration_value: this.cnpj.trim() }),
      }));
      if (id !== this.tenantId()) return;
      this.legalName = '';
      this.cnpj = '';
      this.useParentRegistration = false;
      await this.load(id);
    } catch (error) {
      if (id === this.tenantId()) await this.feedback.error(error);
    } finally { this.busy.set(false); }
  }

  async checkout(branchId: string): Promise<void> {
    const price = this.price();
    if (this.busy() || !this.canCreate() || !price) return;
    const id = this.tenantId();
    this.busy.set(true);
    try {
      const checkout = await firstValueFrom(this.api.post<BillingCheckout>(`/billing/tenants/${id}/branches/${branchId}/checkout`, {
        confirmed_price: { currency: price.currency, unit_amount: price.unit_amount },
      }));
      if (id === this.tenantId()) window.location.assign(checkout.checkout_url);
    } catch (error) {
      if (id === this.tenantId()) {
        this.priceChanged.emit();
        await this.feedback.error(error);
      }
    } finally { this.busy.set(false); }
  }
}
