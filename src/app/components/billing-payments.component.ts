import { Component, effect, inject, input, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { ApiService } from '../core/api.service';
import { I18nService } from '../core/i18n.service';

interface Payment {
  id: string;
  status: string;
  currency: string;
  amount_due_minor: number;
  amount_paid_minor: number;
  paid_at: string | null;
  created_at: string;
}

const COPY = {
  'pt-BR': { title: 'Histórico de faturas', empty: 'Nenhuma fatura registrada.', unavailable: 'Histórico indisponível no momento.', paid: 'Paga', failed: 'Pagamento falhou' },
  en: { title: 'Invoice history', empty: 'No invoices recorded.', unavailable: 'Invoice history is temporarily unavailable.', paid: 'Paid', failed: 'Payment failed' },
  es: { title: 'Historial de facturas', empty: 'No hay facturas registradas.', unavailable: 'Historial temporalmente no disponible.', paid: 'Pagada', failed: 'Pago fallido' },
  'ja-JP': { title: '請求履歴', empty: '請求の記録はありません。', unavailable: '現在、請求履歴を取得できません。', paid: '支払い済み', failed: '支払い失敗' },
} as const;

@Component({
  selector: 'app-billing-payments',
  standalone: true,
  template: `
    <details (toggle)="onToggle($event)">
      <summary><span><i class="bi bi-receipt" aria-hidden="true"></i> {{ copy().title }}</span><i class="bi bi-chevron-down" aria-hidden="true"></i></summary>
      @if (unavailable()) {
        <p role="status">{{ copy().unavailable }}</p>
      } @else if (payments(); as history) {
        <ul>
          @for (payment of history; track payment.id) {
            <li>
              <span>{{ i18n.formatDate(payment.paid_at ?? payment.created_at) }} · {{ status(payment.status) }}</span>
              <strong>{{ amount(payment) }}</strong>
            </li>
          } @empty {
            <li>{{ copy().empty }}</li>
          }
        </ul>
      } @else if (opened()) {
        <p role="status">{{ i18n.text('loading') }}</p>
      }
    </details>
  `,
  styles: [`
    details { margin-top: .7rem; }
    :host(.billing-tool) details { margin-top: 0; }
    summary { display: flex; justify-content: space-between; align-items: center; gap: .65rem; cursor: pointer; font-weight: 700; list-style: none; }
    summary::-webkit-details-marker { display: none; }
    summary span i { margin-inline-end: .25rem; }
    details[open] > summary > i { transform: rotate(180deg); }
    ul { list-style: none; margin: .6rem 0 0; padding: 0; }
    li { display: flex; flex-wrap: wrap; justify-content: space-between; gap: .35rem 1rem; padding: .45rem 0; border-bottom: 1px solid #e6ecf3; }
  `],
})
export class BillingPaymentsComponent {
  readonly tenantId = input.required<string>();
  readonly revision = input(0);
  private readonly api = inject(ApiService);
  readonly i18n = inject(I18nService);
  readonly opened = signal(false);
  readonly unavailable = signal(false);
  readonly payments = signal<Payment[] | null>(null);
  private requestVersion = 0;

  constructor() {
    effect(() => {
      const id = this.tenantId();
      const open = this.opened();
      this.revision();
      const version = ++this.requestVersion;
      this.payments.set(null);
      this.unavailable.set(false);
      if (open) void this.load(id, version);
    });
  }

  onToggle(event: Event): void {
    this.opened.set((event.target as HTMLDetailsElement).open);
  }

  copy() { return COPY[this.i18n.locale()]; }

  status(status: string): string {
    if (status === 'paid') return this.copy().paid;
    if (status === 'failed') return this.copy().failed;
    return status;
  }

  amount(payment: Payment): string {
    const amount = payment.status === 'paid' ? payment.amount_paid_minor : payment.amount_due_minor;
    return new Intl.NumberFormat(this.i18n.locale(), { style: 'currency', currency: payment.currency })
      .format(amount / (payment.currency === 'JPY' ? 1 : 100));
  }

  private async load(id: string, version: number): Promise<void> {
    try {
      const payments = await firstValueFrom(this.api.get<Payment[]>(`/billing/tenants/${id}/payments`));
      if (version === this.requestVersion && id === this.tenantId()) this.payments.set(payments);
    } catch {
      if (version === this.requestVersion && id === this.tenantId()) this.unavailable.set(true);
    }
  }
}
