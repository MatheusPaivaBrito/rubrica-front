import { expect, test } from '@playwright/test';

function twoPagePdf(): Buffer {
  const body = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R 5 0 R]/Count 2>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R>>endobj
4 0 obj<</Length 0>>stream
endstream endobj
5 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 792 612]/Rotate 90/Contents 6 0 R>>endobj
6 0 obj<</Length 0>>stream
endstream endobj
xref
0 7
0000000000 65535 f 
trailer<</Size 7/Root 1 0 R>>
startxref
0
%%EOF`;
  return Buffer.from(body);
}

test('configura posições, replica páginas e salva o padrão empresarial', async ({ page }) => {
  const pdf = twoPagePdf();
  const logoHint = 'Prefira um PNG transparente de 480 × 240 px (2:1), com até 256 KB.';
  const request = {
    id: 'request-1', document_id: 'doc-1', document_version: 1,
    document_title: 'Contrato empresarial', original_filename: 'contrato.pdf',
    status: 'draft', expires_at: '2027-01-01T00:00:00Z', created_at: '2026-10-22T10:00:00Z',
    created_by: 'admin@example.com', completed_at: null, signer_count: 1, signed_count: 0,
    signature_mode: 'evidence',
  };
  const signer = { id: 'signer-1', name: 'Maria', email: 'maria@example.com', status: 'pending', signed_at: null, participant_role: 'company_representative', signature_mode: 'evidence' };
  let savedDefault: unknown;
  let allowPlacement = true;
  let signerRemoved = false;
  let selfSigner: typeof signer | undefined;
  let canEditIdentity = true;
  let savedConfiguration: { placements: Array<{ page: number; signer_id: string }>; customization: null; signer_customizations?: Record<string, { require_drawn_signature: boolean }> } | undefined;

  await page.route('**/*', async route => {
    const requestUrl = new URL(route.request().url());
    const path = requestUrl.pathname;
    const json = (value: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(value) });
    if (path === '/auth/refresh') return json({ access_token: 'e2e-token' });
    if (path === '/access-control/context') return json({ version: 2, subject: 'admin@example.com', account_profile: { name: 'Nome da conta', document_type: 'BR_CPF', document_masked: '••••1234' }, account_public_slug: 'empresa', preferred_locale: 'pt-BR', mfa_enabled: true, mfa_setup_required: false, roles: ['administrator'], permission_keys: ['documents:read', 'documents:write', 'signature_requests:read', 'signature_requests:write'] });
    if (path === '/tenants') return json([{ id: 'tenant-1', name: 'Empresa', slug: 'empresa', kind: 'business', role: 'admin', currency: 'BRL' }]);
    if (path === '/tenants/tenant-1/team') return json({ requires_selection: false, members: [] });
    if (path === '/documents') return json([{ id: 'doc-1', title: 'Contrato empresarial', original_filename: 'contrato.pdf', version: 1, status: 'ready', created_at: request.created_at, created_by: request.created_by, sha256: 'a'.repeat(64), size_bytes: pdf.length, signature_request_count: 1, completed_signature_count: 0 }]);
    if (path === '/signature-requests' && route.request().method() === 'GET') return json([request]);
    if (path === '/signature-requests/request-1') return json(request);
    if (path === '/signature-requests/request-1/signers') {
      if (route.request().method() === 'POST') {
        const candidate = route.request().postDataJSON();
        selfSigner = { ...signer, id: 'signer-self', name: candidate.name, email: candidate.email, participant_role: candidate.participant_role, signature_mode: 'evidence' };
        return json({ ...selfSigner, identity_document_type: 'BR_CPF' });
      }
      return json(selfSigner ? [selfSigner] : signerRemoved ? [] : [signer]);
    }
    if (path === '/signature-requests/request-1/signers/signer-1' && route.request().method() === 'DELETE') {
      signerRemoved = true;
      return json({ ...request, signer_count: 0 });
    }
    if (path === '/signature-requests/request-1/signers/signer-1/signature-mode' && route.request().method() === 'PUT') {
      signer.signature_mode = route.request().postDataJSON().signature_mode;
      return json(signer);
    }
    if (path === '/signature-requests/request-1/representatives') return json([
      { member_id: 'admin-1', tenant_id: 'tenant-1', email: 'admin@example.com', name: 'Nome da conta', can_sign_personally: true },
      ...(signerRemoved ? [{ member_id: 'member-1', tenant_id: 'tenant-1', email: signer.email, name: signer.name, can_sign_personally: true }] : []),
    ]);
    if (path === '/signature-requests/request-1/stamp-capabilities') return json({ placement: allowPlacement, branding: true, manage_branding: true, self_personal_signer: true, signature_modes: ['evidence', 'serpro_timestamp', 'serproid'] });
    if (path === '/tenants/tenant-1/signer-contacts') return json([]);
    if (path === '/billing/tenants/tenant-1/account') return json({ tenant_id: 'tenant-1', status: 'active', current_product_code: 'rubrica_intermediate', signatures_used: 0, free_signatures_limit: 5, signatures_remaining: 80, custom_stamp_placement: true, custom_stamp_branding: true, email_invitations_enabled: true });
    if (path === '/signature-requests/request-1/stamp-configuration' && route.request().method() === 'GET') return json({ placements: [], customization: null });
    if (path === '/signature-requests/request-1/stamp-configuration' && route.request().method() === 'PUT') { savedConfiguration = route.request().postDataJSON(); return json(savedConfiguration); }
    const identity = { revision: 'initial-revision', customization: null, inherited: false, can_edit: canEditIdentity, can_configure: true, can_restore: false };
    if (path === '/tenants/tenant-1/stamp-identity' && route.request().method() === 'GET') return json(identity);
    if (path === '/tenants/tenant-1/stamp-identity' && route.request().method() === 'PUT') {
      savedDefault = route.request().postDataJSON();
      return json({ ...identity, revision: 'new-revision', customization: (savedDefault as { customization: unknown }).customization });
    }
    if (path === '/documents/doc-1/preview') return route.fulfill({ status: 200, contentType: 'application/pdf', body: pdf });
    return route.continue();
  });

  await page.goto('/t/empresa/a/empresa/dashboard');
  const accountInfo = page.locator('.sidebar-account');
  await expect(accountInfo).toContainText('Nome da conta');
  await expect(accountInfo).toContainText('CPF: ••••1234');
  await expect(page.getByText('Contrato empresarial', { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await page.getByRole('button', { name: /Enviar PDF/ }).click();
  const pdfZone = page.locator('.app-modal app-file-dropzone .dropzone');
  const chooser = page.waitForEvent('filechooser');
  await pdfZone.click();
  await (await chooser).setFiles({ name: 'teste.pdf', mimeType: 'application/pdf', buffer: pdf });
  await expect(pdfZone).toContainText('teste.pdf');
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();

  const mobileSummary = page.locator('.request-mobile-summary:visible');
  if (await mobileSummary.count()) await mobileSummary.click();
  await page.getByRole('button', { name: /detalhes/i }).click();
  for (const section of ['Pessoa física', 'Nova pessoa física', 'Representantes do workspace']) {
    await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible();
  }
  await expect(page.getByRole('searchbox', { name: 'Nome ou e-mail' })).toHaveCount(2);
  for (const section of ['Pessoa física', 'Representantes do workspace']) {
    const picker = page.locator('.signer-entry').filter({ has: page.getByRole('heading', { name: section, exact: true }) });
    await expect(picker.getByRole('button', { name: /Eu mesmo/ })).toBeVisible();
  }
  await expect(page.getByRole('checkbox', { name: /represente um workspace/ })).toHaveCount(0);
  const language = page.locator('.signer-language-picker');
  await language.locator('summary').click();
  const languageMenu = language.getByRole('menu');
  await expect(languageMenu).toHaveCSS('position', 'static');
  await languageMenu.getByRole('menuitem', { name: 'English' }).click();
  await expect(language.locator('summary')).toContainText('English');
  await expect(page.getByRole('heading', { name: 'Nova pessoa física' })).toBeVisible();

  const mode = page.locator('.signer-actions app-rubrica-select');
  await mode.locator('summary').click();
  await mode.getByRole('option', { name: /Evidências \+ carimbo do tempo SERPRO/i }).click();
  await expect(mode.locator('summary')).toContainText(/carimbo do tempo/i);
  await mode.locator('summary').click();
  await mode.getByRole('option', { name: /sem carimbo do tempo/i }).click();
  await expect(mode.locator('summary')).toContainText('sem carimbo do tempo');
  const customize = page.getByRole('button', { name: /personalizar assinatura/i });
  const selectBox = await mode.locator('summary').boundingBox();
  const buttonBox = await customize.boundingBox();
  expect(buttonBox?.width).toBeCloseTo(selectBox!.width, 0);
  expect(buttonBox?.height).toBeCloseTo(selectBox!.height, 0);
  await customize.click();
  const pages = page.locator('.pdf-page');
  await expect(pages).toHaveCount(2);
  await pages.first().click({ position: { x: 160, y: 180 } });
  const mobileOptions = page.locator('.stamp-mobile-controls-trigger:visible');
  if (await mobileOptions.count()) await mobileOptions.click();
  await page.getByRole('button', { name: /repetir em todas as páginas/i }).click();
  await expect(page.locator('.signature-stamp')).toHaveCount(2);
  await expect(page.getByText('Formato no PDF', { exact: true })).toBeVisible();
  await expect(page.locator('.stamp-logo-field .dropzone').getByText(logoHint)).toBeVisible();
  const confirmation = page.getByRole('group', { name: 'Ao confirmar a assinatura' });
  await confirmation.getByRole('checkbox', { name: 'Exigir assinatura desenhada' }).check();
  await page.locator('.stamp-sidebar-actions button').filter({ hasText: /^\s*Salvar\s*$/i }).click();
  await expect.poll(() => savedConfiguration?.placements.length).toBe(2);
  expect(savedConfiguration?.placements.map(item => item.page)).toEqual([1, 2]);
  expect(savedConfiguration?.placements.every(item => item.signer_id === 'signer-1')).toBe(true);
  expect(savedConfiguration?.customization).toBeNull();
  expect(savedConfiguration?.signer_customizations?.[signer.id]?.require_drawn_signature).toBe(true);

  allowPlacement = false;
  await page.reload();
  await expect(page.getByText('Contrato empresarial', { exact: true }).filter({ visible: true }).first()).toBeVisible();
  if (await mobileSummary.count()) await mobileSummary.click();
  await page.getByRole('button', { name: /detalhes/i }).click();
  await expect(mode).toBeVisible();
  await expect(customize).toHaveCount(0);
  const actionBox = await page.locator('.signer-actions').boundingBox();
  const fullSelectBox = await mode.locator('summary').boundingBox();
  expect(fullSelectBox?.width).toBeCloseTo(actionBox!.width, 0);

  await page.getByRole('button', { name: 'Remover signatário', exact: true }).click();
  await expect(page.locator('.signer-row')).toHaveCount(0);
  for (const section of ['Pessoa física', 'Representantes do workspace']) {
    const picker = page.locator('.signer-entry').filter({ has: page.getByRole('heading', { name: section, exact: true }) });
    await expect(picker.getByRole('button', { name: /Maria/ })).toBeVisible();
  }

  const personalPicker = page.locator('.signer-entry').filter({ has: page.getByRole('heading', { name: 'Pessoa física', exact: true }) });
  await personalPicker.getByRole('button', { name: /Eu mesmo/ }).click();
  await expect(page.locator('.signer-row')).toContainText('Nome da conta');
  expect(selfSigner).toMatchObject({ email: 'admin@example.com', participant_role: 'personal_signer' });
  await expect(personalPicker.getByRole('button', { name: /Eu mesmo/ })).toHaveCount(0);

  await page.goto('/t/empresa/a/empresa/identity');
  await expect(page.getByRole('heading', { name: 'Identidade visual' })).toBeVisible();
  const settings = page.locator('.sidebar-settings-toggle');
  const mobileSidebar = page.locator('.mobile-sidebar-toggle:visible');
  const isMobile = await mobileSidebar.count() > 0;
  if (isMobile) await mobileSidebar.click();
  const menu = page.locator('.sidebar-settings-menu');
  await expect(menu).toHaveCount(0);
  let finishPermissionCheck!: () => void;
  const permissionCheck = new Promise<void>(resolve => { finishPermissionCheck = resolve; });
  await page.route('**/tenants/tenant-1/stamp-identity', async route => {
    await permissionCheck;
    await route.fallback();
  }, { times: 1 });
  await settings.click();
  await expect(settings).toHaveAttribute('aria-busy', 'true');
  await expect(menu).toHaveCount(0);
  finishPermissionCheck();
  await expect(menu.getByRole('link', { name: 'Identidade visual' })).toBeVisible();
  const icon = page.locator('app-workspace-sidebar .bi-palette');
  expect(await icon.evaluate(element => getComputedStyle(element, '::before').content)).toContain('');
  await settings.click();
  await page.route('**/tenants/tenant-1/stamp-identity', route => route.fulfill({ json: { can_edit: false } }), { times: 1 });
  await settings.click();
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Identidade visual' })).toHaveCount(0);
  if (isMobile) await page.locator('.mobile-sidebar-close').click();
  const preview = page.locator('.identity-stamp');
  await expect(preview.locator('.identity-stamp-organization')).toContainText('Empresa');
  await page.locator('.identity-options app-rubrica-select summary').click();
  await page.getByRole('option', { name: 'Mínimo' }).click();
  await expect(preview).toHaveClass(/identity-stamp-minimal/);
  await expect(preview.locator('.identity-stamp-organization')).toHaveCount(0);
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  await expect(page.getByRole('button', { name: 'Alterar logo' })).toHaveCount(0);
  await expect(page.locator('.identity-logo-row .dropzone')).toBeVisible();
  await page.getByLabel('Logo PNG').setInputFiles({
    name: 'escolhida.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  });
  const dropzone = page.locator('.identity-logo-row .dropzone');
  await expect(dropzone).toContainText('escolhida.png');
  await expect(dropzone.getByText(logoHint)).toBeVisible();
  const remove = page.locator('app-file-dropzone').getByRole('button', { name: 'Remover logo' });
  await remove.click();
  await expect(remove).toHaveCount(0);
  await expect(dropzone).toContainText('Arraste a logo PNG');
  const dataTransfer = await page.evaluateHandle(encoded => {
    const transfer = new DataTransfer();
    const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
    transfer.items.add(new File([bytes], 'arrastada.png', { type: 'image/png' }));
    return transfer;
  }, png);
  await dropzone.dispatchEvent('dragover', { dataTransfer });
  await expect(dropzone).toHaveClass(/dragging/);
  await dropzone.dispatchEvent('drop', { dataTransfer });
  await expect(dropzone).toContainText('arrastada.png');
  await expect(dropzone).not.toHaveClass(/dragging/);
  await expect(page.locator('.identity-stamp img')).toBeVisible();
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect.poll(() => savedDefault).toMatchObject({
    expected_revision: 'initial-revision',
    customization: { display_variant: 'minimal', show_logo: true, logo_png_data_url: expect.stringMatching(/^data:image\/png;base64,/) },
  });
  canEditIdentity = false;
  await page.goto('/t/empresa/a/empresa/identity');
  await expect(page).toHaveURL(/\/t\/empresa\/a\/empresa\/dashboard$/);
  await expect(page.getByRole('heading', { name: 'Identidade visual' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Identidade visual' })).toHaveCount(0);

});

test.describe('settings cache in the service worker', () => {
  test.use({ serviceWorkers: 'allow' });

  test('keeps menu permissions scoped to the account and workspace', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.endsWith('/rubrica-sw.js'));
    const result = await page.evaluate(async () => {
      const worker = navigator.serviceWorker.controller!;
      function message(type: string, account: string, workspace: string, canEditIdentity?: boolean) {
        return new Promise<boolean | null>(resolve => {
          const { port1, port2 } = new MessageChannel();
          port1.onmessage = event => {
            port1.close();
            resolve(event.data);
          };
          worker.postMessage({ type, account, workspace, canEditIdentity }, [port2]);
        });
      }

      const read = 'RUBRICA_SETTINGS_READ';
      const write = 'RUBRICA_SETTINGS_WRITE';
      await message(write, 'test-account', 'test-workspace', true);
      await message(write, 'another-account', 'test-workspace', false);
      return Promise.all([
        message(read, 'test-account', 'test-workspace'),
        message(read, 'another-account', 'test-workspace'),
        message(read, 'test-account', 'another-workspace'),
      ]);
    });
    expect(result).toEqual([true, false, null]);
  });
});
