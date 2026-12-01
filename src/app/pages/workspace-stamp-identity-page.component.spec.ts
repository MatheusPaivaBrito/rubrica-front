import { signal } from '@angular/core';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { WorkspaceStampIdentityPageComponent } from './workspace-stamp-identity-page.component';

describe('workspace visual identity settings', () => {
  it.each([true, false])('sends the allowed configuration for can_configure=%s', async (canConfigure) => {
    const original = {
      revision: 'existing-revision', customization: null, inherited: true,
      can_edit: true, can_configure: canConfigure, can_restore: false,
    };
    const draft = {
      template: 'business', display_variant: 'minimal', primary_color: '#661122',
      show_logo: true, logo_png_data_url: 'data:image/png;base64,fixture', require_drawn_signature: true,
    };
    const put = vi.fn(() => of({ ...original, revision: 'updated-revision', customization: draft }));
    const page = Object.assign(Object.create(WorkspaceStampIdentityPageComponent.prototype), {
      tenant: signal({ id: 'branch' }),
      identity: signal(original),
      draft: signal(draft),
      busy: signal(false),
      logoFilename: signal(''),
      i18n: { locale: () => 'pt-BR' },
      api: { put },
      feedback: { success: vi.fn(), error: vi.fn() },
    }) as WorkspaceStampIdentityPageComponent;

    await page.save();

    const path = '/tenants/branch/stamp-identity';
    if (canConfigure) {
      expect(put).toHaveBeenCalledWith(path, { customization: draft, expected_revision: original.revision });
    } else {
      expect(put).toHaveBeenCalledWith(`${path}/logo`, {
        logo_png_data_url: draft.logo_png_data_url, expected_revision: original.revision,
      });
    }
    expect(page.identity()?.revision).toBe('updated-revision');
  });
});
