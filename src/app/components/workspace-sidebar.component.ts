import { maskedCompanyDocument } from '../core/identity-documents';
import { Component, HostListener, Input, OnChanges, SimpleChanges, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { ApiService } from '../core/api.service';
import { AuthService, tenantDashboardUrl } from '../core/auth.service';
import { I18nService } from '../core/i18n.service';
import { BillingAccount, TenantItem } from '../core/models';
import { settingsMenuCache } from '../core/settings-menu-cache';
import { teamCopy } from '../core/team-copy';
import { RubricaSelectComponent, RubricaSelectOption } from './rubrica-select.component';
import { LanguagePickerComponent } from './language-picker.component';

@Component({
  selector: 'app-workspace-sidebar', standalone: true, imports: [RouterLink, RouterLinkActive, LanguagePickerComponent, RubricaSelectComponent],
  template: `@if (tenant) {
    <header class="mobile-workspace-topbar">
      <button type="button" class="mobile-sidebar-toggle" [attr.aria-label]="copy().openMenu" [attr.aria-expanded]="mobileOpen()" (click)="openMobile()">
        <i class="bi bi-list" aria-hidden="true"></i>
      </button>
      <img src="icons/rubrica-brand/lockup/384x384/rubrica-lockup-inverse-384x384.png" alt="Rubrica Signature" />
    </header>
    @if (mobileOpen()) {
      <button type="button" class="workspace-sidebar-backdrop" [attr.aria-label]="copy().closeMenu" (click)="closeMobile()"></button>
    }
    <aside class="workspace-sidebar" [class.mobile-open]="mobileOpen()" [attr.aria-label]="copy().nav">
      <button type="button" class="mobile-sidebar-close" [attr.aria-label]="copy().closeMenu" (click)="closeMobile()"><i class="bi bi-x-lg" aria-hidden="true"></i></button>
      <div class="sidebar-main">
        <a class="sidebar-brand" [routerLink]="url('dashboard')" aria-label="Rubrica Signature" (click)="closeMobile()">
          <img src="icons/rubrica-brand/lockup/384x384/rubrica-lockup-inverse-384x384.png" alt="Rubrica Signature" />
        </a>
        <div class="sidebar-account">
          <span>{{ i18n.text('account') }}</span>
          <strong>{{ auth.context()?.account_profile?.name || tenant.name }}</strong>
          <small>{{ auth.context()?.subject }}</small>
          @if (auth.context()?.account_profile; as profile) {
            @if (profile.document_masked) {
              <small>{{ accountDocumentLabel(profile.document_type) }}: {{ profile.document_masked }}</small>
            }
          }
          @if (tenant.kind === 'business') {
            <div class="sidebar-company">
              <span>{{ companyLabel() }}</span>
              <small [title]="tenant.legal_name || tenant.name">{{ legalNameLabel() }}: {{ tenant.legal_name || tenant.name }}</small>
              @if (tenant.registration_masked) { <small>{{ registrationLabel(tenant) }}</small> }
            </div>
          }
        </div>
        @if (needsPersonalWorkspace()) {
          <a class="sidebar-action" routerLink="/reactivate-account" (click)="closeMobile()">
            <i class="bi bi-person-plus" aria-hidden="true"></i><span>{{ createPersonalLabel() }}</span>
          </a>
        }
        <nav class="sidebar-navigation" [attr.aria-label]="copy().nav">
          <a [routerLink]="url('dashboard')" routerLinkActive="selected" ariaCurrentWhenActive="page" (click)="closeMobile()"><i class="bi bi-grid-1x2" aria-hidden="true"></i><span>{{ copy().dashboard }}</span></a>
          @if (showTeam()) { <a [routerLink]="url('team')" routerLinkActive="selected" ariaCurrentWhenActive="page" (click)="closeMobile()"><i class="bi bi-people" aria-hidden="true"></i><span>{{ copy().team }}</span></a> }
          <div class="sidebar-settings" [class.open]="settingsOpen()">
            <button type="button" class="sidebar-action sidebar-settings-toggle" [class.selected]="settingsActive()" [attr.aria-expanded]="settingsOpen()" [attr.aria-busy]="settingsLoading()" [disabled]="settingsLoading()" (click)="toggleSettings()">
              <i class="bi bi-gear" aria-hidden="true"></i><span>{{ settingsLabel() }}</span><i class="bi bi-chevron-down sidebar-settings-chevron" aria-hidden="true"></i>
            </button>
            @if (settingsOpen()) {
              <div class="sidebar-settings-menu">
                @if (tenant.role === 'admin') { <a [routerLink]="url('plan')" routerLinkActive="selected" ariaCurrentWhenActive="page" (click)="closeMobile()"><i class="bi bi-credit-card" aria-hidden="true"></i><span>{{ i18n.text('billing') }}</span></a> }
                @if (canEditIdentity()) {
                  <a [routerLink]="url('identity')" routerLinkActive="selected" ariaCurrentWhenActive="page" (click)="closeMobile()"><i class="bi bi-palette" aria-hidden="true"></i><span>{{ stampIdentityLabel() }}</span></a>
                }
                <button type="button" class="sidebar-action" (click)="accountDocuments()"><i class="bi bi-person-vcard" aria-hidden="true"></i><span>{{ i18n.text('accountDocuments') }}</span></button>
                <button type="button" class="sidebar-action" [class.selected]="securityActive()" (click)="security()"><i class="bi bi-shield-lock" aria-hidden="true"></i><span>{{ i18n.text('dashboardSecurity') }}</span></button>
                @if (workspaces().length > 1) {
                  <div class="sidebar-settings-workspace">
                    <span class="sidebar-picker-label">{{ workspaceLabel() }}</span>
                    <app-rubrica-select menuGroup="sidebar-preferences" [fitViewport]="true" [ariaLabel]="workspaceLabel()" [value]="tenant.id"
                      [options]="workspaceOptions(tenant)" (valueChange)="switchWorkspace($event)" />
                  </div>
                }
                <div class="sidebar-settings-language">
                  <span class="sidebar-picker-label">{{ changeLanguageLabel() }}</span>
                  <app-language-picker menuGroup="sidebar-preferences" [fitViewport]="true" />
                </div>
              </div>
            }
          </div>
        </nav>
      </div>
      <div class="sidebar-tools">
        <button type="button" class="sidebar-action" (click)="logout()"><i class="bi bi-box-arrow-right" aria-hidden="true"></i><span>{{ i18n.text('logout') }}</span></button>
      </div>
    </aside>
  }`,

})
export class WorkspaceSidebarComponent implements OnChanges {
  registrationLabel(tenant: TenantItem): string { return maskedCompanyDocument(tenant, this.i18n.locale()); }
  @Input() tenant?: TenantItem;
  @Input() availableWorkspaces?: TenantItem[];
  @Input() workspaceBilling?: BillingAccount | null;
  readonly auth = inject(AuthService);
  readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  private readonly api = inject(ApiService);
  readonly showTeam = signal(false);
  readonly canEditIdentity = signal(false);
  readonly workspaces = signal<TenantItem[]>([]);
  readonly needsPersonalWorkspace = signal(false);
  private workspaceRequest = 0;
  readonly billingAccount = signal<BillingAccount | null>(null);
  readonly mobileOpen = signal(false);
  readonly settingsOpen = signal(false);
  readonly settingsLoading = signal(false);
  private settingsRequest = 0;
  async ngOnChanges(changes: SimpleChanges) {
    const tenantChange = changes['tenant'];
    if (tenantChange && tenantChange.previousValue?.id !== tenantChange.currentValue?.id) {
      this.settingsRequest++;
      this.settingsOpen.set(false);
      this.settingsLoading.set(false);
      this.canEditIdentity.set(false);
    }
    const request = ++this.workspaceRequest;
    const tenant = this.tenant;
    this.showTeam.set(false);
    this.billingAccount.set(null);
    this.workspaces.set([]);
    this.needsPersonalWorkspace.set(false);
    if (!tenant) return;

    try {
      const workspaces = this.availableWorkspaces ??
        await firstValueFrom(this.api.get<TenantItem[]>('/tenants'));
      if (request !== this.workspaceRequest) return;
      this.workspaces.set(workspaces.filter(workspace => workspace.workspace_selectable === true));
      this.needsPersonalWorkspace.set(workspaces.length > 0 && workspaces.every(workspace => workspace.kind === 'business'));
    } catch {
      if (request !== this.workspaceRequest) return;
    }
    if (tenant.role !== 'admin') return;

    try {
      const account = this.workspaceBilling === undefined
        ? await firstValueFrom(this.api.get<BillingAccount>(`/billing/tenants/${tenant.id}/account`))
        : this.workspaceBilling;
      if (!account || request !== this.workspaceRequest) return;
      const paid = account.status === 'active' || account.status === 'past_due';
      this.billingAccount.set(account);
      this.showTeam.set(account.complimentary_lifetime || (paid && ['rubrica_intermediate', 'rubrica_team'].includes(account.current_product_code ?? '')));
    } catch { /* Leave billing navigation hidden when its account is unavailable. */ }
  }
  createPersonalLabel(): string {
    return ({ 'pt-BR': 'Criar espaço pessoal', en: 'Create personal workspace', es: 'Crear espacio personal', 'ja-JP': '個人用ワークスペースを作成' })[this.i18n.locale()];
  }
  changeLanguageLabel(): string {
    return ({ 'pt-BR': 'Trocar de idioma', en: 'Change language', es: 'Cambiar de idioma', 'ja-JP': '言語を変更' })[this.i18n.locale()];
  }
  workspaceLabel(): string {
    return ({ 'pt-BR': 'Trocar de workspace', en: 'Switch workspace', es: 'Cambiar de espacio', 'ja-JP': 'ワークスペースを切り替え' })[this.i18n.locale()];
  }
  workspaceOptions(current: TenantItem): RubricaSelectOption[] {
    const options: RubricaSelectOption[] = this.workspaces().map(workspace => ({ value: workspace.id, label: workspace.name }));
    if (!options.some(option => option.value === current.id)) {
      options.unshift({ value: current.id, label: current.name, disabled: true });
    }
    return options;
  }
  switchWorkspace(workspaceId: string) {
    const workspace = this.workspaces().find(item => item.id === workspaceId);
    const slug = this.auth.context()?.account_public_slug;
    if (workspace && slug && workspace.id !== this.tenant?.id) {
      // Reload the dashboard so the previous workspace's documents cannot linger.
      window.location.assign(tenantDashboardUrl(workspace, slug));
    }
  }
  copy() { return teamCopy[this.i18n.locale()]; }
  openMobile() { this.mobileOpen.set(true); }
  closeMobile() { this.mobileOpen.set(false); }
  async toggleSettings(): Promise<void> {
    const tenant = this.tenant;
    if (!tenant || this.settingsLoading()) return;
    if (this.settingsOpen()) {
      this.settingsOpen.set(false);
      return;
    }
    if (tenant.kind !== 'business') {
      this.settingsOpen.set(true);
      return;
    }

    const request = ++this.settingsRequest;
    this.settingsLoading.set(true);
    const account = this.auth.context()?.account_public_slug;
    const scope = account && { account, workspace: tenant.id };
    let canEditIdentity = scope
      ? await settingsMenuCache({ type: 'RUBRICA_SETTINGS_READ', ...scope })
      : null;
    if (request !== this.settingsRequest) return;
    if (canEditIdentity === null) {
      try {
        const identity = await firstValueFrom(this.api.get<{ can_edit: boolean }>(`/tenants/${tenant.id}/stamp-identity`));
        canEditIdentity = identity.can_edit === true;
        if (scope && account === this.auth.context()?.account_public_slug) {
          void settingsMenuCache({ type: 'RUBRICA_SETTINGS_WRITE', ...scope, canEditIdentity });
        }
      } catch {
        // Open settings with the options that do not depend on this permission.
      }
    }
    if (request !== this.settingsRequest) return;
    this.canEditIdentity.set(canEditIdentity === true && account === this.auth.context()?.account_public_slug);
    this.settingsOpen.set(true);
    this.settingsLoading.set(false);
  }
  @HostListener('document:keydown.escape') onEscape() { this.closeMobile(); }
  url(page: 'dashboard' | 'team' | 'plan' | 'identity'): string {
    const slug = this.auth.context()?.account_public_slug;
    return this.tenant && slug ? tenantDashboardUrl(this.tenant, slug).replace(/dashboard$/, page) : `/${page}`;
  }
  accountDocuments() { this.closeMobile(); return this.router.navigate(['/account/documents']); }
  security() { this.closeMobile(); return this.router.navigate(['/security']); }
  settingsActive() { return this.router.url.includes('/plan') || this.router.url.split('?')[0].endsWith('/identity') || this.securityActive(); }
  securityActive() { return this.router.url.startsWith('/security'); }
  settingsLabel(): string { return ({ 'pt-BR':'Configurações', en:'Settings', es:'Configuración', 'ja-JP':'設定' })[this.i18n.locale()]; }
  stampIdentityLabel(): string { return ({ 'pt-BR':'Identidade visual', en:'Visual identity', es:'Identidad visual', 'ja-JP':'ブランド設定' })[this.i18n.locale()]; }
  async logout() { this.closeMobile(); await this.auth.logout(); await this.router.navigate(['/login']); }
  accountDocumentLabel(type: string | null): string {
    if (type === 'BR_CPF') return 'CPF';
    if (type === 'PT_NIF') return 'NIF';
    if (type === 'PASSPORT') return this.i18n.text('passport');
    return this.i18n.text('documentNumber');
  }
  companyLabel(): string { return ({ 'pt-BR':'Empresa', en:'Company', es:'Empresa', 'ja-JP':'法人' })[this.i18n.locale()]; }
  legalNameLabel(): string { return ({ 'pt-BR':'Razão social', en:'Legal name', es:'Razón social', 'ja-JP':'法人名' })[this.i18n.locale()]; }
}
