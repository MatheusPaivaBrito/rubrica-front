import { Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { FeedbackService } from '../core/feedback.service';
import { I18nService, Locale, MessageKey } from '../core/i18n.service';
import { AccountIdentifier, TenantAccessState, TenantItem } from '../core/models';
import { SUPPORTED_COUNTRIES } from '../core/countries';
import { RubricaSelectComponent } from '../components/rubrica-select.component';

interface ReactivationCopy {
  newDocument: string; chooseDocument: string; loading: string; eyebrow: string; title: string; help: string; suspended: string;
  noActiveWorkspace: string; noPersonalWorkspace: string; invitation: string; personalInvitation: string; workspaceName: string; create: string; logout: string; personal: string;
}

@Component({
  standalone: true,
  imports: [FormsModule, RubricaSelectComponent],
  template: `
    <main class="login-layout"><section class="card reactivation-card">
      <img class="reactivation-logo" src="icons/rubrica-brand/lockup/192x192/rubrica-lockup-primary-192x192.png" alt="Rubrica Signature" />
      @if (loading()) { <p class="notice">{{ text().loading }}</p> }
      @else {
        <p class="eyebrow">{{ text().eyebrow }}</p>
        <h1>{{ text().title }}</h1>
        <p class="muted">{{ state()?.active_tenant_count ? text().noPersonalWorkspace : state()?.suspended_tenants?.length ? text().help : text().noActiveWorkspace }}</p>
        @if (state()?.suspended_tenants?.length) {
          <div class="suspended-list">
            @for (tenant of state()!.suspended_tenants; track tenant.tenant_id) {
              <div><strong>{{ tenant.tenant_name }}</strong><span>{{ text().suspended }}</span></div>
            }
          </div>
        }
        <div class="reactivation-actions">
          <div class="notice">{{ text().invitation }}</div>
          @if (state()?.can_create_personal_tenant) {
            <form class="form" (ngSubmit)="createPersonal()">
              <p>{{ text().personalInvitation }}</p>
              <label>{{ text().workspaceName }}<input name="workspaceName" [(ngModel)]="workspaceName" required minlength="2" maxlength="160" /></label>
              <div class="form-field">
                <span class="field-label">{{ i18n.text('registrationCountry') }}</span>
                <app-rubrica-select [value]="accountCountry" [options]="countryOptions()" [fitViewport]="true"
                  [ariaLabel]="i18n.text('registrationCountry')" [disabled]="submitting()" (valueChange)="accountCountry = $event" />
              </div>
              @if (identifiers().length) {
                <div class="form-field">
                  <span class="field-label">{{ text().chooseDocument }}</span>
                  <app-rubrica-select [value]="identifierChoice" [options]="identifierOptions()" [fitViewport]="true"
                    [ariaLabel]="text().chooseDocument" [disabled]="submitting()" (valueChange)="identifierChoice = $event" />
                </div>
              }
              @if (!identifiers().length || identifierChoice === 'new') {
                <div class="form-field">
                  <span class="field-label">{{ i18n.text('documentCountry') }}</span>
                  <app-rubrica-select [value]="documentCountry" [options]="countryOptions()" [fitViewport]="true"
                    [ariaLabel]="i18n.text('documentCountry')" [disabled]="submitting()" (valueChange)="setDocumentCountry($event)" />
                </div>
                @if (documentCountry) {
                  <div class="form-field">
                    <span class="field-label">{{ i18n.text('documentType') }}</span>
                    <app-rubrica-select [value]="documentType" [options]="documentOptions()" [fitViewport]="true"
                      [ariaLabel]="i18n.text('documentType')" [disabled]="submitting()" (valueChange)="documentType = $event; documentValue = ''" />
                  </div>
                  <label>{{ i18n.text('documentNumber') }}
                    <input name="documentValue" [(ngModel)]="documentValue" [disabled]="submitting()" required minlength="4" maxlength="80" autocomplete="off" />
                  </label>
                }
              }
              <button class="button" [disabled]="submitting() || !ready()">{{ submitting() ? '…' : text().create }}</button>
            </form>
          }
          <button class="button secondary full-width" type="button" (click)="logout()">{{ text().logout }}</button>
        </div>
      }
    </section></main>
  `,
  styles: [`
    .reactivation-card{width:min(560px,100%)}
    .reactivation-logo{display:block;width:175px;height:70px;object-fit:cover;margin:0 auto 1.5rem}
    .suspended-list{display:grid;gap:.65rem;margin:1.25rem 0}
    .suspended-list div{display:flex;justify-content:space-between;gap:1rem;padding:.9rem 1rem;border:1px solid #e6ccd0;border-radius:10px;background:#fff9f9}
    .suspended-list span{color:#9f1d35;font-weight:700}
    .reactivation-actions { display: grid; gap: 1rem; }
    .reactivation-actions > .notice, .reactivation-actions > .form { margin: 0; }
    .reactivation-actions .form p { margin: 0; }
  `],
})
export class AccountReactivationPageComponent implements OnInit {
  readonly loading = signal(true);
  readonly submitting = signal(false);
  readonly state = signal<TenantAccessState | null>(null);
  workspaceName = '';
  accountCountry = '';
  readonly identifiers = signal<AccountIdentifier[]>([]);
  identifierChoice = '';
  documentCountry = '';
  documentType = '';
  documentValue = '';

  countryOptions() {
    return [
      { value: '', label: this.i18n.text('chooseCountry'), disabled: true },
      ...SUPPORTED_COUNTRIES.map(item => ({ value: item.code, label: this.i18n.text(item.nameKey) })),
    ];
  }

  identifierOptions() {
    return [
      { value: '', label: this.text().chooseDocument, disabled: true },
      ...this.identifiers().map(item => ({ value: item.id, label: `${item.issuing_country} · ${item.identifier_type} ${item.masked_display}` })),
      { value: 'new', label: this.text().newDocument },
    ];
  }

  documentOptions() {
    const passport = { value: 'PASSPORT', label: 'passport' } as const;
    const local: Record<string, { value: string; label: MessageKey }[]> = {
      BR: [{ value: 'BR_CPF', label: 'cpf' }],
      PT: [{ value: 'PT_NIF', label: 'nif' }],
      JP: [{ value: 'RESIDENCE_CARD', label: 'residenceCard' }, { value: 'DRIVER_LICENSE', label: 'driverLicense' }],
      US: [{ value: 'NATIONAL_ID', label: 'nationalId' }, { value: 'DRIVER_LICENSE', label: 'driverLicense' }],
      ES: [{ value: 'NATIONAL_ID', label: 'nationalId' }, { value: 'RESIDENCE_CARD', label: 'residenceCard' }],
    };
    return [...(local[this.documentCountry] ?? []), passport].map(option => ({ value: option.value, label: this.i18n.text(option.label) }));
  }

  setDocumentCountry(country: string) {
    this.documentCountry = country;
    this.documentType = this.documentOptions()[0].value;
    this.documentValue = '';
  }

  ready(): boolean {
    if (this.workspaceName.trim().length < 2 || !this.accountCountry) return false;
    if (this.identifiers().some(item => item.id === this.identifierChoice)) return true;
    return (!this.identifiers().length || this.identifierChoice === 'new') &&
      Boolean(this.documentCountry && this.documentType && this.documentValue.trim().length >= 4);
  }

  constructor(
    private readonly api: ApiService,
    private readonly auth: AuthService,
    private readonly router: Router,
    private readonly feedback: FeedbackService,
    readonly i18n: I18nService,
  ) {}

  async ngOnInit(): Promise<void> {
    const context = await this.auth.restore();
    if (!context) { await this.router.navigate(['/login']); return; }
    if (context.mfa_setup_required) { await this.router.navigate(['/security']); return; }
    try {
      const tenants = await firstValueFrom(this.api.get<TenantItem[]>('/tenants'));
      if (tenants.some(tenant => tenant.kind !== 'business')) { await this.router.navigateByUrl(await this.auth.dashboardUrl(), { replaceUrl: true }); return; }
      const state = await firstValueFrom(this.api.get<TenantAccessState>('/tenants/access-state'));
      if (state.can_create_personal_tenant) {
        const identifiers = await firstValueFrom(this.api.get<AccountIdentifier[]>('/users/me/identifiers'));
        this.identifiers.set(identifiers.filter(item => item.verification_status !== 'legacy' && item.identifier_type !== 'BR_CNPJ'));
      }
      this.state.set(state);
      this.workspaceName = context.subject.split('@')[0] || this.text().personal;
    } catch (error) { await this.feedback.error(error); }
    finally { this.loading.set(false); }
  }

  async createPersonal(): Promise<void> {
    const state = this.state();
    if (!state?.can_create_personal_tenant || this.submitting() || !this.ready()) return;
    const previous = state.suspended_tenants[0];
    this.submitting.set(true);
    try {
      if (!this.identifiers().some(item => item.id === this.identifierChoice)) {
        const identifier = await firstValueFrom(this.api.post<AccountIdentifier>('/users/me/identifiers', {
          issuing_country: this.documentCountry,
          identifier_type: this.documentType,
          value: this.documentValue.trim(),
        }));
        this.identifiers.update(items => [...items, identifier]);
        this.identifierChoice = identifier.id;
        this.documentValue = '';
      }
      await firstValueFrom(this.api.post<TenantItem>('/tenants/personal-after-suspension', {
        name: this.workspaceName.trim(),
        default_locale: previous?.default_locale ?? this.i18n.locale(),
        country_code: this.accountCountry,
        identifier_id: this.identifierChoice,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      }));
      await this.router.navigateByUrl(await this.auth.dashboardUrl(), { replaceUrl: true });
    } catch (error) { await this.feedback.error(error); }
    finally { this.submitting.set(false); }
  }

  async logout(): Promise<void> { await this.auth.logout(); await this.router.navigate(['/login']); }

  text(): ReactivationCopy {
    const copy: Record<Locale, ReactivationCopy> = {
      'pt-BR': { newDocument: 'Cadastrar outro documento', chooseDocument: 'Escolha um documento pessoal', loading:'Carregando sua conta…', eyebrow:'ACESSO À CONTA', title:'Escolha como continuar', help:'Seu acesso ao espaço empresarial foi suspenso após uma mudança de plano. Seus dados e o histórico desse espaço continuam preservados.', suspended:'Acesso suspenso', noActiveWorkspace:'Sua conta está sem um workspace ativo.', noPersonalWorkspace:'Você pode criar seu workspace pessoal e manter o acesso à empresa.', invitation:'Para voltar ao mesmo tenant ou entrar em outro, um administrador precisa reativar ou convidar esta conta.', personalInvitation:'Você também pode criar agora um espaço pessoal independente.', workspaceName:'Nome do novo espaço pessoal', create:'Criar meu espaço pessoal', logout:'Sair', personal:'Minha conta' },
      en: { newDocument: 'Register another document', chooseDocument: 'Choose a personal document', loading:'Loading your account…', eyebrow:'ACCOUNT ACCESS', title:'Choose how to continue', help:'Your access to the business workspace was suspended after a plan change. Its data and history remain preserved.', suspended:'Access suspended', noActiveWorkspace:'Your account has no active workspace.', noPersonalWorkspace:'Create a personal workspace to use alongside your company workspace.', invitation:'To return to the same tenant or join another one, an administrator must reactivate or invite this account.', personalInvitation:'You can also create an independent personal workspace now.', workspaceName:'New personal workspace name', create:'Create my personal workspace', logout:'Sign out', personal:'My account' },
      es: { newDocument: 'Registrar otro documento', chooseDocument: 'Elige un documento personal', loading:'Cargando tu cuenta…', eyebrow:'ACCESO A LA CUENTA', title:'Elige cómo continuar', help:'Tu acceso al espacio empresarial fue suspendido después de un cambio de plan. Sus datos e historial se conservan.', suspended:'Acceso suspendido', noActiveWorkspace:'Tu cuenta no tiene un espacio de trabajo activo.', noPersonalWorkspace:'Crea un espacio personal y conserva el acceso a la empresa.', invitation:'Para volver al mismo tenant o entrar en otro, un administrador debe reactivar o invitar esta cuenta.', personalInvitation:'También puedes crear un espacio personal independiente.', workspaceName:'Nombre del nuevo espacio personal', create:'Crear mi espacio personal', logout:'Salir', personal:'Mi cuenta' },
      'ja-JP': { newDocument: '別の書類を登録', chooseDocument: '本人確認書類を選択', loading:'アカウントを読み込んでいます…', eyebrow:'アカウントアクセス', title:'続行方法を選択', help:'プラン変更により企業ワークスペースへのアクセスが停止されました。データと履歴は保持されています。', suspended:'アクセス停止中', noActiveWorkspace:'有効なワークスペースがありません。', noPersonalWorkspace:'会社のワークスペースへのアクセスを保持したまま、個人用スペースを作成できます。', invitation:'同じテナントに戻るか別のテナントに参加するには、管理者による再有効化または招待が必要です。', personalInvitation:'個人ワークスペースを作成することもできます。', workspaceName:'新しい個人ワークスペース名', create:'個人ワークスペースを作成', logout:'ログアウト', personal:'マイアカウント' },
    };
    return copy[this.i18n.locale()];
  }
}
