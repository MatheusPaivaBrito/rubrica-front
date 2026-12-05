import { expect, test, type Page } from '@playwright/test';

const branch = {
  id: 'branch-id', slug: 'filial', name: 'Filial de teste', kind: 'business', role: 'admin', currency: 'BRL',
};
const other = { ...branch, id: 'other-id', slug: 'outra', name: 'Outra filial' };
const activeBranches = [
  { id: 'review-a', business_tenant_id: 'workspace-a', legal_name: 'Filial A', cnpj_masked: '••.•••.•••/••••-10' },
  { id: 'review-b', business_tenant_id: 'workspace-b', legal_name: 'Filial B', cnpj_masked: '••.•••.•••/••••-20' },
].map(workspace => ({ ...workspace, status: 'approved', workspace_active: true }));

async function mockBilling(
  page: Page, subscribed = true, capacity = false,
  options: { seeded?: boolean; personal?: boolean; extras?: boolean; branches?: boolean; team?: boolean; invoice?: "paid" | "pending" | "failed" } = {},
) {
  const reads: string[] = [];
  const syncs: string[] = [];
  const purchases: unknown[] = [];
  const quotes: unknown[] = [];
  const checkouts: unknown[] = [];
  const capacityWrites: string[] = [];
  let cardUpdateRequested = false;
  let team = !!options.team;
  const invoiceReads: string[] = [];
  const capacityReads: string[] = [];
  let paymentPending = false;
  const invoiceUrl = "https://invoice.stripe.com/fixture-capacity";
  const draft = new Map<string, { seats: number; documents: number; reduce?: boolean; target_plan?: string }>();
  const scheduled = new Map<string, { seats: number; documents: number }>();
  const renewal = '2027-01-03T17:30:00Z';
  await page.route('**/*', async route => {
    const path = new URL(route.request().url()).pathname;
    const json = (body: unknown) => route.fulfill({ json: body });
    if (path === '/auth/refresh') return json({ access_token: 'synthetic-billing-token' });
    if (path === '/access-control/context') return json({
      version: 2, subject: 'admin@example.test', account_public_slug: 'conta', preferred_locale: 'pt-BR',
      mfa_enabled: true, mfa_setup_required: false, roles: ['administrator'],
      permission_keys: ['documents:read', 'documents:write'],
    });
    if (path === '/tenants') return json([other, options.personal ? { ...branch, kind: 'personal' } : branch]);
    if (path.endsWith('/business-upgrade-review')) return json(null);
    if (path === '/billing/tenants/branch-id/checkout') {
      checkouts.push(route.request().postDataJSON());
      return json({ checkout_url: 'https://checkout.stripe.com/pay/fixture' });
    }
    if (path.endsWith('/team')) return json({
      members: [], requires_selection: false, can_request_branch: capacity, can_manage: true, organization_root: true,
    });
    if (path.endsWith('/plan-prices')) return json(capacity
      ? [{ product_code: 'rubrica_branch', billing_interval: 'month', currency: 'BRL', unit_amount: 4990 }] : []);
    if (path === '/tenants/branch-id/branches') return json(options.branches ? activeBranches : [
      { id: 'approved', legal_name: 'Filial aprovada', cnpj_masked: '••.•••.•••/••••-81', status: 'approved' },
    ]);
    if (path === '/billing/tenants/branch-id/subscription-management') {
      cardUpdateRequested = new URL(route.request().url()).searchParams.get('update_card') === 'true';
      return json({ portal_url: 'https://billing.stripe.com/fixture-update-card' });
    }
    const invoices = path.match(/^\/billing\/tenants\/([^/]+)\/payments$/);
    if (invoices) {
      const [, id] = invoices;
      invoiceReads.push(id);
      const amount = id === 'workspace-b' ? 8450 : 4990;
      return json([{
        id: `invoice-${id}`, status: 'paid', currency: 'BRL', amount_due_minor: amount, amount_paid_minor: amount,
        created_at: '2026-12-03T17:30:00Z', paid_at: '2026-12-03T17:31:00Z',
      }]);
    }
    const capacityPath = path.match(/^\/billing\/tenants\/([^/]+)\/capacity(?:\/[\w-]+)?$/);
    if (capacityPath) {
      const [, id] = capacityPath;
      const reduction = scheduled.get(id);
      const plan = { kind: 'plan', quantity: 1, unit_amount_minor: id === 'branch-id' ? (team ? 14990 : 6990) : 4990 };
      const seat = { kind: 'seat', quantity: 2, unit_amount_minor: 1490 };
      const documents = { kind: 'document', quantity: 20, unit_amount_minor: 30 };
      const base = { currency: 'BRL', billing_interval: 'month',
        lines: options.extras ? [plan, seat, documents] : [plan],
        recurring_subtotal_minor: plan.unit_amount_minor + (options.extras ? 3580 : 0),
        can_purchase: !reduction && !paymentPending, can_reduce: !!options.extras, pending_payment: paymentPending,
        invoice_url: paymentPending ? invoiceUrl : null, payment_failed: paymentPending && options.invoice === "failed",
        scheduled_reduction_at: reduction ? renewal : null,
        scheduled_seat_reduction: reduction?.seats ?? 0, scheduled_document_reduction: reduction?.documents ?? 0,
      };
      if (path.endsWith('/retry-payment')) {
        capacityWrites.push(path);
        if (!cardUpdateRequested) return route.fulfill({ status: 402, json: { code: 'capacity_card_declined' } });
        paymentPending = false;
        return json({ status: 'applied', invoice_url: invoiceUrl });
      }
      if (path.endsWith('/quote')) {
        const body = route.request().postDataJSON();
        quotes.push(body);
        capacityWrites.push(path);
        draft.set(id, body);
        if (body.target_plan === 'rubrica_intermediate') {
          return json({ ...base, lines: [{ ...plan, unit_amount_minor: 6990 }, seat, documents],
            token: 'signed-plan-change', estimated_proration_minor: 0, recurring_subtotal_minor: 10570,
            contracted_seats: 5, documents_limit: 100, team_alternative_subtotal_minor: null });
        }
        if (body.reduce) {
          const future = [{ ...documents, quantity: documents.quantity - body.documents }, plan,
            { ...seat, quantity: seat.quantity - body.seats }].filter(line => line.quantity > 0);
          return json({ ...base, lines: future, token: 'signed-reduction', effective_at: renewal,
            estimated_proration_minor: 0, contracted_seats: 5 - body.seats, documents_limit: 100 - body.documents,
            recurring_subtotal_minor: future.reduce((total, line) => total + line.quantity * line.unit_amount_minor, 0),
            team_alternative_subtotal_minor: null });
        }
        return json({ ...base, token: 'signed-quote', estimated_proration_minor: 299, recurring_subtotal_minor: 7590,
          contracted_seats: 3, documents_limit: 100, team_alternative_subtotal_minor: null });
      }
      if (path.endsWith('/confirm')) {
        purchases.push(route.request().postDataJSON());
        capacityWrites.push(path);
        const selection = draft.get(id);
        if (selection?.reduce && (selection.seats || selection.documents)) {
          scheduled.set(id, selection);
          return json({ status: 'scheduled' });
        }
        if (selection?.reduce) scheduled.delete(id);
        if (selection?.target_plan) team = selection.target_plan === "rubrica_team";
        paymentPending = options.invoice === "pending" || options.invoice === "failed";
        return json({ status: paymentPending ? "pending_payment" : "applied", invoice_url: options.invoice ? invoiceUrl : null, payment_failed: options.invoice === "failed" });
      }
      capacityReads.push(id);
      return json(base);
    }
    const match = path.match(/^\/billing\/tenants\/([^/]+)\/account(\/sync)?$/);
    if (!match) return route.continue();

    const [, id, sync] = match;
    (sync ? syncs : reads).push(id);
    return json({
      id: `account-${id}`, tenant_id: id, status: subscribed ? 'active' : 'not_configured',
      current_product_code: subscribed ? (sync || options.seeded || team ? 'rubrica_team' : capacity ? 'rubrica_intermediate' : 'rubrica_base') : null,
      provider: capacity ? 'stripe' : options.seeded ? 'fake' : null,
      can_activate_test_subscription: !!options.seeded,
      provider_customer_id: subscribed && !options.seeded ? 'cus_example' : null,
      provider_subscription_id: subscribed && !options.seeded ? 'sub_example' : null,
      signatures_used: 0, signatures_remaining: 5, free_signatures_limit: 5,
      files_limit: subscribed ? (sync ? 220 : 20) : null, files_uploaded_in_period: 0,
    });
  });
  return { reads, syncs, purchases, quotes, checkouts, capacityWrites, invoiceReads, capacityReads, markInvoicePaid: () => { paymentPending = false; } };
}

