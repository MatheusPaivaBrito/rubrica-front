import { Component, Input, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { ApiService } from '../core/api.service';
import { FeedbackService } from '../core/feedback.service';
import { I18nService } from '../core/i18n.service';
import { StampCustomization, TenantItem } from '../core/models';

interface WorkspaceStampIdentity {
  revision: string;
  customization: StampCustomization | null;
  inherited: boolean;
  can_edit: boolean;
  can_restore: boolean;
}

const labels = {
  'pt-BR': { title: 'Identidade visual do workspace', inherited: 'Usa o padrão da sede', restore: 'Restaurar padrão da sede', logo: 'Enviar logo PNG', saved: 'Identidade visual atualizada', badFile: 'Selecione um PNG de até 256 KB.' },
  en: { title: 'Workspace visual identity', inherited: 'Uses headquarters defaults', restore: 'Restore headquarters defaults', logo: 'Upload PNG logo', saved: 'Visual identity updated', badFile: 'Choose a PNG up to 256 KB.' },
  es: { title: 'Identidad visual del espacio', inherited: 'Usa el estándar de la sede', restore: 'Restaurar estándar de la sede', logo: 'Subir logo PNG', saved: 'Identidad visual actualizada', badFile: 'Elige un PNG de hasta 256 KB.' },
  'ja-JP': { title: 'ワークスペースのブランド設定', inherited: '本社の既定を使用', restore: '本社の既定に戻す', logo: 'PNGロゴをアップロード', saved: 'ブランド設定を更新しました', badFile: '256 KB以下のPNGを選択してください。' },
};

@Component({
  selector: 'app-workspace-stamp-identity',
  standalone: true,
  template: `
    <details class="card stamp-identity-panel" #panel (toggle)="panel.open && load()">
      <summary>{{ copy().title }} · {{ tenant.name }}</summary>
      @if (identity(); as state) {
        @if (state.inherited) { <p class="muted">{{ copy().inherited }}</p> }
        @if (state.customization?.show_logo && state.customization?.logo_png_data_url; as logo) {
          <img class="stamp-identity-logo" [src]="logo" [alt]="tenant.name" />
        }
        @if (state.can_edit) {
          <label class="form-field">
            <span class="field-label">{{ copy().logo }}</span>
            <input type="file" accept="image/png,.png" [disabled]="busy()" (change)="selectLogo($event)" />
          </label>
        }
        @if (state.can_restore) {
          <button type="button" class="button secondary compact" [disabled]="busy()" (click)="restore()">
            {{ copy().restore }}
          </button>
        }
      }
      @if (busy()) { <p role="status">{{ i18n.text('workspaceLoading') }}</p> }
    </details>
  `,
  styles: [`
    .stamp-identity-panel { margin-block-end: 1rem; }
    summary { cursor: pointer; font-weight: 700; overflow-wrap: anywhere; }
    .stamp-identity-logo { display: block; max-width: min(10rem, 100%); max-height: 5rem; object-fit: contain; margin-block: .75rem; }
    .form-field { margin-block: .75rem; }
  `],
})
export class WorkspaceStampIdentityComponent {
  @Input({ required: true }) tenant!: TenantItem;
  readonly i18n = inject(I18nService);
  private readonly api = inject(ApiService);
  private readonly feedback = inject(FeedbackService);
  readonly identity = signal<WorkspaceStampIdentity | null>(null);
  readonly busy = signal(false);
  copy() { return labels[this.i18n.locale()]; }

  async load(): Promise<void> {
    if (this.busy()) return;
    await this.update();
  }

  async selectLogo(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.type !== 'image/png' || file.size > 256_000) {
      await this.feedback.warning(this.copy().badFile);
      return;
    }
    await this.update(file);
  }

  async restore(): Promise<void> {
    await this.update(null);
  }

  private async update(file?: File | null): Promise<void> {
    if (this.busy()) return;
    const revision = this.identity()?.revision;
    if (file !== undefined && !revision) return;
    const tenantId = this.tenant.id;
    const path = `/tenants/${tenantId}/stamp-identity`;
    this.busy.set(true);
    try {
      let identity: WorkspaceStampIdentity;
      if (file === undefined) {
        identity = await firstValueFrom(this.api.get<WorkspaceStampIdentity>(path));
      } else if (file === null) {
        await firstValueFrom(this.api.delete(`${path}/logo?expected_revision=${revision}`));
        identity = await firstValueFrom(this.api.get<WorkspaceStampIdentity>(path));
      } else {
        const logo = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(file);
        });
        identity = await firstValueFrom(this.api.put<WorkspaceStampIdentity>(`${path}/logo`, { logo_png_data_url: logo, expected_revision: revision }));
      }
      if (this.tenant.id !== tenantId) return;
      this.identity.set(identity);
      if (file !== undefined) await this.feedback.success(this.copy().saved);
    } catch (error) {
      if (this.tenant.id === tenantId) await this.feedback.error(error);
    } finally {
      this.busy.set(false);
    }
  }
}
