import { HttpClient } from '@angular/common/http';
import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { getAccessToken, setAccessToken } from './api-auth.interceptor';
import { I18nService } from './i18n.service';
import { TenantItem } from './models';

export interface AccessContext {
  version: number;
  subject: string;
  account_public_slug: string;
  account_profile?: { name: string | null; document_type: string | null; document_masked: string | null } | null;
  preferred_locale: 'pt-BR' | 'en' | 'es' | 'ja-JP';
  mfa_enabled: boolean;
  mfa_setup_required: boolean;
  roles: string[];
  permission_keys: string[];
}

interface LoginResponse { access_token: string; }
export interface MfaChallenge { mfa_required: true; mfa_ticket: string; expires_in: number; }

export function tenantDashboardUrl(tenant: Pick<TenantItem, 'slug' | 'kind'>, accountPublicSlug: string): string {
  const account = encodeURIComponent(accountPublicSlug);
  return tenant.kind === 'business'
    ? `/t/${encodeURIComponent(tenant.slug)}/a/${account}/dashboard`
    : `/a/${account}/dashboard`;
}

export function accountLandingUrl(tenants: TenantItem[], accountPublicSlug: string): string {
  const selectable = tenants.filter(tenant => tenant.workspace_selectable === true);
  const tenant = selectable[0] ?? tenants[0];
  return tenant ? tenantDashboardUrl(tenant, accountPublicSlug) : '/reactivate-account';
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  readonly context = signal<AccessContext | null>(null);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  constructor(private readonly http: HttpClient, private readonly i18n: I18nService) {}

  async login(email: string, password: string, turnstileToken?: string): Promise<AccessContext | MfaChallenge> {
    const response = await firstValueFrom(this.http.post<LoginResponse | MfaChallenge>('/auth/login', { email, password, turnstile_token: turnstileToken || null }));
    if ('mfa_required' in response) return response;
    setAccessToken(response.access_token);
    return this.loadContext();
  }

  async completeMfa(mfaTicket: string, code: string): Promise<AccessContext> {
    const response = await firstValueFrom(this.http.post<LoginResponse>('/auth/mfa/challenge', {
      mfa_ticket: mfaTicket,
      code,
    }));
    setAccessToken(response.access_token);
    return this.loadContext();
  }

  async restore(): Promise<AccessContext | null> {
    if (!this.browser) return null;
    try {
      if (!getAccessToken()) {
        const response = await firstValueFrom(this.http.post<LoginResponse>('/auth/refresh', {}));
        setAccessToken(response.access_token);
      }
      return await this.loadContext();
    } catch {
      setAccessToken(null);
      this.context.set(null);
      return null;
    }
  }

  async logout(): Promise<void> {
    try { await firstValueFrom(this.http.post('/auth/logout', {})); }
    finally {
      setAccessToken(null);
      this.context.set(null);
    }
  }

  can(permission: string): boolean {
    const permissions = this.context()?.permission_keys ?? [];
    return permissions.includes('*') || permissions.includes(permission);
  }

  refreshContext(): Promise<AccessContext> { return this.loadContext(); }

  async dashboardUrl(): Promise<string> {
    try {
      const tenants = await firstValueFrom(this.http.get<TenantItem[]>('/tenants'));
      const accountPublicSlug = this.context()?.account_public_slug;
      return accountPublicSlug ? accountLandingUrl(tenants, accountPublicSlug) : '/dashboard';
    } catch {
      return '/dashboard';
    }
  }

  private async loadContext(): Promise<AccessContext> {
    const context = await firstValueFrom(this.http.get<AccessContext>('/access-control/context?include_account=true'));
    this.context.set(context);
    this.i18n.applyProfileLocale(context.preferred_locale);
    return context;
  }
}
