import { Component, computed, DestroyRef, effect, ElementRef, inject, input, output, signal } from '@angular/core';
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
  payment_failed?: boolean;
  can_reduce?: boolean;
  scheduled_plan?: string | null;
  scheduled_reduction_at?: string | null;
  scheduled_seat_reduction?: number;
  scheduled_document_reduction?: number;
  invoice_url?: string | null;
}
type BusinessPlan = 'rubrica_intermediate' | 'rubrica_team';

interface CapacityChange {
  status: 'applied' | 'pending_payment' | 'scheduled';
  payment_failed?: boolean;
  invoice_url?: string;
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
    manage: 'Gerenciar adicionais', planChange: 'Troca para Profissional agendada para', cancelPlan: 'Cancelar troca de plano', confirmPlan: 'Confirmar troca de plano', schedulePlan: 'Agendar troca de plano', apply: 'Confirmar alteração', target: 'Informe o total de extras que deseja manter, além da franquia do plano.', mixed: 'Para aumentar um extra e reduzir outro, faça uma alteração de cada vez.', locked: 'Cancele a redução agendada antes de aumentar os extras.',
    confirm: 'Confirmar redução', undo: 'Cancelar redução', scheduled: 'Redução agendada para', effective: 'Data da mudança',
    notice: 'A franquia atual vale até a próxima renovação.', team: 'Se o time ficar acima do novo limite, ajuste os assentos na tela Time.',
  },
  en: {
    manage: 'Manage add-ons', planChange: 'Switch to Professional scheduled for', cancelPlan: 'Cancel plan change', confirmPlan: 'Confirm plan change', schedulePlan: 'Schedule plan change', apply: 'Confirm change', target: 'Enter the total add-ons you want in addition to your plan allowance.', mixed: 'To increase one add-on and reduce another, make one change at a time.', locked: 'Cancel the scheduled reduction before increasing add-ons.',
    confirm: 'Confirm reduction', undo: 'Cancel reduction', scheduled: 'Reduction scheduled for', effective: 'Effective date',
    notice: 'Your current allowance stays in place until renewal.', team: 'If your team exceeds the new limit, adjust seats on the Team page.',
  },
  es: {
    manage: 'Gestionar complementos', planChange: 'Cambio a Profesional previsto para', cancelPlan: 'Cancelar cambio de plan', confirmPlan: 'Confirmar cambio de plan', schedulePlan: 'Programar cambio de plan', apply: 'Confirmar cambio', target: 'Indica el total de complementos que deseas sumar a la cuota del plan.', mixed: 'Para aumentar un complemento y reducir otro, haz un cambio a la vez.', locked: 'Cancela la reducción programada antes de aumentar los complementos.',
    confirm: 'Confirmar reducción', undo: 'Cancelar reducción', scheduled: 'Reducción prevista para', effective: 'Fecha del cambio',
    notice: 'La cuota actual se mantiene hasta la próxima renovación.', team: 'Si tu equipo supera el nuevo límite, ajusta los asientos en la página Equipo.',
  },
  'ja-JP': {
    manage: '追加分を管理', planChange: 'プロフェッショナルへの変更予定日', cancelPlan: 'プラン変更を取り消す', confirmPlan: 'プラン変更を確定', schedulePlan: 'プラン変更を予約', apply: '変更を確定', target: 'プランの利用枠に加える追加分の合計を入力してください。', mixed: '一方を増やしてもう一方を減らす場合は、変更を一つずつ行ってください。', locked: '追加分を増やすには、予定されている削減を取り消してください。',
    confirm: '削減を確定', undo: '削減を取り消す', scheduled: '削減予定日', effective: '変更日',
    notice: '現在の利用枠は次回更新まで維持されます。', team: 'チームが新しい上限を超える場合は、チーム画面でシートを調整してください。',
  },
} as const;

