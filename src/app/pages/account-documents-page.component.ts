import { Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { FeedbackService } from '../core/feedback.service';
import { I18nService } from '../core/i18n.service';
import { countryOptions, documentInput, formatDocument, identityDocumentLabel, personalDocumentOptions } from '../core/identity-documents';
import { RubricaSelectComponent } from '../components/rubrica-select.component';
import { AccountIdentifier } from '../core/models';
import { LanguagePickerComponent } from '../components/language-picker.component';

@Component({
  standalone: true,
  imports: [FormsModule, RubricaSelectComponent, LanguagePickerComponent],
  template: `
    <main class="documents-shell">
      <header class="documents-header">
        <button type="button" class="button secondary" (click)="returnToDashboard()">{{ i18n.text('backDashboard') }}</button>
        <app-language-picker />
      </header>
      @if (loading()) { <p class="documents-card" role="status">{{ i18n.text('loading') }}</p> }
      @if (!loading()) {
        <section class="documents-card card">
          <h1>{{ i18n.text('accountDocuments') }}</h1>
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
  styles: [`
    .documents-shell { min-height: 100dvh; background: #f4f7fb; padding: clamp(1rem, 4vw, 2rem); }
    .documents-header, .documents-card { max-width: 640px; margin-inline: auto; }
    .documents-header { display: flex; justify-content: space-between; gap: 1rem; margin-bottom: 1rem; }
    .documents-card { padding: clamp(1rem, 4vw, 2rem); }
    .documents-card ul { padding: 0; list-style: none; }
    .documents-card li { display: flex; align-items: center; flex-wrap: wrap; gap: .65rem; padding: .65rem 0; border-bottom: 1px solid #e2e8f0; }
  `],
})
export class AccountDocumentsPageComponent implements OnInit {
  readonly loading = signal(true);
  readonly identifiers = signal<AccountIdentifier[]>([]);
  readonly identitySaving = signal(false);
  identityCountry = '';
  identityType = 'PASSPORT';
  identityValue = '';
  constructor(private readonly api: ApiService, private readonly auth: AuthService, private readonly router: Router, private readonly feedback: FeedbackService, readonly i18n: I18nService) {}

  async ngOnInit(): Promise<void> {
    const context = await this.auth.restore();
    if (!context) { await this.router.navigate(['/login']); return; }
    if (context.mfa_setup_required) { await this.router.navigate(['/security']); return; }
    await this.loadIdentifiers();
    this.loading.set(false);
  }

  async returnToDashboard(): Promise<void> {
    await this.router.navigateByUrl(await this.auth.dashboardUrl());
  }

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
}
