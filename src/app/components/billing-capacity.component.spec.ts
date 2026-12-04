import { TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';

import { ApiService } from '../core/api.service';
import { FeedbackService } from '../core/feedback.service';
import { I18nService } from '../core/i18n.service';
import { BillingCapacityComponent } from './billing-capacity.component';

const summary = {
  currency: 'BRL', billing_interval: 'month', recurring_subtotal_minor: 10570, pending_payment: false,
  can_purchase: true, can_reduce: true, lines: [
    { kind: 'plan', quantity: 1, unit_amount_minor: 6990 },
    { kind: 'seat', quantity: 2, unit_amount_minor: 1490 },
    { kind: 'document', quantity: 20, unit_amount_minor: 30 },
  ],
};
const quote = {
  ...summary, token: 'fixture-quote', estimated_proration_minor: 0, contracted_seats: 4,
  documents_limit: 100, team_alternative_subtotal_minor: null, effective_at: '2027-01-03T17:30:00Z',
  recurring_subtotal_minor: 9080, lines: [summary.lines[2], summary.lines[0], { ...summary.lines[1], quantity: 1 }],
};

describe('Capacity quote', () => {
  const api = { get: vi.fn(), post: vi.fn() };
  const feedback = { error: vi.fn() };
  let locale: string;

  beforeEach(() => {
    locale = 'pt-BR';
    api.get.mockReset().mockReturnValue(of(summary));
    api.post.mockReset();
    feedback.error.mockReset();
    TestBed.configureTestingModule({
      imports: [BillingCapacityComponent],
      providers: [
        { provide: ApiService, useValue: api },
        { provide: FeedbackService, useValue: feedback },
        { provide: I18nService, useValue: { locale: () => locale, text: () => 'Carregando' } },
      ],
    });
  });

  function create() {
    const fixture = TestBed.createComponent(BillingCapacityComponent);
    fixture.componentRef.setInput('tenantId', 'branch-a');
    fixture.componentRef.setInput('stripeSubscription', true);
    fixture.detectChanges();
    return fixture;
  }

  it.each([
    ['pt-BR', 'Plano', 'Extras', 'Cobrança e franquia', 'Total mensal dos itens'],
    ['en', 'Plan', 'Add-ons', 'Billing and allowance', 'Monthly item total'],
    ['es', 'Plan', 'Complementos', 'Facturación y cuota', 'Total mensual de los conceptos'],
    ['ja-JP', 'プラン', '追加分', '請求と利用枠', '月額料金の合計'],
  ])('groups the quote and shows the total once in %s', async (language, plan, extras, terms, total) => {
    locale = language;
    const fixture = create();
    await fixture.whenStable();
    const component = fixture.componentInstance;
    api.post.mockReturnValue(of(quote));
    component.opened.set(true);
    component.seats = 1;
    await component.preview();
    fixture.detectChanges();

    const preview: HTMLElement = fixture.nativeElement.querySelector('.preview');
    expect(Array.from(preview.querySelectorAll('h4'), heading => heading.textContent?.trim())).toEqual([plan, extras, terms]);
    const rows = Array.from(preview.querySelectorAll('.quote-group:nth-child(2) dd'), line => line.textContent?.trim());
    expect(rows).toEqual([component.money(1490, 'BRL'), component.money(600, 'BRL')]);
    const footer = preview.querySelector('.quote-total');
    expect(footer?.querySelector('dt')?.textContent).toBe(total);
    expect(footer?.querySelector('dd')?.textContent).toContain(component.money(9080, 'BRL'));
    expect(preview.querySelectorAll('.quote-total')).toHaveLength(1);
    expect(api.post).toHaveBeenCalledExactlyOnceWith('/billing/tenants/branch-a/capacity/quote', {
      seats: 1, documents: 0, reduce: true,
    });
  });

  it.each([
    [5, 20, { seats: 5, documents: 0, reduce: true }],
    [15, 20, { seats: 5, documents: 0, upgrade_to_team: false }],
    [10, 25, { seats: 0, documents: 5, upgrade_to_team: false }],
    [10, 20, null],
    [5, 25, null],
    [10.5, 20, null],
  ])('translates desired totals of %s seats and %s documents', async (seats, documents, expected) => {
    api.get.mockReturnValue(of({ ...summary, lines: [summary.lines[0], { ...summary.lines[1], quantity: 10 }, summary.lines[2]] }));
    api.post.mockReturnValue(of(quote));
    const fixture = create();
    await fixture.whenStable();
    const component = fixture.componentInstance;
    expect([component.seats, component.documents]).toEqual([10, 20]);

    component.seats = seats;
    component.documents = documents;
    await component.preview();

    if (expected) {
      expect(api.post).toHaveBeenCalledExactlyOnceWith('/billing/tenants/branch-a/capacity/quote', expected);
    } else {
      expect(api.post).not.toHaveBeenCalled();
    }
  });

  it('discards an earlier quote after the removal quantities are edited', async () => {
    const pending = new Subject<unknown>();
    api.post.mockReturnValue(pending);
    const fixture = create();
    await fixture.whenStable();
    const component = fixture.componentInstance;
    component.seats = 1;
    const request = component.preview();
    component.seats = 0;
    component.clearQuote();
    pending.next(quote);
    await request;

    expect(component.quote()).toBeNull();
    await component.confirm();
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('keeps the latest capacity when revisiting a branch during a delayed load', async () => {
    const first = new Subject();
    const latest = new Subject();
    api.get.mockReturnValueOnce(first).mockReturnValueOnce(of(summary)).mockReturnValueOnce(latest);
    const fixture = create();
    fixture.componentRef.setInput('tenantId', 'branch-b');
    fixture.detectChanges();
    fixture.componentRef.setInput('tenantId', 'branch-a');
    fixture.detectChanges();

    latest.next({ ...summary, recurring_subtotal_minor: 9080 });
    await fixture.whenStable();
    first.next(summary);
    await fixture.whenStable();
    expect(fixture.componentInstance.summary()?.recurring_subtotal_minor).toBe(9080);
  });

  it('does not reload an unmounted branch after receiving a purchase confirmation', async () => {
    const confirmation = new Subject();
    const fixture = create();
    await fixture.whenStable();
    const component = fixture.componentInstance;
    api.post.mockReturnValueOnce(of(quote)).mockReturnValueOnce(confirmation);
    component.seats = 3;
    await component.preview();
    const request = component.confirm();
    fixture.destroy();
    confirmation.next({ status: 'applied' });
    await request;

    expect(api.get).toHaveBeenCalledTimes(1);
    expect(feedback.error).not.toHaveBeenCalled();
  });
});
