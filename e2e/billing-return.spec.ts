import { expect, test, type Page } from '@playwright/test';

const branch = {
  id: 'branch-id', slug: 'filial', name: 'Filial de teste', kind: 'business', role: 'admin', currency: 'BRL',
};
const other = { ...branch, id: 'other-id', slug: 'outra', name: 'Outra filial' };

async function mockBilling(page: Page) {
  const reads: string[] = [];
  const syncs: string[] = [];
  await page.route('**/*', async route => {
    const path = new URL(route.request().url()).pathname;
    const json = (body: unknown) => route.fulfill({ json: body });
    if (path === '/auth/refresh') return json({ access_token: 'synthetic-billing-token' });
    if (path === '/access-control/context') return json({
      version: 2, subject: 'admin@example.test', account_public_slug: 'conta', preferred_locale: 'pt-BR',
      mfa_enabled: true, mfa_setup_required: false, roles: ['administrator'],
      permission_keys: ['documents:read', 'documents:write'],
    });
    if (path === '/tenants') return json([other, branch]);
    if (path.endsWith('/team')) return json({ members: [], requires_selection: false });
    if (path.endsWith('/plan-prices')) return json([]);
    const match = path.match(/^\/billing\/tenants\/([^/]+)\/account(\/sync)?$/);
    if (!match) return route.continue();

    const [, id, sync] = match;
    (sync ? syncs : reads).push(id);
    return json({
      id: `account-${id}`, tenant_id: id, status: 'active',
      current_product_code: sync ? 'rubrica_team' : 'rubrica_base',
      provider_customer_id: 'cus_example', provider_subscription_id: 'sub_example',
      signatures_used: 0, signatures_remaining: 5, free_signatures_limit: 5,
      files_limit: sync ? 220 : 20, files_uploaded_in_period: 0,
    });
  });
  return { reads, syncs };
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

test('retorno do Stripe para uma filial inacessível não sincroniza a filial padrão', async ({ page }) => {
  const { reads, syncs } = await mockBilling(page);
  await page.goto('/plan?tenant=removed-id&billing=updated');

  await expect(page).toHaveURL(/\/t\/outra\/a\/conta\/plan$/);
  await expect(page.getByRole('heading', { name: 'Essencial', exact: true })).toBeVisible();
  expect(reads).toEqual([other.id]);
  expect(syncs).toEqual([]);
});
