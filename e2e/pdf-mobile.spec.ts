import { expect, test } from '@playwright/test';

function pdfBytes(label: string, pages: number): Buffer {
  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, index) => `${3 + index * 2} 0 R`).join(' ')}] /Count ${pages} >>`,
  ];
  for (let index = 0; index < pages; index += 1) {
    const content = `BT /F1 18 Tf 72 720 Td (${label} ${index + 1}) Tj ET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${3 + pages * 2} 0 R >> >> /Contents ${4 + index * 2} 0 R >>`);
    objects.push(`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`);
  }
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  let body = '%PDF-1.4\n';
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(body));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(body);
}

const cases: Record<string, { filename: string; pages: number; legacy: boolean }> = {
  'iphone-antigo': { filename: 'Proposta JOA\u0303O.pdf', pages: 1, legacy: true },
  'iphone-novo': { filename: 'Proposta JOÃO.pdf', pages: 2, legacy: false },
  'android-antigo': { filename: 'cnpj.pdf', pages: 1, legacy: true },
  'android-novo': { filename: 'contrato.pdf', pages: 3, legacy: false },
  pc: { filename: 'documento.pdf', pages: 2, legacy: false },
};

test('mostra a bandeira de cada idioma suportado', async ({ page }) => {
  await page.goto('/login');
  await page.locator('.language-picker summary').click();

  const flags = page.locator('.language-options .language-flag');
  await expect(flags).toHaveCount(4);
  for (const [index, country] of ['us', 'br', 'es', 'jp'].entries()) {
    await expect(flags.nth(index)).toHaveAttribute('src', `icons/flags/${country}.svg`);
  }
});

test('mostra apenas os três cartões de planos desta release', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.pricing-grid .price-card')).toHaveCount(3);
  await expect(page.locator('a[href="/enterprise"]')).toHaveCount(0);
});

test('exibe arquivo no painel e na assinatura sem leitor nativo', async ({ page }, testInfo) => {
  page.on('console', message => { if (message.type() === 'error') console.error('browser:', message.text()); });
  page.on('pageerror', error => console.error('page:', error.message));
  const scenario = cases[testInfo.project.name];
  const pdf = pdfBytes(testInfo.project.name, scenario.pages);
  const document = {
    id: 'doc-1', title: 'Documento teste', original_filename: scenario.filename,
    version: 1, status: 'ready', created_at: '2026-09-18T10:00:00Z', created_by: 'tester',
    sha256: 'test', size_bytes: pdf.length, signature_request_count: 0, completed_signature_count: 0,
  };
  const request = {
    id: 'request-1', document_id: document.id, document_version: 1,
    document_title: document.title, original_filename: scenario.filename,
    status: 'open', expires_at: '2027-01-01T00:00:00Z', created_at: document.created_at,
    created_by: 'tester', completed_at: null, signer_count: 1, signed_count: 0,
  };
  const signer = { id: 'signer-1', name: 'João', email: 'joao@example.com', status: 'viewed', signed_at: null, allow_workspace_choice: true, identity_document_country: 'JP', identity_document_type: 'PASSPORT', identity_document_masked: '••••1234' };

  await page.addInitScript(({ legacy }) => {
    if (legacy) {
      delete (Promise as unknown as { withResolvers?: unknown }).withResolvers;
      delete (AbortSignal as unknown as { any?: unknown }).any;
    }
  }, { legacy: scenario.legacy });

  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const json = (value: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(value) });
    if (path === '/auth/refresh') return json({ access_token: 'e2e-token' });
    if (path === '/access-control/context') return json({ version: 2, account_public_slug: 'tester', subject: 'tester', preferred_locale: 'pt-BR', mfa_enabled: true, mfa_setup_required: false, roles: ['signature_operator'], permission_keys: ['documents:read', 'documents:write', 'signature_requests:read', 'signature_requests:write', 'signing:read', 'signing:write'] });
    if (path === '/tenants') return json([{ id: 'tenant-1', name: 'Teste', slug: 'teste', kind: 'business', role: 'member', currency: 'BRL' }]);
    if (['/documents', '/signature-requests', '/documents/doc-1/preview'].includes(path)) {
      expect(url.searchParams.get('workspace_id')).toBe('tenant-1');
    }
    if (path === '/documents') return json([document]);
    if (path === '/signature-requests') return json([]);
    if (path === '/signing/links/token-1') return json({ request, signer, document_title: document.title, original_filename: scenario.filename, account_country: 'JP', stamp: null, viewer_mode: 'signer', can_sign_personally: true, representation_options: [{ tenant_id: 'branch-north', display_name: 'Filial Norte', registration_masked: '••42' }, { tenant_id: 'branch-south', display_name: 'Filial Sul', registration_masked: '••43' }] });
    if (path === '/signing/links/token-1/view') return json(signer);
    if (path === '/users/me/identifiers') return json([{ id: 'passport', issuing_country: 'JP', identifier_type: 'PASSPORT', masked_display: '••••1234', verification_status: 'format_valid', is_preferred: true }]);
    if (path === '/documents/doc-1/preview' || path === '/signing/links/token-1/document') {
      return route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'content-disposition': `inline; filename="documento.pdf"; filename*=UTF-8''${encodeURIComponent(scenario.filename)}` }, body: pdf });
    }
    return route.continue();
  });

  await page.goto('/t/teste/a/tester/dashboard');
  await expect(page.getByText('Documento teste', { exact: true }).filter({ visible: true }).first()).toBeVisible();
  const mobileSummary = page.locator('.document-mobile-summary:visible');
  if (await mobileSummary.count()) await mobileSummary.click();
  let releasePreview!: () => void;
  const previewWait = new Promise<void>(resolve => { releasePreview = resolve; });
  await page.route('**/documents/doc-1/preview?*', async route => {
    await previewWait;
    await route.fallback();
  }, { times: 1 });
  await page.getByRole('button', { name: 'Visualizar', exact: true }).click();
  await expect(page.locator('.pdf-modal-content').getByRole('status')).toBeVisible();
  await expect(page.locator('.pdf-modal-actions .button')).toBeDisabled();
  releasePreview();
  await expect(page.locator('.pdf-modal canvas')).toHaveCount(scenario.pages);
  await expect.poll(() => page.locator('.pdf-modal canvas').first().evaluate(canvas => (canvas as HTMLCanvasElement).width)).toBeGreaterThan(0);
  await expect.poll(() => page.locator('.pdf-modal canvas').last().evaluate(canvas => (canvas as HTMLCanvasElement).getContext('2d')!.getImageData(10, 10, 1, 1).data[3])).toBe(255);
  await expect(page.locator('.pdf-modal iframe')).toHaveCount(0);
  await expect(page.locator('.pdf-modal-actions .button')).toBeVisible();
  await page.locator('.pdf-modal .modal-close').click();

  await page.goto('/signing/token-1');
  await expect(page.locator('.signing-document-pane canvas')).toHaveCount(scenario.pages);
  await expect.poll(() => page.locator('.signing-document-pane canvas').first().evaluate(canvas => (canvas as HTMLCanvasElement).width)).toBeGreaterThan(0);
  await expect.poll(() => page.locator('.signing-document-pane canvas').last().evaluate(canvas => (canvas as HTMLCanvasElement).getContext('2d')!.getImageData(10, 10, 1, 1).data[3])).toBe(255);
  await expect(page.locator('.signing-document-pane .error')).toHaveCount(0);
  await page.locator('.signing-document-pane .pdf-page').first().click({ position: { x: 80, y: 80 } });
  await expect(page.locator('.signature-stamp')).toBeVisible();
  await expect(page.locator('.signature-stamp .stamp-country')).toHaveText('🇯🇵');
  const mobileSigning = page.locator('.signing-mobile-menu:visible');
  if (await mobileSigning.count()) await mobileSigning.click();
  const sign = page.locator('.signing-actions .button').first();
  await expect(page.locator('.signing-summary select')).toHaveCount(0);
  await expect(sign).toBeEnabled();
  await expect.poll(() => page.evaluate(() => typeof Promise.withResolvers)).toBe('function');
  await expect.poll(() => page.evaluate(() => typeof AbortSignal.any)).toBe('function');
});

test('preenche MFA em seis posições e envia automaticamente', async ({ page }) => {
  let submittedCode = '';
  await page.route('**/*', async route => {
    const path = new URL(route.request().url()).pathname;
    const json = (value: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(value) });
    if (path === '/auth/turnstile/config') return json({ site_key: '', required: false });
    if (path === '/auth/login') return json({ mfa_required: true, mfa_ticket: 'mfa-ticket-for-browser-test-1234567890', expires_in: 300 });
    if (path === '/auth/mfa/challenge') {
      submittedCode = JSON.parse(route.request().postData() || '{}').code;
      return json({ access_token: 'e2e-token' });
    }
    if (path === '/access-control/context') return json({ version: 2, subject: 'aiko@example.jp', account_public_slug: 'aiko', preferred_locale: 'ja-JP', mfa_enabled: true, mfa_setup_required: false, roles: ['signature_admin'], permission_keys: ['*'] });
    if (path === '/tenants') return json([{ id: 'tenant-jp', name: 'Aiko', slug: 'aiko', kind: 'personal', role: 'admin', currency: 'JPY' }]);
    return route.continue();
  });

  await page.goto('/login');
  await page.locator('input[name="email"]').fill('aiko@example.jp');
  await page.locator('input[autocomplete="current-password"]').fill('correct-password');
  await page.locator('form button[type="submit"], form button:not([type])').click();
  const digits = page.locator('app-one-time-code input');
  await expect(digits).toHaveCount(6);
  for (const [index, digit] of [...'123456'].entries()) await digits.nth(index).fill(digit);

  await expect.poll(() => submittedCode).toBe('123456');
  await expect(page).toHaveURL(/\/a\/aiko\/dashboard$/);
});

for (const foreignDocument of [false, true]) {
  test(`cadastro usa os seletores do Rúbrica e trata documento de outro país (${foreignDocument})`, async ({ page }) => {
    let registration: Record<string, unknown> = {};
    await page.route('**/*', async route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/auth/turnstile/config') {
        return route.fulfill({ json: { site_key: '', required: false } });
      }
      if (path === '/auth/register') {
        registration = route.request().postDataJSON();
        return route.fulfill({ json: { accepted: true } });
      }
      return route.continue();
    });

    await page.goto('/register');
    await page.locator('input[name="name"]').fill('山田 太郎');
    await page.locator('input[name="email"]').fill('aiko@example.jp');
    const submit = page.locator('form button.button');
    const account = page.locator('form app-rubrica-select').first();
    await expect(submit).toBeDisabled();
    await account.locator('summary').click();
    await account.getByRole('option', { name: /Brasil|Brazil|ブラジル/ }).click();
    const issuingCountry = page.locator('.identity-fieldset app-rubrica-select').first();
    await expect(issuingCountry.locator('summary')).toContainText(/CPF/);
    if (foreignDocument) {
      await page.locator('input[name="foreignDocument"]').check();
      await issuingCountry.locator('summary').click();
      await issuingCountry.getByRole('option', { name: /Japan|Japão|Japón|日本/ }).click();
    }
    await expect(submit).toBeDisabled();
    await page.locator('input[name="document"]').fill(foreignDocument ? 'TR1234567' : '52998224725');
    await submit.click();

    await expect.poll(() => registration['identity_document_country']).toBe(foreignDocument ? 'JP' : 'BR');
    expect(registration['country_code']).toBe('BR');
    expect(registration['identity_document_type']).toBe(foreignDocument ? 'PASSPORT' : 'BR_CPF');
  });
}

for (const [hasName, hasCountry, hasDocument] of [
  [true, true, true], [false, true, true], [true, false, true], [true, true, false], [false, false, false],
]) {
  test(`completa o perfil antes de criar workspace (${hasName}, ${hasCountry}, ${hasDocument})`, async ({ page }) => {
    const identifier = { id: 'personal-identifier', issuing_country: 'BR', identifier_type: 'BR_CPF', masked_display: '•••1111', verification_status: 'format_valid' };
    let added = 0;
    let created = 0;
    await page.route('**/*', async route => {
      const path = new URL(route.request().url()).pathname;
      const json = (value: unknown) => route.fulfill({ json: value });
      if (path === '/auth/refresh') return json({ access_token: 'e2e-token' });
      if (path === '/access-control/context') return json({ version: 2, subject: 'member@example.test', account_public_slug: 'member', preferred_locale: 'pt-BR' });
      if (path === '/tenants') return json([]);
      if (path === '/tenants/access-state') return json({ can_create_personal_tenant: true, suspended_tenants: [] });
      if (path === '/users/me/personal-profile') {
        if (route.request().method() === 'GET') return json({ name: hasName ? 'Maria' : null, country_code: hasCountry ? 'JP' : null });
        expect(route.request().postDataJSON()).toEqual({ ...(!hasName && { name: 'Maria' }), ...(!hasCountry && { country_code: 'JP' }) });
        return json({ name: 'Maria', country_code: 'JP' });
      }
      if (path === '/users/me/identifiers') {
        if (route.request().method() === 'GET') return json(hasDocument ? [identifier] : []);
        added++;
        expect(route.request().postDataJSON()).toEqual({ issuing_country: 'BR', identifier_type: 'BR_CPF', value: '52998224725' });
        return json(identifier);
      }
      if (path === '/tenants/personal-after-suspension') {
        created++;
        expect(route.request().postDataJSON()).not.toHaveProperty('country_code');
        return json({});
      }
      return route.continue();
    });

    await page.goto('/reactivate-account');
    const create = page.getByRole('button', { name: 'Criar meu espaço pessoal' });
    const name = page.locator('[name="workspaceName"]');
    const country = page.locator('summary[aria-label="País da conta"]');
    if (hasName) await expect(name).toHaveCount(0);
    else await name.fill('Maria');
    if (hasCountry) await expect(country).toHaveCount(0);
    else {
      await country.click();
      await page.getByRole('option', { name: 'Japão', exact: true }).click();
    }
    if (hasDocument) {
      await expect(create).toBeEnabled();
    } else {
      await page.locator('summary[aria-label="País emissor do documento"]').click();
      await page.getByRole('option', { name: 'Brasil', exact: true }).click();
      await expect(create).toBeDisabled();
      await page.locator('input[name="documentValue"]').fill('52998224725');
    }
    await create.click();
    await expect.poll(() => created).toBe(1);
    expect(added).toBe(hasDocument ? 0 : 1);
  });
}

test('ativação aceita país da conta e documento de outro país', async ({ page }) => {
  let activation: Record<string, unknown> = {};
  await page.route('**/auth/verify-email', async route => {
    activation = route.request().postDataJSON();
    await route.fulfill({ json: { accepted: true } });
  });
  await page.goto('/verify-email?token=synthetic-activation-token&country=required&identity=required');
  const accountCountry = page.locator('form app-rubrica-select').nth(0);
  await accountCountry.locator('summary').click();
  await accountCountry.getByRole('option', { name: /Japan|Japão|Japón|日本/ }).click();
  const issuer = page.locator('form app-rubrica-select').nth(1);
  await issuer.locator('summary').click();
  await issuer.getByRole('option', { name: /Spain|Espanha|España|スペイン/ }).click();
  const kind = page.locator('form app-rubrica-select').nth(2);
  await kind.locator('summary').click();
  await kind.getByRole('option', { name: 'NIE', exact: true }).click();
  await page.locator('input[name="activationDocument"]').fill('x1234567l');
  await page.locator('input[autocomplete="new-password"]').nth(0).fill('Strong-Passw0rd');
  await page.locator('input[autocomplete="new-password"]').nth(1).fill('Strong-Passw0rd');
  await page.locator('form button.button').click();

  await expect.poll(() => activation['identity_document_value']).toBe('X1234567L');
  expect(activation['identity_document_country']).toBe('ES');
  expect(activation['identity_document_type']).toBe('ES_NIE');
  expect(activation['country_code']).toBe('JP');
});
