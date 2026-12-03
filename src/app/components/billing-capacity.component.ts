import { Component, effect, ElementRef, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';

import { ApiService } from '../core/api.service';
import { FeedbackService } from '../core/feedback.service';
import { I18nService } from '../core/i18n.service';

interface Line { kind: 'plan' | 'seat' | 'document'; quantity: number; unit_amount_minor: number }
interface Capacity {
  currency: string;
  billing_interval: 'month' | 'year';
  lines: Line[];
  recurring_subtotal_minor: number;
  can_purchase: boolean;
  pending_payment: boolean;
  invoice_url?: string | null;
}
interface Quote extends Capacity {
  token: string;
  estimated_proration_minor: number;
  contracted_seats: number;
  documents_limit: number;
  team_alternative_subtotal_minor: number | null;
}

const COPY = {
  'pt-BR': { title: 'Assentos e documentos extras', activation: 'Ative uma assinatura mensal deste workspace no Stripe para comprar adicionais.', activate: 'Ativar assinatura de teste', plan: 'Plano base', seat: 'Assentos extras', document: 'Documentos extras', total: 'Subtotal da assinatura', month: '/ mês', year: '/ ano',
    add: 'Adicionar capacidade', quote: 'Ver cotação', confirm: 'Confirmar compra', now: 'Cobrança estimada agora', next: 'Novo subtotal mensal',
    seatsAfter: 'Total de assentos', documentsAfter: 'Franquia de documentos', upgrade: 'Cotar troca para Equipe', upgradeConfirm: 'Confirmar troca para Equipe',
    alternative: 'Equipe sai por', saving: 'Economia mensal', keeping: 'com os extras já contratados', annual: 'Adicionais disponíveis para contratos mensais.',
    payInvoice: 'Abrir fatura no Stripe', pending: 'Aguardando confirmação do pagamento.', unavailable: 'Valores da assinatura indisponíveis no momento.' },
  en: { title: 'Extra seats and documents', activation: 'Activate a monthly Stripe subscription for this workspace to purchase add-ons.', activate: 'Activate test subscription', plan: 'Base plan', seat: 'Extra seats', document: 'Extra documents', total: 'Subscription subtotal', month: '/ month', year: '/ year',
    add: 'Add capacity', quote: 'Get quote', confirm: 'Confirm purchase', now: 'Estimated charge now', next: 'New monthly subtotal',
    seatsAfter: 'Total seats', documentsAfter: 'Document allowance', upgrade: 'Get Team upgrade quote', upgradeConfirm: 'Confirm Team upgrade',
    alternative: 'Team costs', saving: 'Monthly savings', keeping: 'with your existing add-ons', annual: 'Add-ons are available on monthly subscriptions.',
    payInvoice: 'Open Stripe invoice', pending: 'Waiting for payment confirmation.', unavailable: 'Subscription prices are temporarily unavailable.' },
  es: { title: 'Asientos y documentos extra', activation: 'Activa una suscripción mensual de este espacio en Stripe para comprar complementos.', activate: 'Activar suscripción de prueba', plan: 'Plan base', seat: 'Asientos extra', document: 'Documentos extra', total: 'Subtotal de la suscripción', month: '/ mes', year: '/ año',
    add: 'Ampliar capacidad', quote: 'Ver cotización', confirm: 'Confirmar compra', now: 'Cobro estimado ahora', next: 'Nuevo subtotal mensual',
    seatsAfter: 'Total de asientos', documentsAfter: 'Cuota de documentos', upgrade: 'Cotizar cambio a Equipo', upgradeConfirm: 'Confirmar cambio a Equipo',
    alternative: 'Equipo cuesta', saving: 'Ahorro mensual', keeping: 'con los complementos actuales', annual: 'Complementos disponibles en suscripciones mensuales.',
    payInvoice: 'Abrir factura en Stripe', pending: 'A la espera de la confirmación del pago.', unavailable: 'Los precios de la suscripción no están disponibles.' },
  'ja-JP': { title: '追加シートと書類', activation: '追加購入には、このワークスペースの月額契約をStripeで有効にしてください。', activate: 'テスト契約を有効にする', plan: '基本プラン', seat: '追加シート', document: '追加書類', total: '契約の小計', month: '/ 月', year: '/ 年',
    add: '利用枠を追加', quote: '見積もりを表示', confirm: '購入を確定', now: '今回の請求見込み', next: '変更後の月額小計',
    seatsAfter: '合計シート数', documentsAfter: '書類の利用枠', upgrade: 'チームへの変更を見積もる', upgradeConfirm: 'チームへの変更を確定',
    alternative: 'チームの料金', saving: '月額の節約額', keeping: '現在の追加分を含む', annual: '追加購入は月払いの契約で利用できます。',
    payInvoice: 'Stripeの請求書を開く', pending: '支払いの確認を待っています。', unavailable: '契約料金を取得できません。' },
} as const;

@Component({
  selector: 'app-billing-capacity',
  standalone: true,
  imports: [FormsModule],
  template: `
    <section class="capacity" aria-labelledby="capacity-title">
      <h3 id="capacity-title">{{ copy().title }}</h3>
      @if (summary(); as current) {
        <dl class="breakdown">
          @for (line of current.lines; track line.kind) {
            <div><dt>{{ copy()[line.kind] }} <span>{{ line.quantity }} × {{ money(line.unit_amount_minor, current.currency) }}</span></dt>
            <dd>{{ money(line.quantity * line.unit_amount_minor, current.currency) }}</dd></div>
          }
          <div class="subtotal"><dt>{{ copy().total }}</dt><dd>{{ money(current.recurring_subtotal_minor, current.currency) }} {{ current.billing_interval === 'month' ? copy().month : copy().year }}</dd></div>
        </dl>
        @if (current.pending_payment) {
          <p class="muted" role="status">{{ copy().pending }}</p>
          @if (current.invoice_url) { <a class="button secondary" [href]="current.invoice_url">{{ copy().payInvoice }}</a> }
        }
        @if (current.billing_interval === 'year') { <p class="muted">{{ copy().annual }}</p> }
        @if (current.can_purchase) {
          <details [open]="opened()" (toggle)="opened.set($any($event.target).open)">
            <summary>{{ copy().add }} <i class="bi bi-chevron-down" aria-hidden="true"></i></summary>
            <form #capacityForm="ngForm" class="form quantities" (ngSubmit)="preview()">
              <label>{{ copy().seat }}<input type="number" name="seats" min="0" max="999" required [(ngModel)]="seats" (ngModelChange)="clearQuote()" /></label>
              <label>{{ copy().document }}<input type="number" name="documents" min="0" max="100000" required [(ngModel)]="documents" (ngModelChange)="clearQuote()" /></label>
              <button class="button secondary" [disabled]="busy() || capacityForm.invalid || (!seats && !documents)">{{ copy().quote }}</button>
            </form>
            @if (quote(); as preview) {
              <div class="preview" aria-live="polite">
                <dl class="breakdown">
                  @for (line of preview.lines; track line.kind) {
                    <div><dt>{{ copy()[line.kind] }} <span>{{ line.quantity }} × {{ money(line.unit_amount_minor, preview.currency) }}</span></dt>
                    <dd>{{ money(line.quantity * line.unit_amount_minor, preview.currency) }}</dd></div>
                  }
                  <div><dt>{{ copy().now }}</dt><dd>{{ money(preview.estimated_proration_minor, preview.currency) }}</dd></div>
                  <div><dt>{{ copy().next }}</dt><dd>{{ money(preview.recurring_subtotal_minor, preview.currency) }}</dd></div>
                  <div><dt>{{ copy().seatsAfter }}</dt><dd>{{ preview.contracted_seats }}</dd></div>
                  <div><dt>{{ copy().documentsAfter }}</dt><dd>{{ preview.documents_limit }}</dd></div>
                </dl>
                @if (preview.team_alternative_subtotal_minor !== null) {
                  <p>{{ copy().alternative }} <strong>{{ money(preview.team_alternative_subtotal_minor, preview.currency) }} {{ copy().month }}</strong> {{ copy().keeping }}.
                    {{ copy().saving }} {{ money(preview.recurring_subtotal_minor - preview.team_alternative_subtotal_minor, preview.currency) }}.</p>
                }
                <div class="confirm">
                  @if (preview.team_alternative_subtotal_minor !== null) {
                    <button class="button secondary" [disabled]="busy()" (click)="previewTeam(true)">{{ copy().upgrade }}</button>
                  }
                  <button class="button" [disabled]="busy()" (click)="confirm()">{{ quotedUpgrade() ? copy().upgradeConfirm : copy().confirm }}</button>
                </div>
              </div>
            }
          </details>
        }
      } @else if (!stripeSubscription()) {
        <p class="muted">{{ copy().activation }}</p>
        @if (canActivateTestSubscription()) {
          <button type="button" class="button secondary" [disabled]="activating()" (click)="activate.emit()">{{ copy().activate }}</button>
        }
      } @else {
        <p class="muted" role="status">{{ unavailable() ? copy().unavailable : i18n.text('loading') }}</p>
      }
    </section>
  `,
  styles: [`
    .capacity { margin-top: 1rem; border-top: 1px solid #e6ecf3; padding-top: .85rem; }
    .capacity h3 { font-size: 1rem; margin: 0 0 .5rem; letter-spacing: 0; }
    .capacity p { margin: .5rem 0 .75rem; }
    .breakdown { margin: 0; display: grid; gap: .4rem; }
    .breakdown div { display: flex; justify-content: space-between; align-items: start; gap: .5rem 1rem; }
    .breakdown dd { margin: 0; text-align: right; white-space: nowrap; }
    .breakdown dt span { margin-left: .3rem; font-size: .85rem; color: #52647a; }
    .subtotal { border-top: 1px solid #e6ecf3; margin-top: .25rem; padding: .65rem 0 .25rem; font-weight: 750; }
    details { border: 1px solid #e6ecf3; border-radius: .65rem; margin-top: .65rem; padding: .8rem; }
    summary { display: flex; justify-content: space-between; cursor: pointer; list-style: none; font-weight: 700; }
    summary::-webkit-details-marker { display: none; }
    details[open] summary i { transform: rotate(180deg); }
    .quantities { margin-top: .8rem; display: grid; grid-template-columns: 1fr 1fr auto; align-items: end; gap: .6rem; }
    .preview { background: #f4f7fb; padding: .8rem; border-radius: .6rem; margin-top: .75rem; }
    .confirm { display: flex; justify-content: flex-end; gap: .5rem; flex-wrap: wrap; margin-top: .65rem; }
    @media (max-width: 620px) { .quantities { grid-template-columns: 1fr 1fr; } .quantities button { grid-column: 1 / -1; justify-self: end; } }
  `],
})
export class BillingCapacityComponent {
  readonly tenantId = input.required<string>();
  readonly stripeSubscription = input.required<boolean>();
  readonly canActivateTestSubscription = input(false);
  readonly activating = input(false);
  readonly activate = output<void>();
  readonly changed = output<void>();
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly api = inject(ApiService);
  private readonly feedback = inject(FeedbackService);
  readonly i18n = inject(I18nService);
  readonly summary = signal<Capacity | null>(null);
  readonly quote = signal<Quote | null>(null);
  readonly quotedUpgrade = signal(false);
  readonly busy = signal(false);
  readonly opened = signal(false);
  readonly unavailable = signal(false);
  seats = 1;
  documents = 20;
  private quoteVersion = 0;

  constructor() {
    effect(() => {
      const id = this.tenantId();
      this.summary.set(null);
      this.unavailable.set(false);
      this.opened.set(false);
      this.clearQuote();
      if (this.stripeSubscription()) void this.load(id);
    });
  }

  copy() { return COPY[this.i18n.locale()]; }
  money(amount: number, currency: string): string {
    return new Intl.NumberFormat(this.i18n.locale(), { style: 'currency', currency }).format(amount / (currency === 'JPY' ? 1 : 100));
  }
  clearQuote(): void { this.quoteVersion++; this.quote.set(null); }

  private async load(id: string): Promise<void> {
    try {
      const summary = await firstValueFrom(this.api.get<Capacity>(`/billing/tenants/${id}/capacity`));
      if (id === this.tenantId() && this.stripeSubscription()) this.summary.set(summary);
    } catch {
      if (id === this.tenantId() && this.stripeSubscription()) this.unavailable.set(true);
    }
  }

  async preview(upgrade = false, includeDocuments = true): Promise<void> {
    if (this.busy()) return;
    const id = this.tenantId();
    const version = ++this.quoteVersion;
    this.quote.set(null);
    this.busy.set(true);
    try {
      const quote = await firstValueFrom(this.api.post<Quote>(`/billing/tenants/${id}/capacity/quote`, {
        seats: upgrade ? 0 : this.seats, documents: includeDocuments ? this.documents : 0, upgrade_to_team: upgrade,
      }));
      if (id === this.tenantId() && version === this.quoteVersion) {
        this.quote.set(quote);
        this.quotedUpgrade.set(upgrade);
      }
    } catch (error) {
      if (id === this.tenantId()) await this.feedback.error(error);
    } finally { this.busy.set(false); }
  }

  previewTeam(includeDocuments = false): Promise<void> {
    this.opened.set(true);
    this.host.nativeElement.scrollIntoView({ block: "nearest" });
    return this.preview(true, includeDocuments);
  }

  async confirm(): Promise<void> {
    const quote = this.quote();
    if (!quote || this.busy()) return;
    const id = this.tenantId();
    this.busy.set(true);
    try {
      const result = await firstValueFrom(this.api.post<{ status: 'applied' | 'pending_payment'; invoice_url?: string }>(
        `/billing/tenants/${id}/capacity/confirm`, { token: quote.token },
      ));
      if (id !== this.tenantId()) return;
      this.clearQuote();
      this.opened.set(false);
      if (result.status === 'pending_payment' && result.invoice_url) {
        window.location.assign(result.invoice_url);
        return;
      }
      await this.load(id);
      if (id === this.tenantId()) this.changed.emit();
    } catch (error) {
      if (id === this.tenantId()) await this.feedback.error(error);
    } finally { this.busy.set(false); }
  }
}
