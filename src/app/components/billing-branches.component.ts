import { Component, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';

import { ApiService } from '../core/api.service';
import { FeedbackService } from '../core/feedback.service';
import { I18nService } from '../core/i18n.service';
import { BillingCheckout } from '../core/models';

interface Branch {
  id: string;
  legal_name: string;
  cnpj_masked: string;
  status: 'pending' | 'approved' | 'rejected';
  workspace_active?: boolean;
  workspace_closed?: boolean;
}

const COPY = {
  'pt-BR': { branches: 'Filiais', create: 'Criar filial', legalName: 'Razão social', request: 'Enviar para análise',
    pay: 'Contratar no Stripe', pending: 'CNPJ em análise', approved: 'Aguardando contratação', rejected: 'Revise o CNPJ e envie de novo',
    invoice: 'Cada filial tem cobrança mensal própria.', active: 'Ativa', closed: 'Encerrada', month: '/ mês', noPrice: 'Preço indisponível no momento.', unavailable: 'Filiais indisponíveis no momento.' },
  en: { branches: 'Branches', create: 'Create branch', legalName: 'Legal name', request: 'Submit for review',
    pay: 'Subscribe in Stripe', pending: 'CNPJ under review', approved: 'Ready to subscribe', rejected: 'Review the CNPJ and resubmit',
    invoice: 'Each branch has its own monthly billing.', active: 'Active', closed: 'Closed', month: '/ month', noPrice: 'Price temporarily unavailable.', unavailable: 'Branches temporarily unavailable.' },
  es: { branches: 'Sucursales', create: 'Crear sucursal', legalName: 'Razón social', request: 'Enviar para revisión',
    pay: 'Contratar en Stripe', pending: 'CNPJ en revisión', approved: 'Pendiente de contratación', rejected: 'Revise el CNPJ y vuelva a enviar',
    invoice: 'Cada sucursal se factura por separado cada mes.', active: 'Activa', closed: 'Cerrada', month: '/ mes', noPrice: 'Precio no disponible.', unavailable: 'Sucursales no disponibles.' },
  'ja-JP': { branches: '支店', create: '支店を作成', legalName: '法人名', request: '審査に送信',
    pay: 'Stripeで契約', pending: 'CNPJを審査中', approved: '契約待ち', rejected: 'CNPJを確認して再申請してください',
    invoice: '支店ごとに月額料金が請求されます。', active: '有効', closed: '閉鎖済み', month: '/ 月', noPrice: '料金を取得できません。', unavailable: '支店情報を取得できません。' },
} as const;

@Component({
  selector: 'app-billing-branches',
  standalone: true,
  imports: [FormsModule],
  template: `
    <section id="billing-branches">
      <details>
        <summary>{{ copy().create }} <i class="bi bi-chevron-down" aria-hidden="true"></i></summary>
        <p class="muted">{{ copy().invoice }}</p>
        <form #registration="ngForm" class="form branch-form" (ngSubmit)="request()">
          <label>{{ copy().legalName }}<input name="legalName" [(ngModel)]="legalName" maxlength="240" required /></label>
          <label>CNPJ<input name="cnpj" [(ngModel)]="cnpj" inputmode="numeric" maxlength="18" required /></label>
          <button class="button secondary" [disabled]="busy() || registration.invalid || !legalName.trim() || !cnpj.trim()">{{ copy().request }}</button>
        </form>
      </details>
      @if (unavailable()) { <p class="muted">{{ copy().unavailable }}</p> }
      @if (branches().length) {
        <h3>{{ copy().branches }}</h3>
        <ul>
          @for (branch of branches(); track branch.id) {
            <li>
              <div><strong>{{ branch.legal_name }}</strong><small>{{ branch.cnpj_masked }} · {{ status(branch) }}</small></div>
              @if (branch.status === 'approved' && !branch.workspace_active && !branch.workspace_closed) {
                @if (priceLabel(); as amount) {
                  <div class="branch-price"><strong>{{ amount }} {{ copy().month }}</strong>
                    <button class="button secondary" [disabled]="busy()" (click)="checkout(branch.id)">{{ copy().pay }}</button></div>
                } @else { <small>{{ copy().noPrice }}</small> }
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
    details[open] summary i { transform: rotate(180deg); }
    .branch-form { margin-top: .8rem; display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr) auto; gap: .6rem; align-items: end; }
    h3 { font-size: 1rem; margin: 1rem 0 .4rem; }
    ul { list-style: none; margin: 0; padding: 0; }
    li { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: .55rem; padding: .55rem 0; border-bottom: 1px solid #e6ecf3; }
    small { display: block; color: #52647a; }
    .branch-price { display: flex; align-items: center; gap: .55rem; flex-wrap: wrap; }
    @media (max-width: 620px) { .branch-form { grid-template-columns: 1fr; } .branch-form button { justify-self: start; } }
  `],
})
export class BillingBranchesComponent {
  readonly tenantId = input.required<string>();
  readonly price = input<{ unit_amount: number; currency: string }>();
  private readonly api = inject(ApiService);
  private readonly feedback = inject(FeedbackService);
  private readonly i18n = inject(I18nService);
  readonly busy = signal(false);
  readonly unavailable = signal(false);
  readonly branches = signal<Branch[]>([]);
  legalName = '';
  cnpj = '';

  constructor() {
    effect(() => {
      const id = this.tenantId();
      this.branches.set([]);
      this.unavailable.set(false);
      void this.load(id);
    });
  }

  copy() { return COPY[this.i18n.locale()]; }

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
    if (this.busy()) return;
    const id = this.tenantId();
    this.busy.set(true);
    try {
      await firstValueFrom(this.api.post<Branch>(`/tenants/${id}/branches`, {
        legal_name: this.legalName.trim(), cnpj: this.cnpj.trim(),
      }));
      if (id !== this.tenantId()) return;
      this.legalName = '';
      this.cnpj = '';
      await this.load(id);
    } catch (error) {
      if (id === this.tenantId()) await this.feedback.error(error);
    } finally { this.busy.set(false); }
  }

  async checkout(branchId: string): Promise<void> {
    if (this.busy() || !this.price()) return;
    const id = this.tenantId();
    this.busy.set(true);
    try {
      const checkout = await firstValueFrom(this.api.post<BillingCheckout>(`/billing/tenants/${id}/branches/${branchId}/checkout`, {}));
      if (id === this.tenantId()) window.location.assign(checkout.checkout_url);
    } catch (error) {
      if (id === this.tenantId()) await this.feedback.error(error);
    } finally { this.busy.set(false); }
  }
}