const COPY = {
  'pt-BR': { title: 'Assentos e documentos extras', activation: 'Ative uma assinatura mensal deste workspace no Stripe para comprar adicionais.', activate: 'Ativar assinatura de teste', plan: 'Plano base', seat: 'Assentos extras', document: 'Documentos extras', total: 'Subtotal da assinatura', month: '/ mês', year: '/ ano',
    quote: 'Ver cotação', confirm: 'Confirmar cobrança agora', now: 'Cobrança estimada agora',
    seatsAfter: 'Total de assentos', documentsAfter: 'Franquia de documentos', upgrade: 'Cotar troca para Equipe', upgradeConfirm: 'Confirmar troca para Equipe',
    alternative: 'Equipe sai por', saving: 'Economia mensal', keeping: 'com os extras já contratados', annual: 'Adicionais disponíveis para contratos mensais.',
    paymentTitle: 'Pagamento dos adicionais', payInvoice: 'Abrir fatura no Stripe', returnHelp: 'A fatura abre em outra aba. Volte a esta página depois de consultar ou pagar.', refreshPayment: 'Atualizar pagamento', updateCard: 'Atualizar cartão', retry: 'Tentar pagar a fatura', cardDeclined: 'O cartão foi recusado', paymentFailed: 'Não foi possível cobrar os adicionais', waiting: 'Os extras serão liberados quando o Stripe confirmar o pagamento.', recovery: 'Os extras continuam pendentes. Atualize o cartão no Stripe e, ao voltar, clique em “Tentar pagar a fatura”.', restart: 'Atualize o cartão no Stripe. Ao voltar, faça uma nova cotação para confirmar a compra.', pending: 'Aguardando confirmação do pagamento.', unavailable: 'Valores da assinatura indisponíveis no momento.' },
  en: { title: 'Extra seats and documents', activation: 'Activate a monthly Stripe subscription for this workspace to purchase add-ons.', activate: 'Activate test subscription', plan: 'Base plan', seat: 'Extra seats', document: 'Extra documents', total: 'Subscription subtotal', month: '/ month', year: '/ year',
    quote: 'Get quote', confirm: 'Confirm charge now', now: 'Estimated charge now',
    seatsAfter: 'Total seats', documentsAfter: 'Document allowance', upgrade: 'Get Team upgrade quote', upgradeConfirm: 'Confirm Team upgrade',
    alternative: 'Team costs', saving: 'Monthly savings', keeping: 'with your existing add-ons', annual: 'Add-ons are available on monthly subscriptions.',
    paymentTitle: 'Add-on payment', payInvoice: 'Open Stripe invoice', returnHelp: 'The invoice opens in another tab. Return here after viewing or paying it.', refreshPayment: 'Refresh payment status', updateCard: 'Update card', retry: 'Retry invoice payment', cardDeclined: 'The card was declined', paymentFailed: 'We couldn’t charge for your add-ons', waiting: 'Your add-ons will be available once Stripe confirms the payment.', recovery: 'Your add-ons are still pending. Update your card in Stripe, then return and select “Retry invoice payment”.', restart: 'Update your card in Stripe. Then return and request a new quote to confirm your purchase.', pending: 'Waiting for payment confirmation.', unavailable: 'Subscription prices are temporarily unavailable.' },
  es: { title: 'Asientos y documentos extra', activation: 'Activa una suscripción mensual de este espacio en Stripe para comprar complementos.', activate: 'Activar suscripción de prueba', plan: 'Plan base', seat: 'Asientos extra', document: 'Documentos extra', total: 'Subtotal de la suscripción', month: '/ mes', year: '/ año',
    quote: 'Ver cotización', confirm: 'Confirmar cobro ahora', now: 'Cobro estimado ahora',
    seatsAfter: 'Total de asientos', documentsAfter: 'Cuota de documentos', upgrade: 'Cotizar cambio a Equipo', upgradeConfirm: 'Confirmar cambio a Equipo',
    alternative: 'Equipo cuesta', saving: 'Ahorro mensual', keeping: 'con los complementos actuales', annual: 'Complementos disponibles en suscripciones mensuales.',
    paymentTitle: 'Pago de complementos', payInvoice: 'Abrir factura en Stripe', returnHelp: 'La factura se abre en otra pestaña. Vuelve aquí después de consultarla o pagarla.', refreshPayment: 'Actualizar estado del pago', updateCard: 'Actualizar tarjeta', retry: 'Volver a pagar la factura', cardDeclined: 'La tarjeta fue rechazada', paymentFailed: 'No se pudo cobrar por los complementos', waiting: 'Los complementos estarán disponibles cuando Stripe confirme el pago.', recovery: 'Los complementos siguen pendientes. Actualiza la tarjeta en Stripe y, al volver, selecciona «Volver a pagar la factura».', restart: 'Actualiza la tarjeta en Stripe. Al volver, pide una nueva cotización para confirmar la compra.', pending: 'A la espera de la confirmación del pago.', unavailable: 'Los precios de la suscripción no están disponibles.' },
  'ja-JP': { title: '追加シートと書類', activation: '追加購入には、このワークスペースの月額契約をStripeで有効にしてください。', activate: 'テスト契約を有効にする', plan: '基本プラン', seat: '追加シート', document: '追加書類', total: '契約の小計', month: '/ 月', year: '/ 年',
    quote: '見積もりを表示', confirm: '今すぐ支払いを確定', now: '今回の請求見込み',
    seatsAfter: '合計シート数', documentsAfter: '書類の利用枠', upgrade: 'チームへの変更を見積もる', upgradeConfirm: 'チームへの変更を確定',
    alternative: 'チームの料金', saving: '月額の節約額', keeping: '現在の追加分を含む', annual: '追加購入は月払いの契約で利用できます。',
    paymentTitle: '追加分のお支払い', payInvoice: 'Stripeの請求書を開く', returnHelp: '請求書は別のタブで開きます。確認または支払い後にこのページに戻ってください。', refreshPayment: '支払い状況を更新', updateCard: 'カードを更新', retry: '請求書の支払いを再試行', cardDeclined: 'カードが承認されませんでした', paymentFailed: '追加分のお支払いを確認できませんでした', waiting: 'Stripeで支払いが確認され次第、追加分をご利用いただけます。', recovery: '追加分は保留中です。Stripeでカードを更新し、戻ってから「請求書の支払いを再試行」を選択してください。', restart: 'Stripeでカードを更新し、戻ってから見積もりを取り直して購入を確定してください。', pending: '支払いの確認を待っています。', unavailable: '契約料金を取得できません。' },
} as const;

