import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { FileDropzoneComponent } from '../components/file-dropzone.component';
import { RubricaSelectComponent } from '../components/rubrica-select.component';
import { WorkspaceSidebarComponent } from '../components/workspace-sidebar.component';
import { ApiService } from '../core/api.service';
import { accountLandingUrl, AuthService, tenantDashboardUrl } from '../core/auth.service';
import { FeedbackService } from '../core/feedback.service';
import { I18nService } from '../core/i18n.service';
import { StampCustomization, TenantItem } from '../core/models';

interface WorkspaceStampIdentity {
  revision: string;
  customization: StampCustomization | null;
  inherited: boolean;
  can_edit: boolean;
  can_configure: boolean;
  can_restore: boolean;
}

const copy = {
  'pt-BR': { title: 'Identidade visual', preview: 'Prévia do carimbo', inherited: 'Usa o padrão da sede', restore: 'Restaurar padrão da sede', logo: 'Logo PNG', changeLogo: 'Alterar logo', dragLogo: 'Arraste a logo PNG', remove: 'Remover logo', format: 'Formato', full: 'Completo', minimal: 'Mínimo', color: 'Cor do carimbo', confirmation: 'Ao confirmar a assinatura', drawn: 'Exigir assinatura desenhada', drawnHelp: 'Os signatários dos novos rascunhos terão de desenhar antes de confirmar, qualquer que seja o formato do PDF.', saved: 'Identidade visual atualizada', badFile: 'Selecione um PNG de até 256 KB.', signedBy: 'Assinado por', person: 'Nome do signatário', example: 'Data e evidência da assinatura', help: 'Padrão aplicado aos novos rascunhos deste workspace.', fullHelp: 'Exibe o signatário, a identificação da empresa e os dados de assinatura.', minimalHelp: 'Exibe o nome do signatário em um carimbo compacto.', readonly: 'A identidade visual é gerenciada pelo administrador.' },
  en: { title: 'Visual identity', preview: 'Stamp preview', inherited: 'Uses headquarters defaults', restore: 'Restore headquarters defaults', logo: 'PNG logo', changeLogo: 'Change logo', dragLogo: 'Drag a PNG logo here', remove: 'Remove logo', format: 'Format', full: 'Full', minimal: 'Minimal', color: 'Stamp color', confirmation: 'When confirming the signature', drawn: 'Require a drawn signature', drawnHelp: 'Signers on new drafts must draw before confirming, regardless of the PDF format.', saved: 'Visual identity updated', badFile: 'Choose a PNG up to 256 KB.', signedBy: 'Signed by', person: 'Signer name', example: 'Signature date and evidence', help: 'Default for new drafts in this workspace.', fullHelp: 'Shows the signer, company details, and signature evidence.', minimalHelp: 'Shows the signer’s name in a compact stamp.', readonly: 'An administrator manages the visual identity.' },
  es: { title: 'Identidad visual', preview: 'Vista previa del sello', inherited: 'Usa el estándar de la sede', restore: 'Restaurar estándar de la sede', logo: 'Logo PNG', changeLogo: 'Cambiar logo', dragLogo: 'Arrastra el logo PNG', remove: 'Quitar logo', format: 'Formato', full: 'Completo', minimal: 'Mínimo', color: 'Color del sello', confirmation: 'Al confirmar la firma', drawn: 'Exigir firma dibujada', drawnHelp: 'Los firmantes de nuevos borradores deben dibujar antes de confirmar, sea cual sea el formato del PDF.', saved: 'Identidad visual actualizada', badFile: 'Elige un PNG de hasta 256 KB.', signedBy: 'Firmado por', person: 'Nombre del firmante', example: 'Fecha y evidencia de la firma', help: 'Estándar para los nuevos borradores de este espacio.', fullHelp: 'Muestra el firmante, los datos de la empresa y la evidencia de firma.', minimalHelp: 'Muestra el nombre del firmante en un sello compacto.', readonly: 'Un administrador gestiona la identidad visual.' },
  'ja-JP': { title: 'ブランド設定', preview: '印影のプレビュー', inherited: '本社の既定を使用', restore: '本社の既定に戻す', logo: 'PNGロゴ', changeLogo: 'ロゴを変更', dragLogo: 'PNGロゴをここにドラッグ', remove: 'ロゴを削除', format: '形式', full: '詳細', minimal: '簡易', color: '印影の色', confirmation: '署名の確定時', drawn: '手書き署名を必須にする', drawnHelp: 'PDFの形式にかかわらず、新しい下書きでは署名の確定前に手書き署名が必要です。', saved: 'ブランド設定を更新しました', badFile: '256 KB以下のPNGを選択してください。', signedBy: '署名者', person: '署名者名', example: '署名日時と証拠情報', help: 'このワークスペースの新しい下書きに適用されます。', fullHelp: '署名者、法人情報、署名の証拠情報を表示します。', minimalHelp: '署名者の名前を小さな印影に表示します。', readonly: '管理者がブランド設定を管理します。' },
};