test('retorno do Stripe sincroniza uma vez e somente a filial indicada', async ({ page }) => {
  const { reads, syncs } = await mockBilling(page);
  await page.goto('/plan?tenant=branch-id&billing=updated');

  await page.getByRole('dialog').getByRole('button', { name: 'Entendi' }).click();
  await expect(page).toHaveURL(/\/t\/filial\/a\/conta\/plan$/);
  await expect(page.getByRole('heading', { name: 'Equipe', exact: true })).toBeVisible();
  expect(reads).toEqual([branch.id]);
  expect(syncs).toEqual([branch.id]);
});

test('assinante pode abrir e recolher a troca de plano', async ({ page }) => {
  await mockBilling(page);
  await page.goto('/plan?tenant=branch-id');

  const toggle = page.getByText('Trocar plano', { exact: true });
  const frequency = page.getByRole('group', { name: 'Frequência de cobrança' });
  await expect(toggle).toBeVisible();
  await expect(frequency).toBeHidden();
  await toggle.click();
  await expect(frequency).toBeVisible();
  await toggle.click();
  await expect(frequency).toBeHidden();
});

test('planos ficam visíveis na primeira assinatura', async ({ page }) => {
  await mockBilling(page, false);
  await page.goto('/plan?tenant=branch-id');

  await expect(page.getByText('Planos disponíveis', { exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Frequência de cobrança' })).toBeVisible();
});

test('retorno do Stripe para uma filial inacessível não sincroniza a filial padrão', async ({ page }) => {
  const { reads, syncs } = await mockBilling(page);
  await page.goto('/plan?tenant=removed-id&billing=updated');

  await expect(page).toHaveURL(/\/t\/outra\/a\/conta\/plan$/);
  await expect(page.getByRole('heading', { name: 'Essencial', exact: true })).toBeVisible();
  expect(reads).toEqual([other.id]);
  expect(syncs).toEqual([]);
});


test('admin cota somente documentos antes de confirmar e vê o preço da filial', async ({ page }) => {
  const { purchases, quotes } = await mockBilling(page, true, true);
  await page.goto('/plan?tenant=branch-id');

  const summary = page.locator('.billing-summary');
  const extras = page.locator('.capacity-panel');
  await expect(summary.getByRole('button', { name: 'Gerenciar ou cancelar assinatura' })).toBeVisible();
  await expect(extras.getByText('Subtotal da assinatura')).toBeVisible();
  await expect(page.locator('app-billing-payments.billing-tool').getByText('Histórico de faturas')).toBeVisible();
  await expect.poll(() => page.locator('.billing-container').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.getByText('Gerenciar adicionais', { exact: true }).click();
  await expect(page.getByRole('spinbutton', { name: 'Assentos extras' })).toHaveValue('0');
  await expect(page.getByRole('spinbutton', { name: 'Documentos extras' })).toHaveValue('0');
  await page.getByRole('spinbutton', { name: 'Documentos extras' }).fill('20');
  await page.getByRole('button', { name: 'Ver cotação' }).click();
  await expect(page.getByText('Cobrança estimada agora')).toBeVisible();
  expect(quotes).toEqual([{ seats: 0, documents: 20, upgrade_to_team: false }]);
  expect(purchases).toEqual([]);
  await page.getByRole('button', { name: 'Confirmar cobrança agora' }).click();
  await expect.poll(() => purchases).toEqual([{ token: 'signed-quote' }]);

  const approved = page.getByRole('listitem').filter({ hasText: 'Filial aprovada' });
  await expect(approved.getByText(/49,90.*mês/)).toBeVisible();
  await expect(approved.getByRole('button', { name: 'Contratar no Stripe' })).toBeVisible();
  await page.getByText('Criar filial', { exact: true }).click();
  await expect(page.getByText(/49,90.*mês por filial/)).toBeVisible();
});


test('abre a fatura dos adicionais em outra aba e mantém o painel do Rúbrica', async ({ page, context }) => {
  await mockBilling(page, true, true, { invoice: "paid" });
  await context.route('https://invoice.stripe.com/fixture-capacity', route => route.fulfill({ body: 'Fatura Stripe de teste' }));
  await page.goto('/plan?tenant=branch-id');
  await page.getByText('Gerenciar adicionais', { exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Assentos extras' }).fill('1');
  await page.getByRole('button', { name: 'Ver cotação' }).click();
  await page.getByRole('button', { name: 'Confirmar cobrança agora' }).click();
  const rubricaUrl = page.url();
  const invoiceTab = context.waitForEvent('page');
  await page.getByRole('region', { name: 'Pagamento dos adicionais' }).getByRole('link', { name: 'Abrir fatura no Stripe' }).click();
  const invoice = await invoiceTab;
  await expect(invoice).toHaveURL('https://invoice.stripe.com/fixture-capacity');
  await invoice.close();
  await expect(page).toHaveURL(rubricaUrl);
  await expect(page.getByRole('link', { name: 'Abrir fatura no Stripe' })).toBeVisible();
});


test('atualiza uma fatura pendente ao voltar do Stripe', async ({ page, context }) => {
  const { capacityReads, markInvoicePaid } = await mockBilling(page, true, true, { invoice: "pending" });
  await context.route('https://invoice.stripe.com/fixture-capacity', route => route.fulfill({ body: 'Fatura Stripe de teste' }));
  await page.goto('/plan?tenant=branch-id');
  await page.getByText('Gerenciar adicionais', { exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Assentos extras' }).fill('1');
  await page.getByRole('button', { name: 'Ver cotação' }).click();
  await page.getByRole('button', { name: 'Confirmar cobrança agora' }).click();
  await expect(page.getByText('Aguardando confirmação do pagamento.')).toBeVisible();

  const invoiceTab = context.waitForEvent('page');
  await page.getByRole('link', { name: 'Abrir fatura no Stripe' }).click();
  const invoice = await invoiceTab;
  await expect(invoice).toHaveURL('https://invoice.stripe.com/fixture-capacity');
  const priorReads = capacityReads.length;
  markInvoicePaid();
  await invoice.close();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(() => capacityReads.length).toBeGreaterThan(priorReads);
  await expect(page.getByText('Aguardando confirmação do pagamento.')).toHaveCount(0);
});

test('permite trocar o cartão e pagar a mesma fatura pendente', async ({ page, context }) => {
  const { capacityWrites } = await mockBilling(page, true, true, { invoice: "failed" });
  await context.route('https://billing.stripe.com/fixture-update-card', route => route.fulfill({ body: 'Portal Stripe de teste' }));
  await page.goto('/plan?tenant=branch-id');
  await page.getByText('Gerenciar adicionais', { exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Assentos extras' }).fill('1');
  await page.getByRole('button', { name: 'Ver cotação' }).click();
  await page.getByRole('button', { name: 'Confirmar cobrança agora' }).click();
  const payment = page.getByRole('region', { name: 'Pagamento dos adicionais' });
  await expect(payment.getByRole('alert')).toHaveText('Não foi possível cobrar os adicionais');
  await expect(payment.getByText(/Os extras continuam pendentes/)).toBeVisible();
  const returnUrl = page.url();
  const portalTab = context.waitForEvent('page');
  await payment.getByRole('button', { name: 'Atualizar cartão' }).click();
  const cardPortal = await portalTab;
  await expect(cardPortal).toHaveURL('https://billing.stripe.com/fixture-update-card');
  await cardPortal.close();
  await expect(page).toHaveURL(returnUrl);
  await expect(payment.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Tentar pagar a fatura' }).click();
  await expect(page.getByRole('button', { name: 'Tentar pagar a fatura' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Abrir fatura no Stripe' })).toBeVisible();
  await expect(payment.getByRole('alert')).toHaveCount(0);
  expect(capacityWrites).toEqual([
    '/billing/tenants/branch-id/capacity/quote',
    '/billing/tenants/branch-id/capacity/confirm',
    '/billing/tenants/branch-id/capacity/retry-payment',
  ]);
});

test('oferece link para trocar o cartão quando o navegador bloqueia a abertura da aba', async ({ page }) => {
  await mockBilling(page, true, true, { invoice: "failed" });
  await page.goto('/plan?tenant=branch-id');
  await page.getByText('Gerenciar adicionais', { exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Assentos extras' }).fill('1');
  await page.getByRole('button', { name: 'Ver cotação' }).click();
  await page.getByRole('button', { name: 'Confirmar cobrança agora' }).click();
  const currentUrl = page.url();
  await page.evaluate(() => { window.open = () => null; });
  await page.getByRole('button', { name: 'Atualizar cartão' }).click();
  const fallback = page.getByRole('link', { name: 'Atualizar cartão' });
  await expect(fallback).toHaveAttribute('href', 'https://billing.stripe.com/fixture-update-card');
  await expect(fallback).toHaveAttribute('target', '_blank');
  await expect(page).toHaveURL(currentUrl);
});

test('muda de Equipe para Profissional sem perder os adicionais mensais', async ({ page }) => {
  const { quotes, purchases } = await mockBilling(page, true, true, { extras: true, team: true });
  await page.goto('/plan?tenant=branch-id');
  await page.getByText('Trocar plano', { exact: true }).click();
  await page.getByRole('button', { name: 'Anual', exact: true }).click();
  await expect(page.getByText(/Os adicionais são mensais/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirmar troca no Stripe' })).toBeDisabled();
  await page.getByRole('button', { name: 'Mensal', exact: true }).click();
  await page.getByRole('button', { name: 'Ver cotação da troca' }).click();

  const preview = page.locator('.preview');
  await expect(preview.getByText('Troca para Profissional')).toBeVisible();
  await expect(preview.getByText('Assentos extras')).toBeVisible();
  await expect(preview.getByText('Documentos extras')).toBeVisible();
  await expect(preview.locator('.quote-total')).toContainText(/105,70/);
  expect(quotes).toEqual([{ seats: 0, documents: 0, target_plan: 'rubrica_intermediate' }]);
  await preview.getByRole('button', { name: 'Confirmar troca de plano' }).click();
  await expect(page.locator('.billing-summary').getByRole('heading', { name: 'Profissional' })).toBeVisible();
  expect(purchases).toEqual([{ token: 'signed-plan-change' }]);
});

test('workspace de seed mostra os adicionais e permite contratar o mesmo plano mensal no Stripe', async ({ page }) => {
  const { checkouts, quotes } = await mockBilling(page, true, false, { seeded: true });
  await page.goto('/plan?tenant=branch-id');

  await expect(page.getByRole('heading', { name: 'Assentos e documentos extras' })).toBeVisible();
  await expect(page.getByText(/Ative uma assinatura mensal deste workspace/)).toBeVisible();
  await page.getByRole('button', { name: 'Ativar assinatura de teste' }).click();
  await expect.poll(() => checkouts).toEqual([{ product_code: 'rubrica_team', billing_interval: 'month' }]);
  await expect(page.getByText('Finalize sua assinatura')).toBeVisible();
  expect(quotes).toEqual([]);
});

test('plano empresarial explica a criação de outro workspace a partir do pessoal', async ({ page }) => {
  const { checkouts } = await mockBilling(page, false, false, { personal: true });
  await page.goto('/plan?tenant=branch-id');

  await page.getByRole('button', { name: /^Profissional/ }).click();
  await expect(page.getByRole('heading', { name: 'Novo workspace empresarial' })).toBeVisible();
  await expect(page.getByText(/Seu workspace pessoal e seus arquivos continuam disponíveis/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Contratar workspace empresarial' })).toBeDisabled();
  expect(checkouts).toEqual([]);
});

test('cotação de redução de extras separa plano, adicionais e total mensal', async ({ page }) => {
  const { quotes, purchases } = await mockBilling(page, true, true, { extras: true });
  await page.goto('/plan?tenant=branch-id');

  await page.getByText('Gerenciar adicionais', { exact: true }).click();
  await expect(page.getByRole('spinbutton', { name: 'Assentos extras' })).toHaveValue('2');
  await page.getByRole('spinbutton', { name: 'Assentos extras' }).fill('1');
  await page.getByRole('button', { name: 'Ver cotação' }).click();
  const preview = page.locator('.preview');
  await expect(preview.getByRole('heading', { level: 4 })).toHaveText(['Plano', 'Extras', 'Cobrança e franquia']);
  await expect(preview.locator('.quote-group').first()).toContainText('Plano base');
  await expect(preview.locator('.quote-group').nth(1)).toContainText('Assentos extras');
  await expect(preview.locator('.quote-group').nth(1)).toContainText('Documentos extras');
  await expect(preview.locator('.quote-group').last()).toContainText('Data da mudança');
  await expect(preview.locator('.quote-total')).toContainText(/Total mensal dos itens\s*R\$\s*90,80\s*\/ mês/);
  expect(await preview.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(
    await preview.evaluate(element => element.clientWidth),
  );
  expect(quotes).toEqual([{ seats: 1, documents: 0, reduce: true }]);
  expect(purchases).toEqual([]);

  await preview.getByRole('button', { name: 'Confirmar redução' }).click();
  const scheduled = page.locator('.scheduled-change');
  await expect(scheduled.getByText(/Redução agendada para/)).toBeVisible();
  await expect(scheduled.locator('time')).toHaveAttribute('datetime', '2027-01-03T17:30:00Z');
  await expect(scheduled.getByRole('listitem')).toHaveText('Assentos extras −1');
  await expect(page.getByText(/105,70.*mês/)).toBeVisible();

  await page.getByRole('button', { name: 'Cancelar redução', exact: true }).click();
  await preview.getByRole('button', { name: 'Cancelar redução', exact: true }).click();
  await expect(page.getByText(/Redução agendada para/)).toHaveCount(0);
  expect(quotes.at(-1)).toEqual({ seats: 0, documents: 0, reduce: true });
  expect(purchases).toEqual([{ token: 'signed-reduction' }, { token: 'signed-reduction' }]);
});

test('cotação sem extras mantém a seção e o total do plano', async ({ page }) => {
  await mockBilling(page, true, true, { extras: true });
  await page.goto('/plan?tenant=branch-id');

  await page.getByText('Gerenciar adicionais', { exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Assentos extras' }).fill('0');
  await page.getByRole('spinbutton', { name: 'Documentos extras' }).fill('0');
  await page.getByRole('button', { name: 'Ver cotação' }).click();

  const preview = page.locator('.preview');
  await expect(preview.getByText('Sem extras na nova composição.')).toBeVisible();
  await expect(preview.locator('.quote-total')).toContainText(/69,90/);
  await expect(preview.locator('.quote-group').last()).toContainText(/Total de assentos\s*3/);
  await expect(preview.locator('.quote-group').last()).toContainText(/Franquia de documentos\s*80/);
});

test('cobrança por filial separa os históricos e restringe a compra à unidade selecionada', async ({ page }) => {
  const { invoiceReads, capacityWrites, quotes } = await mockBilling(page, true, true, { branches: true });
  await page.goto('/plan?tenant=branch-id');

  const workspaceA = page.getByRole('listitem').filter({ has: page.getByText('Filial A', { exact: true }) });
  const workspaceB = page.getByRole('listitem').filter({ has: page.getByText('Filial B', { exact: true }) });
  await workspaceA.getByRole('button', { name: 'Cobrança e adicionais' }).click();
  await workspaceA.getByText('Histórico de faturas').click();
  await expect(workspaceA.locator('app-billing-payments').getByText(/49,90/)).toBeVisible();
  expect(invoiceReads).toEqual(['workspace-a']);

  await workspaceA.getByText('Gerenciar adicionais', { exact: true }).click();
  await workspaceA.getByRole('spinbutton', { name: 'Assentos extras' }).fill('1');
  await workspaceA.getByRole('button', { name: 'Ver cotação' }).click();
  await workspaceA.getByRole('button', { name: 'Confirmar cobrança agora' }).click();
  await expect.poll(() => capacityWrites).toEqual(['/billing/tenants/workspace-a/capacity/quote', '/billing/tenants/workspace-a/capacity/confirm']);
  expect(quotes).toEqual([{ seats: 1, documents: 0, upgrade_to_team: false }]);

  await workspaceB.getByRole('button', { name: 'Cobrança e adicionais' }).click();
  await expect(workspaceA.getByText('Histórico de faturas')).toHaveCount(0);
  await workspaceB.getByText('Histórico de faturas').click();
  await expect(workspaceB.getByText(/84,50/)).toBeVisible();
  expect(new Set(invoiceReads)).toEqual(new Set(['workspace-a', 'workspace-b']));
});
