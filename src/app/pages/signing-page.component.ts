import { Component, ElementRef, OnInit, ViewChild, computed, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import Swal from 'sweetalert2';

import { PdfStampViewerComponent } from '../components/pdf-stamp-viewer.component';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { FeedbackService } from '../core/feedback.service';
import { AccountIdentifier, Signer, SigningContext, StampPosition } from '../core/models';
import { dateTime } from '../core/date-time';
import { I18nService } from '../core/i18n.service';
import { LanguagePickerComponent } from '../components/language-picker.component';

@Component({
  standalone: true,
  imports: [PdfStampViewerComponent, LanguagePickerComponent],
  template: `
    @if (loading()) {
      <main class="signing-state"><section class="card"><h1>{{ i18n.text('loadingInvite') }}</h1><p class="muted">{{ i18n.text('preparingPdf') }}</p></section></main>
    } @else if (error() && !context()) {
      <main class="signing-state"><section class="card"><h1>{{ i18n.text('inviteFailed') }}</h1><p class="error">{{ error() }}</p><button class="button" (click)="login()">{{ i18n.text('enter') }}</button></section></main>
    } @else if (context()) {
      <main class="signing-workspace" [class.signing-drawer-open]="signingMobileControlsOpen()">
        <header class="signing-mobile-topbar"><button type="button" class="signing-mobile-menu" (click)="toggleSigningMobileControls()" [attr.aria-expanded]="signingMobileControlsOpen()" aria-controls="signing-actions"><i class="bi bi-list" aria-hidden="true"></i><span>Assinar</span></button><div class="signing-mobile-view-actions"><button type="button" class="signing-fit-toggle" (click)="toggleSigningPdfFitMode()" [attr.aria-label]="signingPdfFitMode() === 'page' ? 'Ajustar à largura' : 'Mostrar página inteira'" [attr.title]="signingPdfFitMode() === 'page' ? 'Ajustar à largura' : 'Mostrar página inteira'"><i class="bi" [class.bi-arrows-angle-expand]="signingPdfFitMode() === 'page'" [class.bi-arrows-angle-contract]="signingPdfFitMode() === 'width'"></i></button><img class="signing-mobile-logo" src="/icons/rubrica-brand/source/rubrica-lockup-inverse.png" alt="Rúbrica Signature" /></div></header>
        <button type="button" class="signing-drawer-scrim" [attr.aria-label]="i18n.text('close')" (click)="closeSigningMobileControls()"></button>
        <section class="signing-document-pane" [attr.aria-label]="i18n.text('documentForSigning')">
          <header class="signing-document-header">
            <div><p class="eyebrow">{{ i18n.text('documentForSigning') }}</p><h1>{{ context()!.document_title }}</h1><p>{{ context()!.original_filename }}</p></div>
            <span class="page-hint">{{ pageHint() }}</span>
          </header>
          <app-pdf-stamp-viewer
            [token]="token"
            [documentEndpoint]="documentEndpoint()"
            [signerName]="context()!.signer.name"
            [signerIdentity]="identityLabel()"
            [signerRepresentation]="stampRepresentationLabel()"
            [signerCountry]="signerCountry()"
            [stampDate]="context()!.signer.signed_at || stampPreviewDate"
            [placement]="placement()"
            [placements]="context()!.stamp_positions || []"
            [customization]="stampPreviewCustomization()"
            [fitMode]="signingPdfFitMode()"
            [readonly]="completed() || (context()!.stamp_positions?.length || 0) > 0"
            (placementChange)="placement.set($event)"
          />
        </section>

        <aside id="signing-actions" class="signing-actions-pane" [class.open]="signingMobileControlsOpen()">
          <div class="signing-mobile-drawer-header"><strong>{{ signingOptionsLabel() }}</strong><button type="button" class="modal-close" (click)="closeSigningMobileControls()" [attr.aria-label]="i18n.text('close')">×</button></div>
          <div class="signing-actions-scroll">
          <div>
            <div class="signing-language"><p class="eyebrow signing-desktop-eyebrow">{{ i18n.text('secureSigning') }}</p><app-language-picker /></div>
            <h2>{{ administrativeView() ? i18n.text('adminView') : i18n.text('hello', { name: context()!.signer.name }) }}</h2>
            <p class="muted">{{ administrativeView() ? i18n.text('notSigner') : i18n.text('chooseStamp') }}</p>
          </div>

          @if (administrativeView()) {
            <section class="signing-summary">
              <small>{{ i18n.text('currentAccount') }}</small>
              <strong>{{ auth.context()?.subject }}</strong>
              <span>{{ i18n.text('notRegisteredSigner') }}</span>
            </section>
            <p class="notice">{{ i18n.text('adminSignerHelp') }}</p>
          } @else {
            <section class="signing-summary">
              <small>{{ i18n.text('signingAs') }}</small>
              <strong>{{ context()!.signer.name }}</strong>
              <span>{{ context()!.signer.email }}</span>
              @if (context()!.signer.identity_document_masked) { <span><i class="bi bi-person-vcard"></i> {{ identityLabel() }}</span> }
              @if (context()!.signer.participant_role === 'company_representative' && context()!.signer.representation_snapshot) { <span><i class="bi bi-building"></i> {{ representativeLabel() }}: {{ organizationLabel(context()!.signer.representation_snapshot!) }}</span> }
            </section>
          }

          @if (context()!.issuer_snapshot?.legal_name) { <section class="signing-summary"><small>{{ issuerLabel() }}</small><strong>{{ context()!.issuer_snapshot!.legal_name }}</strong><span>{{ context()!.issuer_snapshot!.registration_masked }}</span></section> }

          @if (!administrativeView()) { <section class="stamp-instructions" [class.ready]="placement()">
            <div class="mini-stamp"><span>{{ i18n.text('signedBy') }}</span><strong>{{ context()!.signer.name }}</strong>@if (identityLabel()) { <small class="stamp-identity">{{ identityLabel() }}</small> }<small>{{ stampDateLabel() }}</small></div>
            @if (placement()) {
              <p>{{ i18n.text('stampPlaced', { page: placement()!.page }) }}</p>
            } @else {
              <p>{{ i18n.text('clickToPlace') }}</p>
            }
          </section> }

          @if (!administrativeView()) { <p class="notice">{{ i18n.text('evidenceNotice') }}</p> }
          @if (!administrativeView() && requiresDrawnSignature()) { <section class="signing-summary"><strong>{{ drawnSignatureLabel() }}</strong><canvas #signatureCanvas width="420" height="140" style="width:100%;height:140px;border:1px solid #ccd5e2;border-radius:8px;touch-action:none" (pointerdown)="startDrawing($event)" (pointermove)="draw($event)" (pointerup)="stopDrawing()" (pointercancel)="stopDrawing()"></canvas><button class="button secondary compact" (click)="clearDrawing()">{{ clearDrawingLabel() }}</button></section> }
          @if (signatureMode() === 'serpro_timestamp' || signatureMode() === 'serproid') { <p class="notice">{{ timestampHelpLabel() }}</p> }
          @if (signatureMode() === 'serproid') { <p class="notice">{{ certificateHelpLabel() }}</p> }
          @if (!administrativeView() && !identityEligible()) { <p class="error">{{ identityRequiredLabel() }}</p> }
          @if (message()) { <p class="notice">{{ message() }}</p> }

          @if (identifiers().length && signatureMode() !== 'serproid' && !completed() && !administrativeView()) {
            <label>{{ i18n.text('documentType') }}
              <select [value]="selectedIdentifier()" (change)="selectIdentifier($event)">
                @for (item of identifiers(); track item.id) {
                  <option [value]="item.id" [selected]="item.id === selectedIdentifier()">{{ item.issuing_country }} · {{ item.identifier_type }} {{ item.masked_display }}</option>
                }
              </select>
            </label>
          }
          @if (!administrativeView() && !completed() && needsRepresentationChoice()) {
            <label class="signing-summary">{{ i18n.text('signingRepresentation') }}
              <select [value]="selectedRepresentation()" [disabled]="signing()" (change)="selectRepresentation($event)">
                <option value="" disabled [selected]="!selectedRepresentation()">{{ i18n.text('chooseRepresentation') }}</option>
                @if (context()?.can_sign_personally !== false) {
                  <option value="personal" [selected]="selectedRepresentation() === 'personal'">{{ i18n.text('personalSigning') }}</option>
                }
                @for (company of context()?.representation_options ?? []; track company.tenant_id) {
                  <option [value]="company.tenant_id" [selected]="selectedRepresentation() === company.tenant_id">
                    {{ company.display_name || company.legal_name }}@if (company.registration_masked) { · {{ company.registration_masked }} }
                  </option>
                }
              </select>
            </label>
          }
          <div class="signing-actions">
            @if (signatureMode() === 'serproid' && !administrativeView()) {
              <button class="button" [disabled]="signing() || !placement() || !serproidEligible() || !representationEligible()" (click)="sign(true)">{{ signing() ? i18n.text('signing') : certificateLabel() }}</button>
            } @else if (!administrativeView()) {
              <button class="button" [disabled]="signing() || completed() || !placement() || !identityEligible() || !representationEligible()" (click)="sign()">
                {{ signing() ? i18n.text('signing') : completed() ? statusLabel() : i18n.text('signDocument') }}
              </button>
            }
            <button class="button secondary" [disabled]="signing()" (click)="download()">{{ context()!.request.signed_count > 0 ? i18n.text('downloadSignedPdf') : i18n.text('downloadPdf') }}</button>
            @if (!administrativeView()) { <button class="button subtle" [disabled]="signing() || completed()" (click)="decline()">{{ i18n.text('decline') }}</button> }
            @if (administrativeView()) { <button class="button" (click)="switchAccount()">{{ i18n.text('signInAsSigner') }}</button><button class="button subtle" (click)="goToDashboard()">{{ i18n.text('backDashboard') }}</button> }
          </div>
          </div>
        </aside>
      </main>
    }
  `,
})
export class SigningPageComponent implements OnInit {
  @ViewChild('signatureCanvas') signatureCanvas?: ElementRef<HTMLCanvasElement>;
  readonly context = signal<SigningContext | null>(null);
  readonly identifiers = signal<AccountIdentifier[]>([]);
  readonly selectedIdentifier = signal('');
  readonly placement = signal<StampPosition | null>(null);
  readonly loading = signal(true);
  readonly signing = signal(false);
  readonly serproidEnabled = signal(false);
  readonly serproidSimulated = signal(false);
  readonly completed = signal(false);
  readonly signingMobileControlsOpen = signal(false);
  readonly signingPdfFitMode = signal<'page' | 'width'>('page');
  readonly selectedRepresentation = signal('');
  readonly stampPreviewCustomization = computed(() => this.previewCustomization());
  readonly message = signal('');
  readonly error = signal('');
  readonly stampPreviewDate = new Date();
  token = '';
  private drawing = false;
  private hasDrawing = false;

  toggleSigningMobileControls(): void { this.signingMobileControlsOpen.update(open => !open); }
  closeSigningMobileControls(): void { this.signingMobileControlsOpen.set(false); }
  toggleSigningPdfFitMode(): void { this.signingPdfFitMode.update(mode => mode === 'page' ? 'width' : 'page'); }

  constructor(
    readonly auth: AuthService,
    private readonly api: ApiService,
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly feedback: FeedbackService,
    readonly i18n: I18nService,
  ) {}

  async ngOnInit(): Promise<void> {
    this.token = this.route.snapshot.paramMap.get('token') || '';
    if (!await this.auth.restore()) { await this.login(); return; }
    try {
      const context = await firstValueFrom(this.api.get<SigningContext>(`/signing/links/${this.token}`));
      this.applyContext(context);
      if (context.viewer_mode === 'signer' && context.signer.status !== 'signed') {
        try {
          const identifiers = await firstValueFrom(this.api.get<AccountIdentifier[]>('/users/me/identifiers'));
          const eligible = identifiers.filter(item => item.verification_status !== 'legacy' && (
            this.signatureMode() === 'evidence' ||
            (item.issuing_country === 'BR' && ['BR_CPF', 'BR_CNPJ'].includes(item.identifier_type))
          ));
          this.identifiers.set(eligible);
          this.selectedIdentifier.set(eligible.find(item => item.is_preferred && item.identifier_type !== 'BR_CNPJ')?.id
            ?? eligible.find(item => item.identifier_type !== 'BR_CNPJ')?.id ?? eligible[0]?.id ?? '');
        } catch { this.identifiers.set([]); }
      }
      const certificateOutcome = this.route.snapshot.queryParamMap.get('serproid');
      if (certificateOutcome === 'success') this.message.set(this.i18n.text('signedSuccess'));
      if (certificateOutcome === 'denied') this.message.set(this.certificateDeniedLabel());
      try {
        const serproid = await firstValueFrom(this.api.get<{ enabled: boolean; simulated?: boolean }>('/signing/serproid/config'));
        this.serproidEnabled.set(serproid.enabled);
        this.serproidSimulated.set(serproid.simulated === true);
      } catch { this.serproidEnabled.set(false); this.serproidSimulated.set(false); }
      if (context.viewer_mode === 'signer' && context.signer.status === 'pending') {
        const signer = await firstValueFrom(this.api.post<Signer>(`/signing/links/${this.token}/view`, {}));
        this.context.update(current => current ? { ...current, signer: {
          ...current.signer,
          ...signer,
          identity_document_type: signer.identity_document_type ?? current.signer.identity_document_type,
          identity_document_country: signer.identity_document_country ?? current.signer.identity_document_country,
          identity_document_masked: signer.identity_document_masked ?? current.signer.identity_document_masked,
        } } : current);
      }
    } catch (error) {
      this.error.set(this.feedback.message(error, this.i18n.text('invalidInvite')));
      await this.feedback.error(error, this.i18n.text('openInviteFailed'));
    } finally {
      this.loading.set(false);
    }
  }

  async login(): Promise<void> {
    await this.router.navigate(['/login'], { queryParams: { returnUrl: `/signing/${this.token}` } });
  }

  async switchAccount(): Promise<void> {
    try { await this.auth.logout(); } catch { /* The local session is cleared by AuthService. */ }
    await this.login();
  }

  async goToDashboard(): Promise<void> { await this.router.navigate(['/dashboard']); }

  async download(): Promise<void> {
    try {
      const signed = (this.context()?.request.signed_count ?? 0) > 0;
      const endpoint = signed ? `/signing/links/${this.token}/signed-document` : `/signing/links/${this.token}/download`;
      const response = await firstValueFrom(this.api.getBlob(endpoint));
      const url = URL.createObjectURL(response.body!);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = signed ? `rubrica-${this.context()?.document_title || 'documento'}-assinado.pdf` : (this.context()?.original_filename || 'documento.pdf');
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      await this.feedback.error(error, this.i18n.text('downloadFailed'));
    }
  }

  needsRepresentationChoice(): boolean {
    const context = this.context();
    return Boolean(context?.signer.allow_workspace_choice &&
      ((context.representation_options?.length ?? 0) > 0 || context.can_sign_personally === false));
  }
  representationEligible(): boolean {
    if (!this.needsRepresentationChoice()) return true;
    const selected = this.selectedRepresentation();
    const context = this.context();
    return selected === 'personal'
      ? context?.can_sign_personally !== false
      : context?.representation_options?.some(company => company.tenant_id === selected) === true;
  }
  selectRepresentation(event: Event): void {
    this.selectedRepresentation.set((event.target as HTMLSelectElement).value);
  }
  stampRepresentationLabel(): string {
    const context = this.context();
    const selected = this.selectedRepresentation();
    const company = context?.signer.representation_snapshot
      ?? context?.representation_options?.find(option => option.tenant_id === selected);
    return company ? this.organizationLabel(company) : '';
  }
  previewCustomization() {
    const context = this.context();
    const stamp = context?.stamp_customization;
    if (!stamp) return null;
    const company = context?.signer.represented_tenant_id ||
      (this.selectedRepresentation() !== 'personal' ? this.selectedRepresentation() : null);
    return company && company === context?.issuer_snapshot?.tenant_id
      ? stamp : { ...stamp, show_logo: false, logo_png_data_url: null };
  }
  async sign(useCertificate = false): Promise<void> {
    if (!this.representationEligible()) return;
    const choice = this.selectedRepresentation();
    const stamp = this.placement();
    if (!stamp) {
      await this.feedback.warning(this.i18n.text('positionHelp'), this.i18n.text('positionSignature'));
      return;
    }
    const consent = await Swal.fire({
      icon: 'info',
      title: this.i18n.text('evidenceTitle'),
      html: `<div class="evidence-copy"><p>${this.i18n.text('evidenceIntro')}</p><ul><li>${this.i18n.text('evidenceIdentity')}</li><li>${this.i18n.text('evidenceDevice')}</li><li>${this.i18n.text('evidenceDocument')}</li><li>${this.i18n.text('evidenceLocation')}</li></ul><p><strong>${this.i18n.text('evidenceStored')}</strong></p><label class="evidence-consent"><input id="evidence-consent" type="checkbox" /><span>${this.i18n.text('evidenceConsent')}</span></label></div>`,
      preConfirm: () => {
        const checkbox = Swal.getPopup()?.querySelector<HTMLInputElement>('#evidence-consent');
        if (!checkbox?.checked) { Swal.showValidationMessage(this.i18n.text('consentRequired')); return false; }
        return true;
      },
      customClass: { popup: 'evidence-dialog' },
      showCancelButton: true,
      confirmButtonText: this.i18n.text('continue'),
      cancelButtonText: this.i18n.text('back'),
      confirmButtonColor: '#a82035',
      cancelButtonColor: '#667085',
    });
    if (!consent.isConfirmed) return;
    const geolocation = await this.collectGeolocation();
    const client = {
      platform: navigator.platform || 'unknown',
      language: navigator.language || 'unknown',
      timezone: dateTime.timezone() || 'unknown',
      screen_width: window.screen?.width || null,
      screen_height: window.screen?.height || null,
    };
    if (this.requiresDrawnSignature() && !this.hasDrawing) { await this.feedback.warning(this.drawnSignatureLabel()); return; }
    const command = { represented_tenant_id: choice && choice !== 'personal' ? choice : null, identifier_id: this.selectedIdentifier() || null, consent: true, consent_version: 'rubrica-evidence-v2', stamp: { ...stamp, locale: this.i18n.locale(), timezone: dateTime.timezone() }, drawn_signature_png_data_url: this.hasDrawing ? this.signatureCanvas?.nativeElement.toDataURL('image/png') : null, client, geolocation };
    if (useCertificate && !this.serproidSimulated()) {
      this.signing.set(true);
      try {
        const result = await firstValueFrom(this.api.post<{ authorization_url: string }>(`/signing/links/${this.token}/serproid/start`, command));
        window.location.assign(result.authorization_url);
      } catch (error) {
        this.signing.set(false);
        await this.refreshRepresentationAfterDenial(error);
        await this.feedback.error(error, this.i18n.text('signFailed'));
      }
      return;
    }
    await this.answer('/sign', command);
  }

  async decline(): Promise<void> {
    const confirmation = await Swal.fire({
      icon: 'question',
      title: this.i18n.text('declineTitle'),
      text: this.i18n.text('declineHelp'),
      showCancelButton: true,
      confirmButtonText: this.i18n.text('decline'),
      cancelButtonText: this.i18n.text('back'),
    });
    if (confirmation.isConfirmed) await this.answer('/decline', {});
  }

  stampDateLabel(): string {
    const value = this.context()?.signer.signed_at || this.stampPreviewDate;
    return this.i18n.formatDate(value);
  }

  selectIdentifier(event: Event): void { this.selectedIdentifier.set((event.target as HTMLSelectElement).value); }
  identityLabel(): string { const selected = this.identifiers().find(item => item.id === this.selectedIdentifier()); if (selected && !this.completed()) return `${selected.issuing_country} · ${selected.identifier_type} ${selected.masked_display}`; const signer = this.context()?.signer; if (!signer?.identity_document_masked) return ''; const type = (signer.identity_document_type ?? '').replace('BR_', '').replace('PT_', '').replaceAll('_', ' '); const country = this.alpha3Country(signer.identity_document_country); return [country, `${type} ${signer.identity_document_masked}`.trim()].filter(Boolean).join(' · '); }
  organizationLabel(snapshot: NonNullable<Signer['representation_snapshot']>): string { return [snapshot.legal_name || snapshot.name, snapshot.registration_masked].filter(Boolean).join(' · '); }
  representativeLabel(): string { return ({ 'pt-BR':'Representando', en:'Representing', es:'En representación de', 'ja-JP':'代表する会社' } as Record<string, string>)[this.i18n.locale()]; }
  issuerLabel(): string { return ({ 'pt-BR':'Empresa emissora', en:'Issuing company', es:'Empresa emisora', 'ja-JP':'発行会社' } as Record<string, string>)[this.i18n.locale()]; }
  drawnSignatureLabel(): string { return ({ 'pt-BR':'Desenhe sua assinatura', en:'Draw your signature', es:'Dibuje su firma', 'ja-JP':'署名を描いてください' } as Record<string, string>)[this.i18n.locale()]; }
  signingOptionsLabel(): string { return ({ 'pt-BR':'Opções de assinatura', en:'Signing options', es:'Opciones de firma', 'ja-JP':'署名オプション' } as Record<string, string>)[this.i18n.locale()]; }
  requiresDrawnSignature(): boolean { return Boolean(this.context()?.stamp_positions?.some(item => item.display_variant === 'drawn') || this.context()?.stamp_customization?.require_drawn_signature); }
  clearDrawingLabel(): string { return ({ 'pt-BR':'Limpar', en:'Clear', es:'Limpiar', 'ja-JP':'消去' } as Record<string, string>)[this.i18n.locale()]; }
  startDrawing(event: PointerEvent): void { this.drawing = true; const canvas = this.signatureCanvas?.nativeElement; canvas?.setPointerCapture(event.pointerId); this.draw(event); }
  draw(event: PointerEvent): void { const canvas = this.signatureCanvas?.nativeElement; if (!this.drawing || !canvas) return; const rect = canvas.getBoundingClientRect(); const context = canvas.getContext('2d'); if (!context) return; const x = (event.clientX - rect.left) * canvas.width / rect.width; const y = (event.clientY - rect.top) * canvas.height / rect.height; context.fillStyle = '#172033'; context.beginPath(); context.arc(x, y, 2.5, 0, Math.PI * 2); context.fill(); this.hasDrawing = true; }
  stopDrawing(): void { this.drawing = false; }
  clearDrawing(): void { const canvas = this.signatureCanvas?.nativeElement; canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height); this.hasDrawing = false; }

  private alpha3Country(country: string | null | undefined): string { return ({ BR: 'BRA', JP: 'JPN', PT: 'PRT', US: 'USA' } as Record<string, string>)[(country ?? '').toUpperCase()] ?? (country ?? '').toUpperCase(); }

  statusLabel(): string {
    return this.context()?.signer.status === 'declined' ? this.i18n.text('declinedSignature') : this.i18n.text('signedDocument');
  }

  certificateLabel(): string {
    return ({ 'pt-BR': 'Assinar com certificado Serpro ID', en: 'Sign with Serpro ID certificate', es: 'Firmar con certificado Serpro ID', 'ja-JP': 'Serpro ID 証明書で署名' } as Record<string, string>)[this.i18n.locale()] ?? 'Sign with Serpro ID certificate';
  }

  certificateHelpLabel(): string {
    return ({ 'pt-BR': 'Esta solicitação exige assinatura com certificado digital pelo Serpro ID e recebe carimbo do tempo SERPRO.', en: 'This request requires a Serpro ID digital certificate signature and receives a SERPRO trusted timestamp.', es: 'Esta solicitud exige firma con certificado digital Serpro ID y recibe un sello de tiempo SERPRO.', 'ja-JP': 'この依頼には Serpro ID デジタル証明書署名と SERPRO タイムスタンプが必要です。' } as Record<string, string>)[this.i18n.locale()] ?? 'This request requires a Serpro ID certificate signature and a SERPRO timestamp.';
  }

  timestampHelpLabel(): string {
    return ({ 'pt-BR': 'A assinatura principal recebe automaticamente um carimbo da Hora Legal Brasileira pela ACT SERPRO.', en: 'The main signature automatically receives a Brazilian Legal Time timestamp from ACT SERPRO.', es: 'La firma principal recibe automáticamente un sello de Hora Legal Brasileña de ACT SERPRO.', 'ja-JP': '通常の署名には ACT SERPRO によるブラジル法定時刻のタイムスタンプが自動で付与されます。' } as Record<string, string>)[this.i18n.locale()] ?? 'The signature automatically receives an ACT SERPRO timestamp.';
  }

  certificateDeniedLabel(): string {
    return ({ 'pt-BR': 'A autorização do certificado foi recusada. O documento continua pendente.', en: 'Certificate authorization was declined. The document remains pending.', es: 'Se rechazó la autorización del certificado. El documento sigue pendiente.', 'ja-JP': '証明書の承認が拒否されました。文書は未署名のままです。' } as Record<string, string>)[this.i18n.locale()] ?? 'Certificate authorization was declined.';
  }

  administrativeView(): boolean { return this.context()?.viewer_mode === 'administrator'; }
  signerCountry(): string {
    const context = this.context();
    const selected = this.identifiers().find(item => item.id === this.selectedIdentifier());
    return (!this.completed() && !this.administrativeView() ? selected?.issuing_country : null)
      || context?.signer.identity_document_country || context?.account_country || '';
  }
  identityEligible(): boolean {
    const selected = this.identifiers().find(item => item.id === this.selectedIdentifier());
    const type = selected?.identifier_type ?? this.context()?.signer.identity_document_type;
    const company = this.context()?.signer.represented_tenant_id || this.selectedRepresentation?.();
    if (type === 'BR_CNPJ' && (!company || company === 'personal')) return false;
    return this.signatureMode() === 'evidence' ? Boolean(type) : ['BR_CPF', 'BR_CNPJ'].includes(type ?? '');
  }
  identityRequiredLabel(): string {
    if (this.signatureMode() === 'evidence') {
      return ({
        'pt-BR': 'Para assinar, cadastre um documento de identidade em Segurança.',
        en: 'To sign, add an identity document in Security.',
        es: 'Para firmar, añade un documento de identidad en Seguridad.',
        'ja-JP': '署名するには、セキュリティ設定で本人確認書類を追加してください。',
      })[this.i18n.locale()];
    }
    return ({ 'pt-BR': 'Para assinar, ative sua conta Rubrica e cadastre seu CPF. Depois, volte a este documento.', en: 'To sign, activate your Rubrica account and register your Brazilian CPF. Then return to this document.', es: 'Para firmar, activa tu cuenta Rubrica y registra tu CPF brasileño. Luego vuelve a este documento.', 'ja-JP': '署名するには Rubrica アカウントを有効化し、ブラジルの CPF を登録してからこの文書に戻ってください。' } as Record<string, string>)[this.i18n.locale()];
  }
  signatureMode(): 'evidence' | 'serpro_timestamp' | 'serproid' { return this.context()?.signer.signature_mode ?? this.context()?.request.signature_mode ?? 'evidence'; }
  serproidEligible(): boolean {
    const context = this.context();
    if (!context || this.signatureMode() !== 'serproid' || (!this.serproidEnabled() && !this.serproidSimulated()) || this.administrativeView() || this.completed()) return false;
    return this.identityEligible();
  }
  documentEndpoint(): string { return (this.context()?.request.signed_count ?? 0) > 0 ? 'signed-document' : 'document'; }
  pageHint(): string {
    if (this.administrativeView()) return this.i18n.text('readonlyAdmin');
    const signed = this.context()?.request.signed_count ?? 0;
    if (this.completed()) return signed ? this.i18n.text('consolidatedVersion', { count: signed }) : this.i18n.text('documentFinalized');
    return signed ? this.i18n.text('priorSignatures', { count: signed }) : this.i18n.text('dragStamp');
  }

  private async collectGeolocation(): Promise<{ status: string; latitude: number | null; longitude: number | null; accuracy_meters: number | null }> {
    if (!navigator.geolocation) return { status: 'unavailable', latitude: null, longitude: null, accuracy_meters: null };
    const choice = await Swal.fire({ icon: 'question', title: this.i18n.text('shareLocation'), text: this.i18n.text('locationHelp'), showCancelButton: true, confirmButtonText: this.i18n.text('share'), cancelButtonText: this.i18n.text('withoutLocation') });
    if (!choice.isConfirmed) return { status: 'denied', latitude: null, longitude: null, accuracy_meters: null };
    Swal.fire({ title: this.i18n.text('gettingLocation'), allowOutsideClick: false, didOpen: () => Swal.showLoading() });
    const result = await new Promise<{ status: string; latitude: number | null; longitude: number | null; accuracy_meters: number | null }>(resolve => {
      navigator.geolocation.getCurrentPosition(
        position => resolve({ status: 'granted', latitude: position.coords.latitude, longitude: position.coords.longitude, accuracy_meters: position.coords.accuracy }),
        error => resolve({ status: error.code === error.PERMISSION_DENIED ? 'denied' : error.code === error.TIMEOUT ? 'timeout' : 'unavailable', latitude: null, longitude: null, accuracy_meters: null }),
        { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
      );
    });
    Swal.close();
    return result;
  }

  private async answer(action: '/sign' | '/decline', body: unknown): Promise<void> {
    this.signing.set(true);
    this.message.set('');
    try {
      await firstValueFrom(this.api.post<Signer>(`/signing/links/${this.token}${action}`, body));
      const refreshed = await firstValueFrom(this.api.get<SigningContext>(`/signing/links/${this.token}`));
      this.applyContext(refreshed);
      this.message.set(action === '/sign' ? this.i18n.text('signedSuccess') : this.i18n.text('declinedSuccess'));
      await Swal.fire({ icon: action === '/sign' ? 'success' : 'info', title: this.message(), confirmButtonText: this.i18n.text('finish') });
      if (action === '/sign') {
        const dashboardUrl = await this.auth.dashboardUrl();
        if (this.auth.context()?.mfa_setup_required && !this.auth.context()?.mfa_enabled) {
          await this.router.navigate(['/security'], { queryParams: { returnUrl: dashboardUrl } });
        } else {
          await this.router.navigateByUrl(dashboardUrl);
        }
      }
    } catch (error) {
      if (action === '/sign') await this.refreshRepresentationAfterDenial(error);
      await this.feedback.error(error, action === '/sign' ? this.i18n.text('signFailed') : this.i18n.text('declineFailed'));
    } finally {
      this.signing.set(false);
    }
  }

  private async refreshRepresentationAfterDenial(error: unknown): Promise<void> {
    if ((error as { error?: { code?: string } } | null)?.error?.code !== 'representation_unavailable') return;
    this.selectedRepresentation.set('');
    try {
      this.applyContext(await firstValueFrom(this.api.get<SigningContext>(`/signing/links/${this.token}`)));
    } catch {
      // Keep confirmation disabled until the signatory selects an available representation.
    }
  }

  private applyContext(context: SigningContext): void {
    this.context.set(context);
    if (!this.representationEligible()) this.selectedRepresentation.set('');
    const stampAlreadyRendered = context.request.signed_count > 0 && context.signer.status === 'signed';
    this.placement.set(stampAlreadyRendered ? null : (context.stamp_positions?.[0] || context.stamp));
    this.completed.set(context.viewer_mode === 'administrator' || ['signed', 'declined'].includes(context.signer.status));
  }
}