const defaults: StampCustomization = {
  template: 'standard', display_variant: 'full', primary_color: '#187A66',
  show_logo: false, logo_png_data_url: null, require_drawn_signature: false,
};

@Component({
  standalone: true,
  imports: [FormsModule, RouterLink, WorkspaceSidebarComponent, RubricaSelectComponent, FileDropzoneComponent],
  template: `
    <main class="workspace-layout">
      <app-workspace-sidebar [tenant]="tenant()" [availableWorkspaces]="workspaces()" />
      <section class="container dashboard-container identity-page">
        @if (tenant(); as workspace) {
          <header class="identity-header">
            <p class="eyebrow">{{ workspace.name }}</p>
            <h1>{{ labels().title }}</h1>
            <p class="muted">{{ labels().help }}</p>
            @if (identity()?.inherited) { <p class="muted">{{ labels().inherited }}</p> }
          </header>
          @if (identity(); as state) {
            <div class="identity-grid">
              <section class="card identity-options">
                @if (state.can_edit) {
                  <form class="form" (ngSubmit)="save()">
                    <div class="identity-logo-row">
                      <span class="field-label">{{ labels().logo }}</span>
                      @if (logoUploadOpen()) {
                        <app-file-dropzone
                          [label]="labels().logo"
                          accept="image/png,.png"
                          [hasFile]="draft().show_logo"
                          [disabled]="busy()"
                          (fileSelected)="selectLogo($event)"
                        >
                          <strong>{{ logoFilename() || (draft().show_logo ? labels().logo : labels().dragLogo) }}</strong>
                          <small>{{ i18n.text('chooseFile') }}</small>
                          <small>{{ i18n.text('stampLogoUploadHint') }}</small>
                        </app-file-dropzone>
                      } @else {
                        <button type="button" class="button secondary compact" [disabled]="busy()" (click)="openLogoUpload()">
                          {{ labels().changeLogo }}
                        </button>
                      }
                      @if (state.can_configure && draft().show_logo) {
                        <button type="button" class="button secondary compact" [disabled]="busy()" (click)="removeLogo()">
                          {{ labels().remove }}
                        </button>
                      }
                    </div>
                    @if (state.can_configure) {
                      <div class="identity-fields">
                        <div class="identity-format form-field">
                          <span class="field-label">{{ labels().format }}</span>
                          <app-rubrica-select
                            [ariaLabel]="labels().format"
                            [value]="draft().display_variant"
                            [options]="formatOptions()"
                            [disabled]="busy()"
                            [fitViewport]="true"
                            (valueChange)="setFormat($event)"
                          />
                          <small class="muted">{{ draft().display_variant === 'minimal' ? labels().minimalHelp : labels().fullHelp }}</small>
                        </div>
                        <label class="identity-color">
                          <span class="field-label">{{ labels().color }}</span>
                          <input type="color" name="color" [ngModel]="draft().primary_color" [disabled]="busy()" (ngModelChange)="setField('primary_color', $event)" />
                        </label>
                      </div>
                      <fieldset class="stamp-signing-requirements">
                        <legend class="field-label">{{ labels().confirmation }}</legend>
                        <label>
                          <input type="checkbox" name="drawn" [ngModel]="draft().require_drawn_signature" [disabled]="busy()" (ngModelChange)="setField('require_drawn_signature', $event)" />
                          {{ labels().drawn }}
                        </label>
                        <small class="muted">{{ labels().drawnHelp }}</small>
                      </fieldset>
                    }
                    <div class="identity-actions">
                      <button type="submit" class="button" [disabled]="busy() || !dirty()">{{ i18n.text('save') }}</button>
                      @if (state.can_restore) {
                        <button type="button" class="button secondary" [disabled]="busy()" (click)="restore()">{{ labels().restore }}</button>
                      }
                    </div>
                  </form>
                } @else {
                  <p class="muted">{{ labels().readonly }}</p>
                }
              </section>
              <section class="card identity-preview">
                <h2>{{ labels().preview }}</h2>
                <div class="identity-stamp" [class.identity-stamp-minimal]="draft().display_variant === 'minimal'" [style.--stamp-color]="draft().primary_color">
                  <div class="identity-stamp-copy">
                    <small>{{ labels().signedBy }}</small>
                    <strong>{{ labels().person }}</strong>
                    @if (draft().display_variant === 'full') {
                      <div class="identity-stamp-organization">
                        <strong>{{ workspace.legal_name || workspace.name }}</strong>
                        @if (workspace.registration_masked) { <span>CNPJ {{ workspace.registration_masked }}</span> }
                      </div>
                      <span class="identity-stamp-evidence">{{ labels().example }}</span>
                    }
                  </div>
                  @if (draft().show_logo && draft().logo_png_data_url; as logo) {
                    <img [src]="logo" [alt]="workspace.name" />
                  }
                </div>
              </section>
            </div>
          }
        }
        @if (busy() && !identity()) { <p class="notice" role="status">{{ i18n.text('workspaceLoading') }}</p> }
        @if (loadError()) {
          <p class="notice warning" role="alert">{{ loadError() }}</p>
          <a class="button secondary" routerLink="/dashboard">{{ i18n.text('back') }}</a>
        }
      </section>
    </main>
  `,
  styles: [`
    .identity-header { margin-bottom: 1.25rem; }
    .identity-header h1 { margin-block: .25rem .5rem; }
    .identity-grid { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, .8fr); gap: 1rem; align-items: start; }
    .identity-options, .identity-preview { min-width: 0; }
    .identity-preview h2 { margin: 0 0 1rem; font-size: 1.05rem; }
    .identity-fields, .identity-actions { display: flex; flex-wrap: wrap; gap: .75rem; align-items: end; }
    .identity-fields { align-items: start; }
    .identity-format { flex: 1 1 14rem; min-width: 0; }
    .identity-color { flex: 0 1 8rem; }
    .identity-logo-row { display: grid; gap: .45rem; min-width: 0; }
    .identity-logo-row > button { justify-self: start; }
    .identity-color input { width: 100%; height: 2.65rem; padding: .25rem; }
    .identity-stamp { display: flex; justify-content: space-between; align-items: end; gap: .7rem; padding: .9rem; color: var(--stamp-color); border: 2px solid currentColor; border-radius: .55rem; overflow-wrap: anywhere; width: 100%; }
    .identity-stamp-minimal { width: fit-content; max-width: 100%; min-width: min(14rem, 100%); padding: .55rem .75rem; }
    .identity-stamp img { max-width: min(5rem, 28%); max-height: 3rem; object-fit: contain; }
    .identity-stamp-minimal img { max-height: 1.6rem; }
    .identity-stamp-copy, .identity-stamp-organization { display: grid; gap: .18rem; min-width: 0; }
    .identity-stamp-organization { margin-top: .45rem; font-size: .83rem; }
    .identity-stamp-evidence { font-size: .75rem; margin-top: .3rem; }
    .identity-stamp small { font-weight: 700; }
    @media (max-width: 820px) { .identity-grid { grid-template-columns: 1fr; } }
  `],
})
export class WorkspaceStampIdentityPageComponent implements OnInit {
  readonly i18n = inject(I18nService);
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly feedback = inject(FeedbackService);
  readonly tenant = signal<TenantItem | undefined>(undefined);
  readonly workspaces = signal<TenantItem[]>([]);
  readonly identity = signal<WorkspaceStampIdentity | null>(null);
  readonly draft = signal<StampCustomization>({ ...defaults });
  readonly busy = signal(false);
  readonly loadError = signal('');
  readonly logoFilename = signal('');
  readonly logoUploadOpen = signal(false);
  labels() { return copy[this.i18n.locale()]; }

