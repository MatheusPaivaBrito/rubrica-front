import { expect, test } from '@playwright/test';

test('enviar convite para a filial e salvar permissões sem alterar os assentos', async ({ page }) => {
  const owner = { id: 'owner', auth_user_id: 'admin@example.test', role: 'admin', status: 'active' };
  let member = { id: 'member', auth_user_id: 'member@example.test', role: 'member', status: 'active', document_scope: 'own', sign_company_only: false };
  const team = () => ({
    current_member_id: owner.id, member_limit: 10, active_count: 2, members: [owner, member],
    can_manage: true, can_request_branch: true, requires_selection: false,
    current_seat_member_ids: [owner.id, member.id], next_cycle_member_ids: [owner.id, member.id],
    next_cycle_starts_at: '2027-01-01T12:00:00Z', seat_roster_locked: true,
  });
  let permissionsSaved = 0;
  let rosterSaved = 0;
  let invitedEmail = '';
  await page.route('**/*', async route => {
    const path = new URL(route.request().url()).pathname;
    const json = (value: unknown) => route.fulfill({ json: value });
    if (path === '/auth/refresh') return json({ access_token: 'fixture-token' });
    if (path === '/access-control/context') return json({
      version: 2, subject: owner.auth_user_id, account_public_slug: 'admin', preferred_locale: 'pt-BR',
      mfa_enabled: true, mfa_setup_required: false, roles: ['administrator'],
      permission_keys: ['documents:read', 'documents:write', 'users:read', 'users:write'],
    });
    if (path === '/tenants') return json([{ id: 'home', name: 'Sede de teste', slug: 'sede', kind: 'business', role: 'admin', currency: 'BRL' }]);
    if (path === '/billing/tenants/home/account') return json({ status: 'active', current_product_code: 'rubrica_team' });
    if (path === '/tenants/home/team') return json(team());
    if (path === '/tenants/home/branches') return json([{
      id: 'review-b', business_tenant_id: 'branch-b', legal_name: 'Filial de teste', workspace_active: true,
      cnpj_masked: '••.•••.•••/••••-03', member_count: invitedEmail ? 1 : 0, status: 'approved',
    }]);
    if (path === '/tenants/branch-b/members') return json(invitedEmail ? [{ ...member, auth_user_id: invitedEmail }] : []);
    if (path === '/tenants/branch-b/member-invitations') {
      const invitation = route.request().postDataJSON();
      expect(invitation).toMatchObject({ document_country: 'ES', document_type: 'ES_NIE', document: 'X1234567L' });
      invitedEmail = invitation.email;
      return route.fulfill({ status: 204 });
    }
    if (path === '/tenants/home/team/member/role') {
      const changes = route.request().postDataJSON();
      expect(changes).toEqual({ role: 'auditor', document_scope: 'all', sign_company_only: true });
      member = { ...member, ...changes };
      permissionsSaved += 1;
      return json(team());
    }
    if (path === '/tenants/home/team/next-cycle') { rosterSaved += 1; return json(team()); }
    return route.continue();
  });
  await page.goto('/t/sede/a/admin/team');
  const currentWorkspace = page.getByRole('button', { name: /Sede de teste.*membros/ });
  const branch = page.getByRole('button', { name: /Filial de teste/ });
  await expect(currentWorkspace).toHaveAttribute('aria-expanded', 'true');
  await expect(branch).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('link', { name: 'Solicitar nova filial' })).toHaveAttribute('href', '/t/sede/a/admin/plan#billing-branches');

  await currentWorkspace.click();
  await expect(currentWorkspace).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(() => currentWorkspace.evaluate(element =>
    element.parentElement!.getBoundingClientRect().height - element.getBoundingClientRect().height,
  )).toBeLessThan(3);

  await branch.click();
  await page.getByRole('button', { name: 'Adicionar membro' }).click();
  const invite = page.getByRole('dialog');
  await expect(invite).toContainText('Filial de teste');
  await invite.locator('input[name=memberName]').fill('Pessoa de teste');
  const issuer = invite.locator('app-rubrica-select').nth(0);
  await issuer.locator('summary').click();
  await issuer.getByRole('option', { name: 'Espanha', exact: true }).click();
  const type = invite.locator('app-rubrica-select').nth(1);
  await type.locator('summary').click();
  await type.getByRole('option', { name: 'NIE', exact: true }).click();
  await invite.locator('input[name=memberDocument]').fill('x1234567l');
  await invite.locator('input[name=memberEmail]').fill('filial@example.test');
  await invite.getByRole('button', { name: 'Enviar convite' }).click();
  await page.locator('.swal2-confirm').click();
  await expect(page.getByText('filial@example.test')).toBeVisible();

  await currentWorkspace.click();
  await page.getByRole('listitem').filter({ hasText: 'member@example.test' }).getByRole('button', { name: 'Permissões' }).click();
  const permissions = page.getByRole('dialog');
  const stampPermissions = permissions.getByRole('group', { name: 'Carimbo da assinatura' });
  const placement = stampPermissions.getByRole('checkbox', { name: 'Posicionar carimbos no PDF' });
  const format = stampPermissions.getByRole('checkbox', { name: 'Escolher o formato do carimbo' });
  await expect(placement).toBeVisible();
  await expect(format).toHaveAccessibleDescription(/Ativa o posicionamento no PDF/);
  await placement.uncheck();
  const logo = stampPermissions.getByRole('checkbox', { name: 'Personalizar logo por solicitação' });
  await expect(logo).toBeEnabled();
  await logo.check();
  await expect(format).toBeChecked();
  await expect(placement).toBeChecked();
  await permissions.locator('summary').filter({ hasText: 'Membro' }).click();
  await permissions.getByRole('option', { name: 'Auditor' }).click();
  await permissions.locator('summary').filter({ hasText: 'Somente próprios' }).click();
  await permissions.getByRole('option', { name: 'Todos os arquivos' }).click();
  await permissions.getByRole('checkbox', { name: 'Permitir assinatura em nome próprio' }).uncheck();
  expect(permissionsSaved).toBe(0);
  await permissions.getByRole('button', { name: 'Salvar permissões' }).click();
  await expect(permissions.getByRole('status')).toContainText('Perfil e acessos atualizados');
  expect(permissionsSaved).toBe(1);
  expect(rosterSaved).toBe(0);
});
