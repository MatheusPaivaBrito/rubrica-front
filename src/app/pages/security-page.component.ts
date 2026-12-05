import { Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import QRCode from 'qrcode';
import { firstValueFrom } from 'rxjs';
import Swal from 'sweetalert2';

import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { FeedbackService } from '../core/feedback.service';
import { I18nService } from '../core/i18n.service';
import { countryOptions, documentInput, formatDocument, identityDocumentLabel, personalDocumentOptions } from '../core/identity-documents';
import { RubricaSelectComponent } from '../components/rubrica-select.component';
import { AccountIdentifier } from '../core/models';
import { LanguagePickerComponent } from '../components/language-picker.component';
import { OneTimeCodeComponent } from '../components/one-time-code.component';
import { PasswordFieldComponent } from '../components/password-field.component';

interface MfaStatus { enabled: boolean; required_by_policy: boolean; setup_required: boolean; recovery_codes_remaining: number; }
interface MfaSetup { secret: string; provisioning_uri: string; }
interface RecoveryCodes { recovery_codes: string[]; }

@Component({
  standalone: true,
  imports: [FormsModule, LanguagePickerComponent, OneTimeCodeComponent, PasswordFieldComponent, RubricaSelectComponent],
  template: `
    <main class="settings-shell">
      <header class="settings-top"><button type="button" class="brand-logo brand-button" aria-label="Rubrica" (click)="returnToDashboard()"><img src="icons/rubrica-brand/lockup/192x192/rubrica-lockup-primary-192x192.png" alt="Rubrica Signature" /></button><div class="button-row"><app-language-picker />@if (status() && !status()?.setup_required) { <button class="button secondary" (click)="returnToDashboard()">{{ i18n.text('backDashboard') }}</button> }<button class="button secondary" (click)="logout()">{{ i18n.text('logout') }}</button></div></header>
      <section class="settings-card card">
        <p class="eyebrow">{{ i18n.text('security') }}</p><h1>Microsoft Authenticator</h1>
        <p class="muted">{{ i18n.text('securityHelp') }}</p>
        @if (loading()) { <p class="notice">{{ i18n.text('loadingSecurity') }}</p> }
        @else if (!status()?.enabled && !setup()) {
          @if (status()?.setup_required) { <p class="notice warning">{{ i18n.text('mfaRequired') }}</p> }
          <div class="button-row"><button class="button" (click)="startSetup()">{{ i18n.text('configureAuthenticator') }}</button></div>
        } @else if (setup()) {
          <p class="notice">{{ i18n.text('mfaSetupFlowHelp') }}</p><div class="setup-grid"><div class="qr-panel"><img [src]="qrCode()" alt="Microsoft Authenticator QR Code" /></div><div><h2>{{ i18n.text('scanQr') }}</h2><p>{{ i18n.text('scanQrHelp') }}</p><p class="secret"><span>{{ i18n.text('manualKey') }}</span><code>{{ setup()!.secret }}</code><small>{{ i18n.text('manualKeyHelp') }}</small></p><h2>{{ i18n.text('confirmCode') }}</h2><form class="form mfa-confirm-form" (ngSubmit)="confirm()"><span class="field-label">{{ i18n.text('sixDigitCode') }}</span><app-one-time-code [(value)]="code" [label]="i18n.text('sixDigitCode')" (completed)="completeSetupCode($event)" /><button class="button" [disabled]="confirming() || code.length !== 6">{{ i18n.text('activateMfa') }}</button></form></div></div>
        } @else {
          <p class="status-ok"><i class="bi bi-shield-check"></i> {{ i18n.text('mfaActive') }}</p>
          <p>{{ i18n.text('recoveryAvailable', { count: status()?.recovery_codes_remaining ?? 0 }) }}</p>
          <hr /><h2>{{ i18n.text('manageMfa') }}</h2><form class="form" (ngSubmit)="regenerate()"><app-password-field name="password" [(ngModel)]="password" [label]="i18n.text('currentPassword')" autocomplete="current-password" required /><label>{{ i18n.text('currentOrRecoveryCode') }}<input name="manageCode" [(ngModel)]="code" required /></label><div class="button-row"><button class="button secondary">{{ i18n.text('generateCodes') }}</button>@if (!status()?.required_by_policy) { <button type="button" class="button danger" (click)="disable()">{{ i18n.text('disableMfa') }}</button> }</div></form>
          @if (status()?.required_by_policy) { <p class="muted">{{ i18n.text('mfaCannotDisable') }}</p> }
        }
        @if (recoveryCodes().length) { <section class="recovery-panel"><h2>{{ i18n.text('saveCodes') }}</h2><p>{{ i18n.text('saveCodesHelp') }}</p><div class="codes">@for (item of recoveryCodes(); track item) { <code>{{ item }}</code> }</div><div class="button-row"><button class="button secondary" (click)="downloadCodes()">{{ i18n.text('downloadCodes') }}</button><button class="button" (click)="returnToDashboard()">{{ i18n.text('backDashboard') }}</button></div></section> }
      </section>
      @if (status() && !status()?.setup_required) {
        <section class="settings-card card" style="margin-top: 1rem">
          <h2>{{ identityText('title') }}</h2>
          <ul>
            @for (item of identifiers(); track item.id) {
              <li>
                {{ item.issuing_country }} · {{ documentLabel(item.identifier_type) }} {{ item.masked_display }}
                @if (item.verification_status === 'needs_review') { <strong>{{ identityText('needsReview') }}</strong> }
                @else if (item.is_preferred) { <strong>{{ identityText('preferred') }}</strong> }
                @else if (item.verification_status !== 'legacy' && item.verification_status !== 'needs_review') {
                  <button type="button" class="button secondary" (click)="preferIdentifier(item.id)" [disabled]="identitySaving()">{{ identityText('makePreferred') }}</button>
                }
              </li>
            }
          </ul>
          <form class="form" (ngSubmit)="addIdentifier()">
            <div class="form-field">
              <span class="field-label">{{ i18n.text('documentCountry') }}</span>
              <app-rubrica-select [value]="identityCountry" [options]="countryOptions()" [ariaLabel]="i18n.text('documentCountry')"
                [fitViewport]="true" (valueChange)="setIdentityCountry($event)" />
            </div>
            @if (identityCountry) {
              <div class="form-field">
                <span class="field-label">{{ i18n.text('documentType') }}</span>
                <app-rubrica-select [value]="identityType" [options]="documentTypes()" [ariaLabel]="i18n.text('documentType')"
                  [fitViewport]="true" (valueChange)="identityType = $event; identityValue = ''" />
              </div>
              <label>{{ i18n.text('documentNumber') }}
                <input name="identityValue" [ngModel]="identityValue" (ngModelChange)="setIdentityValue($event)"
                  required minlength="4" [maxlength]="documentRule().maxLength" [placeholder]="documentRule().placeholder"
                  [attr.inputmode]="documentRule().inputMode" autocomplete="off" />
              </label>
            }
            <button class="button" [disabled]="identitySaving() || !identityCountry || identityValue.trim().length < 4">{{ identityText('add') }}</button>
          </form>
        </section>
      }
    </main>
  `,
  styles: [`.settings-shell{min-height:100dvh;background:#f4f7fb;padding:2rem 2rem max(2rem,env(safe-area-inset-bottom))}.settings-top{max-width:900px;margin:0 auto 1rem;display:flex;justify-content:space-between;align-items:center}.brand-button{border:0;background:transparent;cursor:pointer}.settings-card{max-width:900px;margin:auto;padding:2rem}.setup-grid{display:grid;grid-template-columns:280px 1fr;gap:2rem}.qr-panel{background:white;border:1px solid #dce3ec;border-radius:16px;padding:1rem;display:grid;place-items:center}.qr-panel img{width:100%;max-width:240px}.secret{display:flex;flex-direction:column;gap:.4rem}.secret code,.codes code{background:#edf3f8;padding:.65rem;border-radius:8px}.mfa-confirm-form{scroll-margin-block:20dvh}.mfa-confirm-form .button{min-height:48px}.codes{display:grid;grid-template-columns:repeat(2,1fr);gap:.5rem;margin:1rem 0}.status-ok{color:#087b60;font-weight:800;font-size:1.15rem}.recovery-panel{margin-top:2rem;padding:1.25rem;border:1px solid #f0c36a;background:#fffaf0;border-radius:14px}@media(max-width:700px){.settings-shell{padding:1rem 1rem max(1.25rem,env(safe-area-inset-bottom))}.settings-top{align-items:flex-start;gap:1rem}.settings-top .button-row{justify-content:flex-end}.settings-card{padding:1.25rem}.setup-grid{grid-template-columns:1fr;gap:1.25rem}.qr-panel img{max-width:190px}.mfa-confirm-form{padding:.85rem;border:1px solid #e2e8f0;border-radius:14px;background:#f8fafc}.mfa-confirm-form .button{width:100%}.codes{grid-template-columns:1fr}}`],
})
export class SecurityPageComponent implements OnInit {
  readonly loading = signal(true); readonly confirming = signal(false); readonly status = signal<MfaStatus | null>(null); readonly setup = signal<MfaSetup | null>(null); readonly qrCode = signal(''); readonly recoveryCodes = signal<string[]>([]);
  code = ''; password = '';
  readonly identifiers = signal<AccountIdentifier[]>([]);
  readonly identitySaving = signal(false);
  identityCountry = '';
  identityType = 'PASSPORT';
  identityValue = '';
  constructor(private readonly api: ApiService, private readonly auth: AuthService, private readonly route: ActivatedRoute, private readonly router: Router, private readonly feedback: FeedbackService, readonly i18n: I18nService) {}
  async ngOnInit() { if (!await this.auth.restore()) { await this.router.navigate(['/login']); return; } await this.loadStatus(); this.loading.set(false); if (!this.status()?.setup_required) await this.loadIdentifiers(); }
  identityText(key: 'title' | 'preferred' | 'makePreferred' | 'add' | 'needsReview'): string {
    const copy = {
      'pt-BR': { title: 'Documentos de identificação', preferred: 'Padrão', makePreferred: 'Usar como padrão', add: 'Adicionar documento', needsReview: 'Adicione o documento correto' },
      en: { title: 'Identity documents', preferred: 'Default', makePreferred: 'Set as default', add: 'Add document', needsReview: 'Add the correct document' },
      es: { title: 'Documentos de identidad', preferred: 'Predeterminado', makePreferred: 'Usar por defecto', add: 'Añadir documento', needsReview: 'Añade el documento correcto' },
      'ja-JP': { title: '本人確認書類', preferred: '既定', makePreferred: '既定にする', add: '書類を追加', needsReview: '正しい書類を追加してください' },
    };
    return copy[this.i18n.locale()][key];
  }
  countryOptions() { return countryOptions(this.i18n); }
  documentTypes() { return personalDocumentOptions(this.identityCountry, this.i18n); }
  documentLabel(type: string) { return identityDocumentLabel(type, this.i18n); }
  documentRule() { return documentInput(this.identityType); }
  setIdentityValue(value: string): void { this.identityValue = formatDocument(this.identityType, value); }
  setIdentityCountry(country: string): void {
    this.identityCountry = country;
    this.identityType = this.documentTypes()[0]?.value ?? '';
    this.identityValue = '';
  }
  private async loadIdentifiers() {
    try {
      this.identifiers.set(await firstValueFrom(this.api.get<AccountIdentifier[]>('/users/me/identifiers')));
    } catch (error) { await this.feedback.error(error); }
  }
  async addIdentifier() {
    if (this.identitySaving() || !this.identityCountry || this.identityValue.trim().length < 4) return;
    this.identitySaving.set(true);
    try {
      await firstValueFrom(this.api.post('/users/me/identifiers', {
        issuing_country: this.identityCountry, identifier_type: this.identityType, value: this.identityValue.trim(),
      }));
      this.identityValue = '';
      await this.loadIdentifiers();
    } catch (error) { await this.feedback.error(error); }
    finally { this.identitySaving.set(false); }
  }
  async preferIdentifier(id: string) {
    if (this.identitySaving()) return;
    this.identitySaving.set(true);
    try {
      await firstValueFrom(this.api.put(`/users/me/identifiers/${id}/preferred`, {}));
      await this.loadIdentifiers();
    } catch (error) { await this.feedback.error(error); }
    finally { this.identitySaving.set(false); }
  }
  async startSetup() { try { const setup = await firstValueFrom(this.api.post<MfaSetup>('/auth/mfa/setup', {})); this.setup.set(setup); this.qrCode.set(await QRCode.toDataURL(setup.provisioning_uri, { width: 320, margin: 1 })); } catch (error) { await this.feedback.error(error); } }
  async confirm() { if (this.confirming() || this.code.length !== 6) return; this.confirming.set(true); try { const result = await firstValueFrom(this.api.post<RecoveryCodes>('/auth/mfa/confirm', { code: this.code })); this.recoveryCodes.set(result.recovery_codes); this.setup.set(null); this.code=''; await this.auth.refreshContext(); await this.loadStatus(); await Swal.fire({ icon: 'success', title: this.i18n.text('mfaEnabled'), html: `<p>${this.i18n.text('mfaEnabledFlowHelp')}</p><p><strong>${this.i18n.text('saveCodes')}</strong><br>${this.i18n.text('saveCodesHelp')}</p>`, confirmButtonText: this.i18n.text('reviewRecoveryCodes'), confirmButtonColor: '#a82035' }); } catch (error) { await this.feedback.error(error); } finally { this.confirming.set(false); } }
  completeSetupCode(code: string): void { this.code = code; void this.confirm(); }
  async regenerate() { try { const result = await firstValueFrom(this.api.post<RecoveryCodes>('/auth/mfa/recovery-codes', { password: this.password, code: this.code })); this.recoveryCodes.set(result.recovery_codes); this.password=''; this.code=''; await this.loadStatus(); } catch (error) { await this.feedback.error(error); } }
  async disable() { try { await firstValueFrom(this.api.deleteWithBody('/auth/mfa', { password: this.password, code: this.code })); this.password=''; this.code=''; this.recoveryCodes.set([]); await this.auth.refreshContext(); await this.loadStatus(); await this.feedback.warning(this.i18n.text('mfaDisabled')); } catch (error) { await this.feedback.error(error); } }
  downloadCodes() { const blob=new Blob([this.recoveryCodes().join('\n')+'\n'],{type:'text/plain'}); const url=URL.createObjectURL(blob); const link=document.createElement('a'); link.href=url; link.download='rubrica-recovery-codes.txt'; link.click(); URL.revokeObjectURL(url); }
  async returnToDashboard() { if (!this.status() || (this.status()?.setup_required && !this.status()?.enabled)) return; await this.navigateAfterSecurity(); }
  async logout() { await this.auth.logout(); await this.router.navigate(['/login']); }
  private async loadStatus() { this.status.set(await firstValueFrom(this.api.get<MfaStatus>('/auth/mfa/status'))); }
  private async navigateAfterSecurity(): Promise<void> { const candidate = this.route.snapshot.queryParamMap.get('returnUrl'); const safeReturn = candidate === '/plan' || candidate === '/dashboard' || Boolean(candidate && (/^\/(?:a|t|tenant)\/[a-zA-Z0-9/_-]+\/(?:dashboard|plan)$/.test(candidate) || /^\/signing\/[a-zA-Z0-9_-]+$/.test(candidate))); const destination = safeReturn ? candidate! : await this.auth.dashboardUrl(); await this.router.navigateByUrl(destination, { replaceUrl: true }); }
}