  formatOptions() {
    return [
      { value: 'full', label: this.labels().full },
      { value: 'minimal', label: this.labels().minimal },
    ];
  }

  setFormat(value: string): void {
    if (value === 'full' || value === 'minimal') this.setField('display_variant', value);
  }

  async ngOnInit(): Promise<void> {
    this.busy.set(true);
    const context = await this.auth.restore();
    if (!context) {
      await this.router.navigate(['/login'], { queryParams: { returnUrl: this.router.url } });
      return;
    }
    if (context.mfa_setup_required) {
      await this.router.navigate(['/security']);
      return;
    }
    try {
      const workspaces = await firstValueFrom(this.api.get<TenantItem[]>('/tenants'));
      const params = this.route.snapshot.paramMap;
      const workspace = workspaces.find(item => item.kind === 'business' && item.slug === params.get('tenantSlug'));
      if (!workspace || params.get('accountSlug') !== context.account_public_slug) {
        await this.router.navigateByUrl(accountLandingUrl(workspaces, context.account_public_slug), { replaceUrl: true });
        return;
      }
      const identity = await firstValueFrom(this.api.get<WorkspaceStampIdentity>(this.path(workspace.id)));
      if (!identity.can_edit) {
        await this.router.navigateByUrl(tenantDashboardUrl(workspace, context.account_public_slug), { replaceUrl: true });
        return;
      }
      this.workspaces.set(workspaces);
      this.tenant.set(workspace);
      this.apply(identity);
    } catch (error) {
      this.loadError.set(this.feedback.message(error));
    } finally {
      this.busy.set(false);
    }
  }

