import { expect, test, type Page } from '@playwright/test';

const branch = {
  id: 'branch-id', slug: 'filial', name: 'Filial de teste', kind: 'business', role: 'admin', currency: 'BRL',
};
const other = { ...branch, id: 'other-id', slug: 'outra', name: 'Outra filial' };

async function mockBilling(
  page: Page, subscribed = true, capacity = false, options: { seeded?: boolean; personal?: boolean } = {},
) {
  const reads: string[] = [];
  const syncs: string[] = [];
  const purchases: unknown[] = [];
  const quotes: unknown[] = [];
  const checkouts: unknown[] = [];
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
    if (path.endsWith('/team')) return json({ members: [], requires_selection: false, can_request_branch: capacity });
    if (path.endsWith('/plan-prices')) return json(capacity
      ? [{ product_code: 'rubrica_branch', billing_interval: 'month', currency: 'BRL', unit_amount: 4990 }] : []);
    if (path === '/tenants/branch-id/branches') return json([
      { id: 'approved', legal_name: 'Filial aprovada', cnpj_masked: '••.•••.•••/••••-81', status: 'approved' },
    ]);
    if (path.includes('/capacity')) {
      const base = { currency: 'BRL', billing_interval: 'month', lines: [{ kind: 'plan', quantity: 1, unit_amount_minor: 6990 }],
        recurring_subtotal_minor: 6990, can_purchase: true, pending_payment: false };
      if (path.endsWith('/quote')) {
        quotes.push(route.request().postDataJSON());
        return json({ ...base, token: 'signed-quote', estimated_proration_minor: 299, recurring_subtotal_minor: 7590,
          contracted_seats: 3, documents_limit: 100, team_alternative_subtotal_minor: null });
      }
      if (path.endsWith('/confirm')) {
        purchases.push(route.request().postDataJSON());
        return json({ status: 'applied' });
      }
      return json(base);
    }
    const match = path.match(/^\/billing\/tenants\/([^/]+)\/account(\/sync)?$/);
    if (!match) return route.continue();

    const [, id, sync] = match;
    (sync ? syncs : reads).push(id);
    return json({
      id: `account-${id}`, tenant_id: id, status: subscribed ? 'active' : 'not_configured',
      current_product_code: subscribed ? (sync || options.seeded ? 'rubrica_team' : capacity ? 'rubrica_intermediate' : 'rubrica_base') : null,
      provider: capacity ? 'stripe' : options.seeded ? 'fake' : null,
      can_activate_test_subscription: !!options.seeded,
      provider_customer_id: subscribed && !options.seeded ? 'cus_example' : null,
      provider_subscription_id: subscribed && !options.seeded ? 'sub_example' : null,
      signatures_used: 0, signatures_remaining: 5, free_signatures_limit: 5,
      files_limit: subscribed ? (sync ? 220 : 20) : null, files_uploaded_in_period: 0,
    });
  });
  return { reads, syncs, purchases, quotes, checkouts };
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

  await expect(page.getByText('Subtotal da assinatura')).toBeVisible();
  await page.getByText('Adicionar capacidade', { exact: true }).click();
  await expect(page.getByRole('spinbutton', { name: 'Assentos extras' })).toHaveValue('1');
  await expect(page.getByRole('spinbutton', { name: 'Documentos extras' })).toHaveValue('20');
  await page.getByRole('spinbutton', { name: 'Assentos extras' }).fill('0');
  await page.getByRole('button', { name: 'Ver cotação' }).click();
  await expect(page.getByText('Cobrança estimada agora')).toBeVisible();
  expect(quotes).toEqual([{ seats: 0, documents: 20, upgrade_to_team: false }]);
  expect(purchases).toEqual([]);
  await page.getByRole('button', { name: 'Confirmar compra' }).click();
  await expect.poll(() => purchases).toEqual([{ token: 'signed-quote' }]);

  await expect(page.getByText('Filial aprovada')).toBeVisible();
  await expect(page.getByText(/49,90.*mês/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Contratar no Stripe' })).toBeVisible();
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
