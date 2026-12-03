import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi, afterEach } from 'vitest';

import { apiAuthInterceptor, getAccessToken, setAccessToken } from './api-auth.interceptor';
import { AccessContext, accountLandingUrl, AuthService } from './auth.service';
import { I18nService } from './i18n.service';
import { TenantItem } from './models';
import { BillingPageComponent } from '../pages/billing-page.component';
import { SigningPageComponent } from '../pages/signing-page.component';

const workspace: TenantItem = {
  id: 'office', slug: 'office-path', name: 'Office', kind: 'business', role: 'admin', currency: 'BRL',
};
const credentials: AccessContext = {
  version: 1, subject: 'qa@example.test', account_public_slug: 'account',
  preferred_locale: 'ja-JP', mfa_enabled: true, mfa_setup_required: false,
  roles: ['user'], permission_keys: ['documents:read'],
};

function fixture(platform: 'browser' | 'server' = 'browser') {
  const applyProfileLocale = vi.fn();
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(withInterceptors([apiAuthInterceptor])),
      provideHttpClientTesting(),
      { provide: PLATFORM_ID, useValue: platform },
      { provide: I18nService, useValue: { applyProfileLocale } },
    ],
  });
  return {
    http: TestBed.inject(HttpClient),
    requests: TestBed.inject(HttpTestingController),
    auth: TestBed.inject(AuthService),
    applyProfileLocale,
  };
}