  setField<K extends keyof StampCustomization>(key: K, value: StampCustomization[K]): void {
    this.draft.update(current => ({ ...current, [key]: value }));
  }

  dirty(): boolean {
    return JSON.stringify(this.draft()) !== JSON.stringify({ ...defaults, ...this.identity()?.customization });
  }

  async openLogoUpload(): Promise<void> {
    const workspace = this.tenant();
    if (!workspace || !this.identity()?.can_edit || this.busy()) return;
    this.busy.set(true);
    try {
      const current = await firstValueFrom(this.api.get<WorkspaceStampIdentity>(this.path(workspace.id)));
      if (!current.can_edit) {
        this.apply(current);
        return;
      }
      this.logoUploadOpen.set(true);
    } catch (error) {
      await this.feedback.error(error);
    } finally {
      this.busy.set(false);
    }
  }

  async selectLogo(file: File): Promise<void> {
    if (!this.identity()?.can_edit || !this.logoUploadOpen() || this.busy()) return;
    if (file.type !== 'image/png' || file.size > 256_000) {
      await this.feedback.warning(this.labels().badFile);
      return;
    }
    this.busy.set(true);
    try {
      const image = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.onabort = () => reject(new Error('Logo read aborted'));
        reader.readAsDataURL(file);
      });
      this.logoFilename.set(file.name);
      this.draft.update(current => ({ ...current, show_logo: true, logo_png_data_url: image }));
    } catch (error) {
      await this.feedback.error(error);
    } finally {
      this.busy.set(false);
    }
  }

  removeLogo(): void {
    this.logoFilename.set('');
    this.draft.update(current => ({ ...current, show_logo: false, logo_png_data_url: null }));
  }

  async save(restore = false): Promise<void> {
    const workspace = this.tenant();
    const identity = this.identity();
    if (!workspace || !identity?.can_edit || this.busy() || (!restore && !this.dirty())) return;
    if (restore && !identity.can_restore) return;
    const path = this.path(workspace.id);
    const draft = this.draft();
    this.busy.set(true);
    try {
      if (restore) {
        const restored = await firstValueFrom(
          this.api.delete<WorkspaceStampIdentity>(`${path}/logo?expected_revision=${identity.revision}`),
        );
        this.apply(restored);
      } else {
        const result = identity.can_configure
          ? await firstValueFrom(this.api.put<WorkspaceStampIdentity>(path, { customization: draft, expected_revision: identity.revision }))
          : await firstValueFrom(this.api.put<WorkspaceStampIdentity>(`${path}/logo`, { logo_png_data_url: draft.logo_png_data_url, expected_revision: identity.revision }));
        this.apply(result);
      }
      await this.feedback.success(this.labels().saved);
    } catch (error) {
      await this.feedback.error(error);
    } finally {
      this.busy.set(false);
    }
  }

  restore(): Promise<void> { return this.save(true); }

  private path(id: string): string { return `/tenants/${id}/stamp-identity`; }

  private apply(identity: WorkspaceStampIdentity): void {
    this.logoUploadOpen.set(false);
    this.logoFilename.set('');
    this.identity.set(identity);
    this.draft.set({ ...defaults, ...identity.customization });
  }
}