@Component({
  selector: 'app-billing-capacity',
  standalone: true,
  imports: [FormsModule],
  host: { '(window:focus)': 'onWindowFocus()' },
  template: `
    @if (summary(); as current) {
      @if (current.pending_payment || cardDeclined() || invoiceLink()) {
        <section class="card payment-card" [attr.aria-labelledby]="'capacity-payment-' + tenantId()">
          <header class="payment-header">
            <span class="payment-icon"><i class="bi bi-credit-card" aria-hidden="true"></i></span>
            <div>
              <h3 [id]="'capacity-payment-' + tenantId()">{{ copy().paymentTitle }}</h3>
              @if (cardDeclined() || paymentFailed()) {
                <p class="payment-status payment-error" role="alert">{{ cardDeclined() ? copy().cardDeclined : copy().paymentFailed }}</p>
              } @else if (current.pending_payment) {
                <p class="payment-status" role="status">{{ copy().pending }}</p>
              }
            </div>
          </header>
          @if (current.pending_payment || cardDeclined()) {
            <p class="muted payment-help">
              {{ !current.pending_payment ? copy().restart : cardDeclined() || paymentFailed() ? copy().recovery : copy().waiting }}
            </p>
            <div class="payment-primary">
              @if (cardPortalUrl(); as url) {
                <a class="button card-portal-link" [href]="url" target="_blank" rel="noopener noreferrer"
                  (click)="awaitingInvoiceReturn = true">
                  {{ copy().updateCard }} <i class="bi bi-box-arrow-up-right" aria-hidden="true"></i>
                </a>
              } @else {
                <button type="button" class="button" [disabled]="busy()" (click)="updateCard()">
                  {{ copy().updateCard }} <i class="bi bi-box-arrow-up-right" aria-hidden="true"></i>
                </button>
              }
              @if (current.pending_payment) {
                <button type="button" class="button secondary" [disabled]="busy()" (click)="retryPayment()">{{ copy().retry }}</button>
              }
            </div>
          }
          @if (current.pending_payment || invoiceLink()) {
            <div class="payment-links" [class.payment-links-separated]="current.pending_payment">
              @if (invoiceLink(); as url) {
                <a class="payment-link" [href]="url" target="_blank" rel="noopener noreferrer"
                  [title]="copy().returnHelp" (click)="awaitingInvoiceReturn = true">
                  {{ copy().payInvoice }} <i class="bi bi-box-arrow-up-right" aria-hidden="true"></i>
                </a>
              }
              @if (current.pending_payment) {
                <button type="button" class="payment-link" [disabled]="busy()" (click)="refreshPayment()">
                  <i class="bi bi-arrow-clockwise" aria-hidden="true"></i> {{ copy().refreshPayment }}
                </button>
              }
            </div>
          }
        </section>
      }
    }

    <section class="capacity" [class.card]="standaloneCard()" [attr.aria-labelledby]="'capacity-title-' + tenantId()">
      <h3 [id]="'capacity-title-' + tenantId()">{{ copy().title }}</h3>
      @if (summary(); as current) {
        <dl class="breakdown current-breakdown">
          @for (line of current.lines; track line.kind) {
            <div><dt>{{ copy()[line.kind] }} <span>{{ line.quantity }} × {{ money(line.unit_amount_minor, current.currency) }}</span></dt>
            <dd>{{ money(line.quantity * line.unit_amount_minor, current.currency) }}</dd></div>
          }
          <div class="subtotal"><dt>{{ copy().total }}</dt><dd>{{ money(current.recurring_subtotal_minor, current.currency) }} {{ current.billing_interval === 'month' ? copy().month : copy().year }}</dd></div>
        </dl>
        @if (current.billing_interval === 'year') { <p class="muted">{{ copy().annual }}</p> }
        @if (current.scheduled_reduction_at) {
          <div class="scheduled-change">
            <div role="status">
              <div class="reduction-date">
                <i class="bi bi-calendar-event" aria-hidden="true"></i>
                <span>{{ current.scheduled_plan ? reductionCopy().planChange : reductionCopy().scheduled }} <time [attr.datetime]="current.scheduled_reduction_at">{{ date(current.scheduled_reduction_at) }}</time></span>
              </div>
              <ul class="reduction-tags">
                @if (current.scheduled_seat_reduction) {
                  <li>{{ copy().seat }} <strong>−{{ current.scheduled_seat_reduction }}</strong></li>
                }
                @if (current.scheduled_document_reduction) {
                  <li>{{ copy().document }} <strong>−{{ current.scheduled_document_reduction }}</strong></li>
                }
              </ul>
            </div>
            @if (current.can_reduce) {
              <button type="button" class="button secondary" [disabled]="busy()" (click)="previewCancelReduction()">{{ current.scheduled_plan ? reductionCopy().cancelPlan : reductionCopy().undo }}</button>
            }
          </div>
        }
        @if (current.can_purchase || current.can_reduce || quote()) {
          <details [open]="opened()" (toggle)="opened.set($any($event.target).open)">
            <summary>{{ reductionCopy().manage }} <i class="bi bi-chevron-down" aria-hidden="true"></i></summary>
            @if (!quotedPlan() && !current.scheduled_plan) {
            <p class="muted">{{ reductionCopy().target }}</p>
            <form #capacityForm="ngForm" class="form quantities" (ngSubmit)="preview()">
              <label>{{ copy().seat }}<input type="number" name="seats" min="0" max="999" step="1" required [(ngModel)]="seats" (ngModelChange)="clearQuote()" /></label>
              <label>{{ copy().document }}<input type="number" name="documents" min="0" max="100000" step="1" required [(ngModel)]="documents" (ngModelChange)="clearQuote()" /></label>
              <button class="button secondary" [disabled]="busy() || capacityForm.invalid || !canQuote(current)">{{ copy().quote }}</button>
            </form>
            @if (quoteHelp(current); as help) {
              <p class="muted" aria-live="polite">{{ help }}</p>
            }
            }
            @if (quote(); as preview) {
              <div class="preview" aria-live="polite">
                @if (quotedPlan(); as plan) {
                  <p class="plan-change-title">
                    <strong>{{ planChangeTitle(plan) }}</strong>
                  </p>
                }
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
                @if (preview.effective_at && (quoteLine(preview, 'seat')?.quantity ?? 0) < units('seat')) {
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
                  @if (quotedPlan()) {
                    <button type="button" class="button secondary" [disabled]="busy()" (click)="clearQuote()">{{ i18n.text('cancel') }}</button>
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
    :host { display: grid; gap: 1rem; min-width: 0; container-type: inline-size; }
    .capacity:not(.card) { margin-top: 1rem; border-top: 1px solid #e6ecf3; padding-top: .85rem; }
    .capacity.card, .payment-card { padding: clamp(1rem, 2.2vw, 1.5rem); }
    .capacity h3 { font-size: 1rem; margin: 0 0 .75rem; letter-spacing: 0; }
    .capacity.card h3 { font-size: 1.15rem; }
    .capacity p { margin: .5rem 0 .75rem; }
    .payment-header { display: flex; align-items: center; gap: .75rem; }
    .payment-header h3 { margin: 0; font-size: 1.1rem; letter-spacing: 0; }
    .payment-icon { display: grid; place-items: center; flex: 0 0 2.5rem; height: 2.5rem; border-radius: .7rem; background: #eef3f9; color: #294767; font-size: 1.15rem; }
    .payment-status { margin: .2rem 0 0; color: #805115; font-size: .9rem; }
    .payment-error { color: #992a35; font-weight: 700; }
    .payment-help { margin: .85rem 0 .7rem; }
    .payment-primary, .payment-links { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem 1rem; }
    .payment-links { margin-top: .65rem; }
    .payment-links-separated { border-top: 1px solid #e6ecf3; padding-top: .6rem; margin-top: .9rem; }
    .payment-link { display: inline-flex; align-items: center; gap: .4rem; padding: .25rem 0; background: transparent; border: 0; color: #294767; font: inherit; font-size: .875rem; font-weight: 700; text-decoration: none; cursor: pointer; }
    .card-portal-link { color: #fff; text-decoration: none; }
    .payment-link:hover { text-decoration: underline; }
    .payment-link:disabled { cursor: not-allowed; opacity: .55; }
    .scheduled-change { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .7rem 1rem; margin-top: .85rem; padding: .85rem; border: 1px solid #f1dfae; border-radius: .65rem; background: #fffaf0; color: #663f0e; }
    .reduction-date { display: flex; align-items: baseline; gap: .45rem; font-size: .9rem; }
    .reduction-date time { font-weight: 750; }
    .reduction-tags { display: flex; flex-wrap: wrap; gap: .4rem; list-style: none; margin: .55rem 0 0; padding: 0; }
    .reduction-tags:empty { display: none; }
    .reduction-tags li { display: inline-flex; align-items: baseline; gap: .35rem; background: #ffedb0; border-radius: 999px; padding: .22rem .6rem; font-size: .85rem; }
    .reduction-tags strong { font-variant-numeric: tabular-nums; }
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
    .quantities { margin-top: .8rem; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto; align-items: end; gap: .6rem; }
    .preview { background: #f4f7fb; padding: .8rem; border-radius: .6rem; margin-top: .75rem; }
    .plan-change-title { font-size: 1rem; }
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
  readonly standaloneCard = input(false);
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
  readonly cardDeclined = signal(false);
  readonly cardPortalUrl = signal<string | null>(null);
  private readonly failedAttempt = signal(false);
  readonly paymentFailed = computed(() => !!this.summary()?.pending_payment &&
    (this.failedAttempt() || !!this.summary()?.payment_failed));
  private readonly confirmedInvoiceUrl = signal<string | null>(null);
  readonly invoiceLink = computed(() => this.summary()?.invoice_url ?? this.confirmedInvoiceUrl());
  awaitingInvoiceReturn = false;
  readonly quote = signal<Quote | null>(null);
  readonly quoteGroups = [
    { key: 'plan', kinds: ['plan'] },
    { key: 'extras', kinds: ['seat', 'document'] },
  ] as const;
  readonly quotedUpgrade = signal(false);
  readonly quotedPlan = signal<BusinessPlan | null>(null);
  readonly busy = signal(false);
  readonly opened = signal(false);
  readonly unavailable = signal(false);
  seats = 0;
  documents = 0;
  private quoteVersion = 0;
  private workspaceVersion = 0;

  constructor() {
    effect(() => {
      const id = this.tenantId();
      const workspaceVersion = ++this.workspaceVersion;
      this.summary.set(null);
      this.cardDeclined.set(false);
      this.cardPortalUrl.set(null);
      this.failedAttempt.set(false);
      this.confirmedInvoiceUrl.set(null);
      this.awaitingInvoiceReturn = false;
      this.unavailable.set(false);
      this.opened.set(false);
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
  private deltas() {
    return { seats: this.seats - this.units('seat'), documents: this.documents - this.units('document') };
  }

  canQuote(current: Capacity): boolean {
    if (!Number.isInteger(this.seats) || this.seats < 0 || this.seats > 999 ||
        !Number.isInteger(this.documents) || this.documents < 0 || this.documents > 100000) return false;
    const { seats, documents } = this.deltas();
    if (seats > 0 || documents > 0) return current.can_purchase && seats >= 0 && documents >= 0;
    return !!current.can_reduce && (seats < 0 || documents < 0) &&
      (-seats !== (current.scheduled_seat_reduction ?? 0) ||
        -documents !== (current.scheduled_document_reduction ?? 0));
  }

  quoteHelp(current: Capacity): string {
    const { seats, documents } = this.deltas();
    if (seats * documents < 0) return this.reductionCopy().mixed;
    if ((seats > 0 || documents > 0) && current.scheduled_reduction_at) return this.reductionCopy().locked;
    if (seats < 0 || documents < 0) return this.reductionCopy().notice;
    return '';
  }

  planChangeTitle(plan: BusinessPlan): string {
    const labels = plan === 'rubrica_team'
      ? { 'pt-BR': 'Troca para Equipe', en: 'Switch to Team', es: 'Cambio a Equipo', 'ja-JP': 'チームへの変更' }
      : { 'pt-BR': 'Troca para Profissional', en: 'Switch to Professional', es: 'Cambio a Profesional', 'ja-JP': 'プロフェッショナルへの変更' };
    return labels[this.i18n.locale()];
  }

  confirmationLabel(preview: Quote): string {
    if (this.quotedPlan()) return preview.effective_at ? this.reductionCopy().schedulePlan : this.reductionCopy().confirmPlan;
    if (preview.effective_at && this.summary()?.scheduled_plan) return this.reductionCopy().cancelPlan;
    if (preview.effective_at) {
      const reducesSeats = (this.quoteLine(preview, 'seat')?.quantity ?? 0) < this.units('seat');
      const reducesDocuments = (this.quoteLine(preview, 'document')?.quantity ?? 0) < this.units('document');
      return reducesSeats || reducesDocuments ? this.reductionCopy().confirm : this.reductionCopy().undo;
    }
    if (this.quotedUpgrade()) return this.copy().upgradeConfirm;
    return preview.estimated_proration_minor > 0 ? this.copy().confirm : this.reductionCopy().apply;
  }
  money(amount: number, currency: string): string {
    return new Intl.NumberFormat(this.i18n.locale(), { style: 'currency', currency }).format(amount / (currency === 'JPY' ? 1 : 100));
  }
  clearQuote(): void { this.quoteVersion++; this.quote.set(null); this.quotedPlan.set(null); }

  private isCurrentWorkspace(id: string, version: number): boolean {
    return !this.destroyRef.destroyed && this.workspaceVersion === version && this.tenantId() === id && this.stripeSubscription();
  }

  private async load(id: string, workspaceVersion: number): Promise<void> {
    try {
      const summary = await firstValueFrom(this.api.get<Capacity>(`/billing/tenants/${id}/capacity`));
      if (this.isCurrentWorkspace(id, workspaceVersion)) {
        this.summary.set(summary);
        this.seats = this.units('seat');
        this.documents = this.units('document');
      }
    } catch {
      if (this.isCurrentWorkspace(id, workspaceVersion)) this.unavailable.set(true);
    }
  }

  preview(): Promise<void> {
    const current = this.summary();
    if (!current || !this.canQuote(current)) return Promise.resolve();
    const { seats, documents } = this.deltas();
    return seats < 0 || documents < 0
      ? this.requestQuote({ seats: Math.abs(seats), documents: Math.abs(documents), reduce: true })
      : this.requestQuote({ seats, documents, upgrade_to_team: false });
  }

  previewCancelReduction(): Promise<void> {
    this.seats = this.units('seat');
    this.documents = this.units('document');
    this.opened.set(true);
    return this.requestQuote({ seats: 0, documents: 0, reduce: true });
  }

  private async requestQuote(request: { seats: number; documents: number; upgrade_to_team?: boolean; reduce?: boolean; target_plan?: BusinessPlan }): Promise<void> {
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
        this.quotedPlan.set(request.target_plan ?? null);
      }
    } catch (error) {
      if (this.isCurrentWorkspace(id, workspaceVersion) && version === this.quoteVersion) await this.feedback.error(error);
    } finally { this.busy.set(false); }
  }

  previewPlanChange(target: BusinessPlan): Promise<void> {
    this.opened.set(true);
    this.host.nativeElement.scrollIntoView({ block: 'nearest' });
    return this.requestQuote({ seats: 0, documents: 0, target_plan: target });
  }

  previewTeam(includeDocuments = false): Promise<void> {
    this.opened.set(true);
    this.host.nativeElement.scrollIntoView({ block: "nearest" });
    return this.requestQuote({ seats: 0, documents: includeDocuments ? Math.max(0, this.deltas().documents) : 0, upgrade_to_team: true });
  }

  onWindowFocus(): void {
    if (this.awaitingInvoiceReturn) void this.refreshPayment();
  }

  async refreshPayment(): Promise<void> {
    if (this.busy()) return;
    const id = this.tenantId();
    const workspaceVersion = this.workspaceVersion;
    this.awaitingInvoiceReturn = false;
    this.busy.set(true);
    try {
      await this.load(id, workspaceVersion);
      if (this.isCurrentWorkspace(id, workspaceVersion)) this.changed.emit();
    } finally {
      this.busy.set(false);
    }
  }

  async updateCard(): Promise<void> {
    if (this.busy()) return;
    const id = this.tenantId();
    const version = this.workspaceVersion;
    const tab = window.open('about:blank', '_blank');
    if (tab) tab.opener = null;
    this.busy.set(true);
    try {
      const portal = await firstValueFrom(this.api.post<{ portal_url: string }>(
        `/billing/tenants/${id}/subscription-management?update_card=true`, {},
      ));
      if (!this.isCurrentWorkspace(id, version)) {
        tab?.close();
        return;
      }
      if (tab && !tab.closed) {
        tab.location.replace(portal.portal_url);
        this.awaitingInvoiceReturn = true;
      } else {
        this.cardPortalUrl.set(portal.portal_url);
      }
    } catch (error) {
      tab?.close();
      if (this.isCurrentWorkspace(id, version)) await this.feedback.error(error);
    } finally {
      this.busy.set(false);
    }
  }

  retryPayment(): Promise<void> {
    return this.submitCapacityChange('retry-payment', {});
  }

  async confirm(): Promise<void> {
    const quote = this.quote();
    if (!quote) return;
    await this.submitCapacityChange('confirm', { token: quote.token });
  }

  private async submitCapacityChange(action: 'confirm' | 'retry-payment', input: { token?: string }): Promise<void> {
    if (this.busy()) return;
    const id = this.tenantId();
    const workspaceVersion = this.workspaceVersion;
    this.busy.set(true);
    try {
      const result = await firstValueFrom(this.api.post<CapacityChange>(
        `/billing/tenants/${id}/capacity/${action}`, input,
      ));
      if (!this.isCurrentWorkspace(id, workspaceVersion)) return;
      this.cardDeclined.set(false);
      this.failedAttempt.set(!!result.payment_failed);
      this.clearQuote();
      this.opened.set(false);
      this.confirmedInvoiceUrl.set(result.status === 'scheduled' ? null : result.invoice_url ?? null);
      await this.load(id, workspaceVersion);
      if (this.isCurrentWorkspace(id, workspaceVersion)) this.changed.emit();
    } catch (error) {
      if (!this.isCurrentWorkspace(id, workspaceVersion)) return;
      if (typeof error === 'object' && error !== null && 'status' in error && error.status === 402) {
        this.cardDeclined.set(true);
      } else {
        await this.feedback.error(error);
      }
    } finally { this.busy.set(false); }
  }
}