describe('release QA for session and workspace state', () => {
  afterEach(() => {
    setAccessToken(null);
  });

  it('QA400-FE-01 keeps a single refresh when a waiting caller unsubscribes', () => {
    const { http, requests } = fixture();
    setAccessToken('expired');
    const first = http.get('/documents').subscribe();
    http.get('/tenants').subscribe();
    requests.expectOne('/documents').flush(null, { status: 401, statusText: 'Unauthorized' });
    requests.expectOne('/tenants').flush(null, { status: 401, statusText: 'Unauthorized' });
    const refresh = requests.expectOne('/auth/refresh');
    first.unsubscribe();

    http.get('/signature-requests').subscribe();
    requests.expectOne('/signature-requests').flush(null, { status: 401, statusText: 'Unauthorized' });
    const duplicateRefreshes = requests.match('/auth/refresh');
    refresh.flush({ access_token: 'renewed' });
    for (const duplicate of duplicateRefreshes) {
      duplicate.flush({ access_token: 'renewed' });
    }
    requests.expectNone('/documents');
    for (const path of ['/tenants', '/signature-requests']) {
      const retry = requests.expectOne(path);
      expect(retry.request.headers.get('Authorization')).toBe('Bearer renewed');
      retry.flush([]);
    }
    requests.verify();
    expect(duplicateRefreshes).toHaveLength(0);
  });

  it('QA400-FE-02 preserves a newer session when a previous retry returns 401', () => {
    const { http, requests } = fixture();
    const failed = vi.fn();
    setAccessToken('expired');
    http.get('/documents').subscribe({ error: failed });
    requests.expectOne('/documents').flush(null, { status: 401, statusText: 'Unauthorized' });
    requests.expectOne('/auth/refresh').flush({ access_token: 'renewed' });
    const prior = requests.expectOne('/documents');
    setAccessToken('new-login');
    prior.flush(null, { status: 401, statusText: 'Unauthorized' });

    expect(failed).toHaveBeenCalledWith(expect.objectContaining({ status: 401 }));
    expect(getAccessToken()).toBe('new-login');
    requests.verify();
  });

  it.each([
    ['QA400-FE-03', 403, 'Forbidden'],
    ['QA400-FE-04', 404, 'Not Found'],
    ['QA400-FE-05', 409, 'Conflict'],
    ['QA400-FE-06', 503, 'Unavailable'],
  ] as const)('%s retains the refreshed session after a retry returns %s', (_id, status, statusText) => {
    const { http, requests } = fixture();
    const failed = vi.fn();
    setAccessToken('expired');
    http.get('/documents/read').subscribe({ error: failed });
    requests.expectOne('/documents/read').flush(null, { status: 401, statusText: 'Unauthorized' });
    requests.expectOne('/auth/refresh').flush({ access_token: 'renewed' });
    requests.expectOne('/documents/read').flush(null, { status, statusText });

    expect(failed).toHaveBeenCalledWith(expect.objectContaining({ status }));
    expect(getAccessToken()).toBe('renewed');
    requests.verify();
  });

  it('QA400-FE-07 clears an unauthorized refreshed session without another refresh', () => {
    const { http, requests } = fixture();
    const failed = vi.fn();
    setAccessToken('expired');
    http.get('/documents').subscribe({ error: failed });
    requests.expectOne('/documents').flush(null, { status: 401, statusText: 'Unauthorized' });
    requests.expectOne('/auth/refresh').flush({ access_token: 'revoked' });
    requests.expectOne('/documents').flush(null, { status: 401, statusText: 'Unauthorized' });

    expect(failed).toHaveBeenCalledTimes(1);
    expect(getAccessToken()).toBeNull();
    requests.expectNone('/auth/refresh');
    requests.verify();
  });

  it('QA400-FE-08 clears the expired token after the refresh itself is denied', () => {
    const { http, requests } = fixture();
    const failed = vi.fn();
    setAccessToken('expired');
    http.get('/documents').subscribe({ error: failed });
    requests.expectOne('/documents').flush(null, { status: 401, statusText: 'Unauthorized' });
    requests.expectOne('/auth/refresh').flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(getAccessToken()).toBeNull();
    expect(failed).toHaveBeenCalledTimes(1);
    requests.expectNone('/documents');
    requests.verify();
  });

  it('QA400-FE-09 releases failed refresh state so a later request can recover', () => {
    const { http, requests } = fixture();
    const failed = vi.fn();
    const recovered = vi.fn();
    http.get('/documents').subscribe({ error: failed });
    requests.expectOne('/documents').flush(null, { status: 401, statusText: 'Unauthorized' });
    requests.expectOne('/auth/refresh').error(new ProgressEvent('error'));
    expect(failed).toHaveBeenCalledWith(expect.objectContaining({ status: 0 }));

    http.get('/tenants').subscribe(recovered);
    requests.expectOne('/tenants').flush(null, { status: 401, statusText: 'Unauthorized' });
    requests.expectOne('/auth/refresh').flush({ access_token: 'new-session' });
    requests.expectOne('/tenants').flush([workspace]);
    expect(recovered).toHaveBeenCalledWith([workspace]);
    requests.verify();
  });

  it.each([
    ['QA400-FE-10', '/auth/login'],
    ['QA400-FE-11', '/auth/mfa/challenge'],
    ['QA400-FE-12', '/auth/refresh'],
  ] as const)('%s returns a rejection from %s without recursively refreshing', (_id, path) => {
    const { http, requests } = fixture();
    const failed = vi.fn();
    http.post(path, {}).subscribe({ error: failed });
    const request = requests.expectOne(path);
    expect(request.request.withCredentials).toBe(true);
    request.flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(failed).toHaveBeenCalledWith(expect.objectContaining({ status: 401 }));
    requests.expectNone('/auth/refresh');
    requests.verify();
  });

  it('QA400-FE-13 skips browser session restoration during SSR', async () => {
    const { auth, requests } = fixture('server');
    await expect(auth.restore()).resolves.toBeNull();
    expect(auth.context()).toBeNull();
    requests.verify();
  });

  it('QA400-FE-14 restores a browser session and applies the persisted locale', async () => {
    const { auth, requests, applyProfileLocale } = fixture();
    const restored = auth.restore();
    const refresh = requests.expectOne('/auth/refresh');
    expect(refresh.request.withCredentials).toBe(true);
    refresh.flush({ access_token: 'restored' });
    await Promise.resolve();

    const context = requests.expectOne('/access-control/context?include_account=true');
    expect(context.request.headers.get('Authorization')).toBe('Bearer restored');
    context.flush(credentials);
    await expect(restored).resolves.toEqual(credentials);
    expect(auth.can('documents:read')).toBe(true);
    expect(applyProfileLocale).toHaveBeenCalledWith('ja-JP');
    requests.verify();
  });

  it('QA400-FE-15 clears previous UI permissions when its session cookie expires', async () => {
    const { auth, requests } = fixture();
    auth.context.set(credentials);
    const result = auth.restore();
    requests.expectOne('/auth/refresh').flush(null, { status: 401, statusText: 'Unauthorized' });
    await expect(result).resolves.toBeNull();
    expect(auth.can('documents:read')).toBe(false);
    expect(auth.context()).toBeNull();
    requests.verify();
  });

  it('QA400-FE-16 clears in-memory identity and token when the context cannot be loaded', async () => {
    const { auth, requests, applyProfileLocale } = fixture();
    auth.context.set(credentials);
    setAccessToken('access');
    const result = auth.restore();
    requests.expectOne('/access-control/context?include_account=true').flush(null, { status: 503, statusText: 'Unavailable' });
    await expect(result).resolves.toBeNull();
    expect(getAccessToken()).toBeNull();
    expect(auth.context()).toBeNull();
    expect(applyProfileLocale).not.toHaveBeenCalled();
    requests.verify();
  });

  it('QA400-FE-17 waits for MFA after password success before fetching permissions', async () => {
    const { auth, requests } = fixture();
    const login = auth.login('qa@example.test', 'synthetic-password', 'fixture-turnstile');
    const request = requests.expectOne('/auth/login');
    expect(request.request.body).toEqual({
      email: 'qa@example.test', password: 'synthetic-password', turnstile_token: 'fixture-turnstile',
    });
    const challenge = { mfa_required: true, mfa_ticket: 'ticket', expires_in: 60 };
    request.flush(challenge);

    await expect(login).resolves.toEqual(challenge);
    expect(auth.context()).toBeNull();
    expect(getAccessToken()).toBeNull();
    requests.expectNone('/access-control/context?include_account=true');
    requests.verify();
  });

  it('QA400-FE-18 loads permissions after a successful MFA challenge only', async () => {
    const { auth, requests } = fixture();
    const login = auth.completeMfa('ticket', '123456');
    const request = requests.expectOne('/auth/mfa/challenge');
    expect(request.request.body).toEqual({ mfa_ticket: 'ticket', code: '123456' });
    request.flush({ access_token: 'verified' });
    await Promise.resolve();
    const context = requests.expectOne('/access-control/context?include_account=true');
    expect(context.request.headers.get('Authorization')).toBe('Bearer verified');
    context.flush(credentials);

    await expect(login).resolves.toEqual(credentials);
    expect(auth.can('documents:read')).toBe(true);
    expect(auth.can('documents:write')).toBe(false);
    requests.verify();
  });

  it('QA400-FE-19 leaves permissions and the token empty when the MFA code is refused', async () => {
    const { auth, requests } = fixture();
    const denied = auth.completeMfa('ticket', '654321');
    requests.expectOne('/auth/mfa/challenge').flush(null, { status: 422, statusText: 'Invalid code' });

    await expect(denied).rejects.toMatchObject({ status: 422 });
    expect(getAccessToken()).toBeNull();
    expect(auth.context()).toBeNull();
    requests.expectNone('/access-control/context?include_account=true');
    requests.verify();
  });

  it('QA400-FE-20 clears cached data even when the server does not complete logout', async () => {
    const { auth, requests } = fixture();
    auth.context.set(credentials);
    setAccessToken('access');
    const logout = auth.logout();
    requests.expectOne('/auth/logout').flush(null, { status: 503, statusText: 'Unavailable' });

    await expect(logout).rejects.toMatchObject({ status: 503 });
    expect(auth.context()).toBeNull();
    expect(getAccessToken()).toBeNull();
    requests.verify();
  });

  it('QA400-FE-21 opens an eligible workspace when multiple paid plans are selectable', () => {
    const tenants: TenantItem[] = [
      { ...workspace, workspace_selectable: false },
      { ...workspace, id: 'branch', slug: 'branch-path', workspace_selectable: true },
      { ...workspace, id: 'another', slug: 'another-path', workspace_selectable: true },
    ];
    expect(accountLandingUrl(tenants, 'account')).toBe('/t/branch-path/a/account/dashboard');
  });

  it('QA400-FE-22 ignores an older refresh that finishes after a new login', () => {
    const { http, requests } = fixture();
    const failed = vi.fn();
    const declined = vi.fn();
    setAccessToken('expired');
    http.get('/documents').subscribe({ error: failed });
    http.get('/tenants').subscribe({ error: declined });
    const delayed = requests.expectOne('/tenants');
    requests.expectOne('/documents').flush(null, { status: 401, statusText: 'Unauthorized' });
    const refresh = requests.expectOne('/auth/refresh');
    setAccessToken('new-login');
    refresh.flush({ access_token: 'older-session' });

    const staleRetries = requests.match('/documents');
    for (const retry of staleRetries) retry.flush([]);
    expect(getAccessToken()).toBe('new-login');
    expect(staleRetries).toHaveLength(0);
    expect(failed).toHaveBeenCalledWith(expect.objectContaining({ status: 401 }));

    delayed.flush(null, { status: 401, statusText: 'Unauthorized' });
    const lateRenewals = requests.match('/auth/refresh');
    for (const inappropriate of lateRenewals) {
      inappropriate.flush(null, { status: 401, statusText: 'Unauthorized' });
    }
    expect(lateRenewals).toHaveLength(0);
    expect(declined).toHaveBeenCalledWith(expect.objectContaining({ status: 401 }));
    expect(getAccessToken()).toBe('new-login');
    requests.verify();
  });

  it('QA400-FE-23 treats the legacy active plan as Essential while showing the other plans', () => {
    const billing = {
      account: () => ({ status: 'active', current_product_code: 'rubrica_mvp' }),
      selectedTenant: () => ({ kind: 'personal' }),
      planSelectable: BillingPageComponent.prototype.planSelectable,
    } as unknown as BillingPageComponent;
    expect(BillingPageComponent.prototype.availablePlans.call(billing)).toEqual(['rubrica_intermediate', 'rubrica_team']);
  });

  it('QA400-FE-24 selects the updated signed PDF after the first signature in a round', () => {
    const signing = {
      context: () => ({ request: { status: 'open', signed_count: 1, signer_count: 2 } }),
    } as unknown as SigningPageComponent;
    expect(SigningPageComponent.prototype.documentEndpoint.call(signing)).toBe('signed-document');
  });
});
