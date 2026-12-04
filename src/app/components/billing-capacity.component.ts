import { Component, DestroyRef, effect, ElementRef, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';

import { ApiService } from '../core/api.service';
import { FeedbackService } from '../core/feedback.service';
import { I18nService } from '../core/i18n.service';
import quoteCopy from './billing-capacity.copy.json';

interface Line { kind: 'plan' | 'seat' | 'document'; quantity: number; unit_amount_minor: number }
interface Capacity {
  currency: string;
  billing_interval: 'month' | 'year';
  lines: Line[];
  recurring_subtotal_minor: number;
  can_purchase: boolean;
  pending_payment: boolean;
  can_reduce?: boolean;
  scheduled_reduction_at?: string | null;
  scheduled_seat_reduction?: number;
  scheduled_document_reduction?: number;
  invoice_url?: string | null;
}
interface Quote extends Capacity {
  token: string;
  effective_at?: string | null;
  estimated_proration_minor: number;
  contracted_seats: number;
  documents_limit: number;
  team_alternative_subtotal_minor: number | null;
}

const REDUCTION_COPY = {
  'pt-BR': {
    manage: 'Gerenciar adicionais', reduce: 'Reduzir extras', seats: 'Assentos a retirar', documents: 'Documentos a retirar',
    confirm: 'Confirmar redução', undo: 'Cancelar redução', scheduled: 'Redução agendada para', effective: 'Data da mudança',
    notice: 'A franquia atual vale até a próxima renovação.', team: 'Se o time ficar acima do novo limite, ajuste os assentos na tela Time.',
  },
  en: {
    manage: 'Manage add-ons', reduce: 'Reduce add-ons', seats: 'Seats to remove', documents: 'Documents to remove',
    confirm: 'Confirm reduction', undo: 'Cancel reduction', scheduled: 'Reduction scheduled for', effective: 'Effective date',
    notice: 'Your current allowance stays in place until renewal.', team: 'If your team exceeds the new limit, adjust seats on the Team page.',
  },
  es: {
    manage: 'Gestionar complementos', reduce: 'Reducir complementos', seats: 'Asientos a retirar', documents: 'Documentos a retirar',
    confirm: 'Confirmar reducción', undo: 'Cancelar reducción', scheduled: 'Reducción prevista para', effective: 'Fecha del cambio',
    notice: 'La cuota actual se mantiene hasta la próxima renovación.', team: 'Si tu equipo supera el nuevo límite, ajusta los asientos en la página Equipo.',
  },
  'ja-JP': {
    manage: '追加分を管理', reduce: '追加分を減らす', seats: '削減するシート数', documents: '削減する書類数',
    confirm: '削減を確定', undo: '削減を取り消す', scheduled: '削減予定日', effective: '変更日',
    notice: '現在の利用枠は次回更新まで維持されます。', team: 'チームが新しい上限を超える場合は、チーム画面でシートを調整してください。',
  },
} as const;

const COPY = {
  'pt-BR': { title: 'Assentos e documentos extras', activation: 'Ative uma assinatura mensal deste workspace no Stripe para comprar adicionais.', activate: 'Ativar assinatura de teste', plan: 'Plano base', seat: 'Assentos extras', document: 'Documentos extras', total: 'Subtotal da assinatura', month: '/ mês', year: '/ ano',
    add: 'Adicionar capacidade', quote: 'Ver cotação', confirm: 'Confirmar compra', now: 'Cobrança estimada agora',
    seatsAfter: 'Total de assentos', documentsAfter: 'Franquia de documentos', upgrade: 'Cotar troca para Equipe', upgradeConfirm: 'Confirmar troca para Equipe',
    alternative: 'Equipe sai por', saving: 'Economia mensal', keeping: 'com os extras já contratados', annual: 'Adicionais disponíveis para contratos mensais.',
    payInvoice: 'Abrir fatura no Stripe', pending: 'Aguardando confirmação do pagamento.', unavailable: 'Valores da assinatura indisponíveis no momento.' },
  en: { title: 'Extra seats and documents', activation: 'Activate a monthly Stripe subscription for this workspace to purchase add-ons.', activate: 'Activate test subscription', plan: 'Base plan', seat: 'Extra seats', document: 'Extra documents', total: 'Subscription subtotal', month: '/ month', year: '/ year',
    add: 'Add capacity', quote: 'Get quote', confirm: 'Confirm purchase', now: 'Estimated charge now',
    seatsAfter: 'Total seats', documentsAfter: 'Document allowance', upgrade: 'Get Team upgrade quote', upgradeConfirm: 'Confirm Team upgrade',
    alternative: 'Team costs', saving: 'Monthly savings', keeping: 'with your existing add-ons', annual: 'Add-ons are available on monthly subscriptions.',
    payInvoice: 'Open Stripe invoice', pending: 'Waiting for payment confirmation.', unavailable: 'Subscription prices are temporarily unavailable.' },
  es: { title: 'Asientos y documentos extra', activation: 'Activa una suscripción mensual de este espacio en Stripe para comprar complementos.', activate: 'Activar suscripción de prueba', plan: 'Plan base', seat: 'Asientos extra', document: 'Documentos extra', total: 'Subtotal de la suscripción', month: '/ mes', year: '/ año',
    add: 'Ampliar capacidad', quote: 'Ver cotización', confirm: 'Confirmar compra', now: 'Cobro estimado ahora',
    seatsAfter: 'Total de asientos', documentsAfter: 'Cuota de documentos', upgrade: 'Cotizar cambio a Equipo', upgradeConfirm: 'Confirmar cambio a Equipo',
    alternative: 'Equipo cuesta', saving: 'Ahorro mensual', keeping: 'con los complementos actuales', annual: 'Complementos disponibles en suscripciones mensuales.',
    payInvoice: 'Abrir factura en Stripe', pending: 'A la espera de la confirmación del pago.', unavailable: 'Los precios de la suscripción no están disponibles.' },
  'ja-JP': { title: '追加シートと書類', activation: '追加購入には、このワークスペースの月額契約をStripeで有効にしてください。', activate: 'テスト契約を有効にする', plan: '基本プラン', seat: '追加シート', document: '追加書類', total: '契約の小計', month: '/ 月', year: '/ 年',
    add: '利用枠を追加', quote: '見積もりを表示', confirm: '購入を確定', now: '今回の請求見込み',
    seatsAfter: '合計シート数', documentsAfter: '書類の利用枠', upgrade: 'チームへの変更を見積もる', upgradeConfirm: 'チームへの変更を確定',
    alternative: 'チームの料金', saving: '月額の節約額', keeping: '現在の追加分を含む', annual: '追加購入は月払いの契約で利用できます。',
    payInvoice: 'Stripeの請求書を開く', pending: '支払いの確認を待っています。', unavailable: '契約料金を取得できません。' },
} as const;

@Component({
  selector: 'app-billing-capacity',
  standalone: true,
  imports: [FormsModule],
  template: `
    <section class="capacity" [attr.aria-labelledby]="'capacity-title-' + tenantId()">
      <h3 [id]="'capacity-title-' + tenantId()">{{ copy().title }}</h3>
      @if (summary(); as current) {
        <dl class="breakdown current-breakdown">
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
        @if (current.scheduled_reduction_at) {
          <div class="scheduled-change">
            <div role="status">
              <strong>{{ reductionCopy().scheduled }} {{ date(current.scheduled_reduction_at) }}</strong>
              <ul>
                @if (current.scheduled_seat_reduction) { <li>{{ copy().seat }} −{{ current.scheduled_seat_reduction }}</li> }
                @if (current.scheduled_document_reduction) { <li>{{ copy().document }} −{{ current.scheduled_document_reduction }}</li> }
              </ul>
            </div>
            @if (current.can_reduce) {
              <button type="button" class="button secondary" [disabled]="busy()" (click)="previewCancelReduction()">{{ reductionCopy().undo }}</button>
            }
          </div>
        }
        @if (current.can_purchase || current.can_reduce) {
          <details [open]="opened()" (toggle)="opened.set($any($event.target).open)">
            <summary>{{ current.can_reduce ? reductionCopy().manage : copy().add }} <i class="bi bi-chevron-down" aria-hidden="true"></i></summary>
            @if (current.can_purchase && current.can_reduce) {
              <div class="capacity-actions">
                <button type="button" class="button secondary" [attr.aria-pressed]="!reducing()" (click)="setReduction(false)">{{ copy().add }}</button>
                <button type="button" class="button secondary" [attr.aria-pressed]="reducing()" (click)="setReduction(true)">{{ reductionCopy().reduce }}</button>
              </div>
            }
            @if (reducing() || !current.can_purchase) {
              <p class="muted">{{ reductionCopy().notice }}</p>
              <form #reductionForm="ngForm" class="form quantities" (ngSubmit)="previewReduction()">
                <label>{{ reductionCopy().seats }}<input type="number" name="removeSeats" min="0" [max]="units('seat')" step="1" required [(ngModel)]="removeSeats" (ngModelChange)="clearQuote()" /></label>
                <label>{{ reductionCopy().documents }}<input type="number" name="removeDocuments" min="0" [max]="units('document')" step="1" required [(ngModel)]="removeDocuments" (ngModelChange)="clearQuote()" /></label>
                <button class="button secondary" [disabled]="busy() || reductionForm.invalid || !reductionChanged(current)">{{ copy().quote }}</button>
              </form>
            } @else {
              <form #capacityForm="ngForm" class="form quantities" (ngSubmit)="preview()">
                <label>{{ copy().seat }}<input type="number" name="seats" min="0" max="999" required [(ngModel)]="seats" (ngModelChange)="clearQuote()" /></label>
                <label>{{ copy().document }}<input type="number" name="documents" min="0" max="100000" required [(ngModel)]="documents" (ngModelChange)="clearQuote()" /></label>
                <button class="button secondary" [disabled]="busy() || capacityForm.invalid || (!seats && !documents)">{{ copy().quote }}</button>
              </form>
            }
            @if (quote(); as preview) {
              <div class="preview" aria-live="polite">
                @for (group of quoteGroups; track group.key) {
                  <div class="quote-group">
                    <h4>{{ quoteCopy()[group.key] }}</h4>
                    <dl class="breakdown">
                      @for (kind of group.kinds; track kind) {
                        @if (quoteLine(preview, kind); as line) {
                          <div>
                            <dt>{{ copy()[line.kind] }} <span>{{ line.quantity }} × {{ money(line.unit_amount_minor, preview.currency) }}</span></dt>
                            <dd>{{ money(line.quantity * line.unit_amount_minor, preview.currency) }}</dd>
                          </div>
                        }
                      }
                    </dl>
                    @if (group.key === 'extras' && !quoteLine(preview, 'seat') && !quoteLine(preview, 'document')) {
                      <p class="muted quote-empty">{{ quoteCopy().noExtras }}</p>
                    }
                  </div>
                }
                <div class="quote-group">
                  <h4>{{ quoteCopy().terms }}</h4>
                  <dl class="breakdown">
                    <div><dt>{{ copy().now }}</dt><dd>{{ money(preview.estimated_proration_minor, preview.currency) }}</dd></div>
                    @if (preview.effective_at) {
                      <div><dt>{{ reductionCopy().effective }}</dt><dd>{{ date(preview.effective_at) }}</dd></div>
                    }
                    <div><dt>{{ copy().seatsAfter }}</dt><dd>{{ preview.contracted_seats }}</dd></div>
                    <div><dt>{{ copy().documentsAfter }}</dt><dd>{{ preview.documents_limit }}</dd></div>
                  </dl>
                </div>
                <dl class="breakdown quote-total">
                  <div><dt>{{ quoteCopy().total }}</dt><dd>{{ money(preview.recurring_subtotal_minor, preview.currency) }} {{ copy().month }}</dd></div>
                </dl>
                @if (preview.effective_at && removeSeats > 0) {
                  <p class="muted">{{ reductionCopy().team }}</p>
                }
                @if (preview.team_alternative_subtotal_minor !== null) {
                  <p>{{ copy().alternative }} <strong>{{ money(preview.team_alternative_subtotal_minor, preview.currency) }} {{ copy().month }}</strong> {{ copy().keeping }}.
                    {{ copy().saving }} {{ money(preview.recurring_subtotal_minor - preview.team_alternative_subtotal_minor, preview.currency) }}.</p>
                }
                <div class="confirm">
                  @if (preview.team_alternative_subtotal_minor !== null) {
                    <button class="button secondary" [disabled]="busy()" (click)="previewTeam(true)">{{ copy().upgrade }}</button>
                  }
                  <button class="button" [disabled]="busy()" (click)="confirm()">{{ confirmationLabel(preview) }}</button>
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
    :host { display: block; container-type: inline-size; }
    :host(:not(.capacity-panel)) .capacity { margin-top: 1rem; border-top: 1px solid #e6ecf3; padding-top: .85rem; }
    :host(.capacity-panel) .capacity h3 { font-size: 1.15rem; margin-bottom: 1rem; }
    .scheduled-change { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: .65rem; margin-top: .8rem; padding: .8rem; border-radius: .65rem; background: #fff5e5; color: #633c18; }
    .scheduled-change ul { display: flex; flex-wrap: wrap; gap: .35rem 1rem; list-style: none; padding: 0; margin: .3rem 0 0; font-size: .9rem; }
    .scheduled-change ul:empty { display: none; }
    .capacity h3 { font-size: 1rem; margin: 0 0 .5rem; letter-spacing: 0; }
    .capacity p { margin: .5rem 0 .75rem; }
    .breakdown { margin: 0; display: grid; gap: .4rem; }
    .breakdown div { display: flex; justify-content: space-between; align-items: start; gap: .5rem 1rem; }
    .breakdown dd { margin: 0; text-align: right; white-space: nowrap; }
    .breakdown dt span { margin-left: .3rem; font-size: .85rem; color: #52647a; }
    .subtotal { border-top: 1px solid #e6ecf3; margin-top: .35rem; padding-top: .7rem; font-weight: 750; }
    .current-breakdown > div:not(.subtotal) { padding-block: .3rem; }
    .current-breakdown dt span { display: block; margin: .2rem 0 0; }
    .current-breakdown dd { font-variant-numeric: tabular-nums; }
    .current-breakdown .subtotal { border: 0; padding: .75rem; background: #f4f7fb; border-radius: .55rem; }
    .subtotal dd { white-space: normal; font-variant-numeric: tabular-nums; }
    details { border: 1px solid #e6ecf3; border-radius: .65rem; margin-top: .65rem; padding: .8rem; }
    summary { display: flex; justify-content: space-between; cursor: pointer; list-style: none; font-weight: 700; }
    summary::-webkit-details-marker { display: none; }
    details[open] summary i { transform: rotate(180deg); }
    .capacity-actions { display: flex; flex-wrap: wrap; gap: .5rem; margin-top: .8rem; }
    .capacity-actions [aria-pressed=true] { border-color: currentColor; }
    .quantities { margin-top: .8rem; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto; align-items: end; gap: .6rem; }
    .preview { background: #f4f7fb; padding: .8rem; border-radius: .6rem; margin-top: .75rem; }
    .quote-group + .quote-group { margin-top: .8rem; }
    .quote-group h4 { display: flex; align-items: center; gap: .65rem; margin: 0 0 .4rem; font-size: .86rem; font-weight: 750; }
    .quote-group h4::after { content: ""; height: 1px; flex: 1; background: #d6e0ec; }
    .quote-group .quote-empty { margin: .25rem 0 0; }
    .preview dt { min-width: 0; }
    .quote-group dd { max-width: 60%; white-space: normal; }
    .quote-total { border-top: 1px solid #bccbdc; margin-top: .8rem; padding-top: .65rem; font-size: 1.05rem; font-weight: 800; }
    .confirm { display: flex; justify-content: flex-end; gap: .5rem; flex-wrap: wrap; margin-top: .65rem; }
    @container (max-width: 480px) { .quantities { grid-template-columns: repeat(2, minmax(0, 1fr)); } .quantities button { grid-column: 1 / -1; justify-self: end; } }
    @container (max-width: 280px) { .quantities { grid-template-columns: minmax(0, 1fr); } .quantities button { justify-self: stretch; } }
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
  private readonly destroyRef = inject(DestroyRef);
  private readonly api = inject(ApiService);
  private readonly feedback = inject(FeedbackService);
  readonly i18n = inject(I18nService);
  readonly summary = signal<Capacity | null>(null);
  readonly quote = signal<Quote | null>(null);
  readonly quoteGroups = [
    { key: 'plan', kinds: ['plan'] },
    { key: 'extras', kinds: ['seat', 'document'] },
  ] as const;
  readonly quotedUpgrade = signal(false);
  readonly busy = signal(false);
  readonly opened = signal(false);
  readonly unavailable = signal(false);
  readonly reducing = signal(false);
  removeSeats = 0;
  removeDocuments = 0;
  seats = 1;
  documents = 20;
  private quoteVersion = 0;
  private workspaceVersion = 0;

  constructor() {
    effect(() => {
      const id = this.tenantId();
      const workspaceVersion = ++this.workspaceVersion;
      this.summary.set(null);
      this.unavailable.set(false);
      this.opened.set(false);
      this.reducing.set(false);
      this.clearQuote();
      if (this.stripeSubscription()) void this.load(id, workspaceVersion);
    });
  }

  copy() { return COPY[this.i18n.locale()]; }
  quoteCopy() { return quoteCopy[this.i18n.locale()]; }
  quoteLine(quote: Quote, kind: Line['kind']): Line | undefined {
    return quote.lines.find(line => line.kind === kind);
  }
  reductionCopy() { return REDUCTION_COPY[this.i18n.locale()]; }
  date(value: string): string {
    return new Intl.DateTimeFormat(this.i18n.locale(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
  }
  units(kind: 'seat' | 'document'): number {
    return this.summary()?.lines.find(line => line.kind === kind)?.quantity ?? 0;
  }
  reductionChanged(current: Capacity): boolean {
    return Number.isInteger(this.removeSeats) && Number.isInteger(this.removeDocuments) &&
      (this.removeSeats !== (current.scheduled_seat_reduction ?? 0) ||
        this.removeDocuments !== (current.scheduled_document_reduction ?? 0));
  }
  confirmationLabel(preview: Quote): string {
    if (preview.effective_at) {
      return this.removeSeats || this.removeDocuments ? this.reductionCopy().confirm : this.reductionCopy().undo;
    }
    return this.quotedUpgrade() ? this.copy().upgradeConfirm : this.copy().confirm;
  }
  setReduction(value: boolean): void {
    this.reducing.set(value);
    this.clearQuote();
  }
  money(amount: number, currency: string): string {
    return new Intl.NumberFormat(this.i18n.locale(), { style: 'currency', currency }).format(amount / (currency === 'JPY' ? 1 : 100));
  }
  clearQuote(): void { this.quoteVersion++; this.quote.set(null); }

  private isCurrentWorkspace(id: string, version: number): boolean {
    return !this.destroyRef.destroyed && this.workspaceVersion === version && this.tenantId() === id && this.stripeSubscription();
  }

  private async load(id: string, workspaceVersion: number): Promise<void> {
    try {
      const summary = await firstValueFrom(this.api.get<Capacity>(`/billing/tenants/${id}/capacity`));
      if (this.isCurrentWorkspace(id, workspaceVersion)) {
        this.removeSeats = summary.scheduled_seat_reduction ?? 0;
        this.removeDocuments = summary.scheduled_document_reduction ?? 0;
        this.summary.set(summary);
      }
    } catch {
      if (this.isCurrentWorkspace(id, workspaceVersion)) this.unavailable.set(true);
    }
  }

  preview(upgrade = false, includeDocuments = true): Promise<void> {
    return this.requestQuote({
      seats: upgrade ? 0 : this.seats, documents: includeDocuments ? this.documents : 0, upgrade_to_team: upgrade,
    });
  }

  previewReduction(): Promise<void> {
    const current = this.summary();
    if (!current || !this.reductionChanged(current)) return Promise.resolve();
    return this.requestQuote({ seats: this.removeSeats, documents: this.removeDocuments, reduce: true });
  }

  previewCancelReduction(): Promise<void> {
    this.removeSeats = 0;
    this.removeDocuments = 0;
    this.setReduction(true);
    this.opened.set(true);
    return this.previewReduction();
  }

  private async requestQuote(request: { seats: number; documents: number; upgrade_to_team?: boolean; reduce?: boolean }): Promise<void> {
    if (this.busy()) return;
    const id = this.tenantId();
    const workspaceVersion = this.workspaceVersion;
    const version = ++this.quoteVersion;
    this.quote.set(null);
    this.busy.set(true);
    try {
      const quote = await firstValueFrom(this.api.post<Quote>(`/billing/tenants/${id}/capacity/quote`, request));
      if (this.isCurrentWorkspace(id, workspaceVersion) && version === this.quoteVersion) {
        this.quote.set(quote);
        this.quotedUpgrade.set(Boolean(request.upgrade_to_team));
      }
    } catch (error) {
      if (this.isCurrentWorkspace(id, workspaceVersion) && version === this.quoteVersion) await this.feedback.error(error);
    } finally { this.busy.set(false); }
  }

  previewTeam(includeDocuments = false): Promise<void> {
    this.setReduction(false);
    this.opened.set(true);
    this.host.nativeElement.scrollIntoView({ block: "nearest" });
    return this.preview(true, includeDocuments);
  }

  async confirm(): Promise<void> {
    const quote = this.quote();
    if (!quote || this.busy()) return;
    const id = this.tenantId();
    const workspaceVersion = this.workspaceVersion;
    this.busy.set(true);
    try {
      const result = await firstValueFrom(this.api.post<{ status: 'applied' | 'pending_payment' | 'scheduled'; invoice_url?: string }>(
        `/billing/tenants/${id}/capacity/confirm`, { token: quote.token },
      ));
      if (!this.isCurrentWorkspace(id, workspaceVersion)) return;
      this.clearQuote();
      this.opened.set(false);
      if (result.status === 'pending_payment' && result.invoice_url) {
        window.location.assign(result.invoice_url);
        return;
      }
      await this.load(id, workspaceVersion);
      if (this.isCurrentWorkspace(id, workspaceVersion)) this.changed.emit();
    } catch (error) {
      if (this.isCurrentWorkspace(id, workspaceVersion)) await this.feedback.error(error);
    } finally { this.busy.set(false); }
  }
}
