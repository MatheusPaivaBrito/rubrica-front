import { signal } from '@angular/core';
import { of, throwError } from 'rxjs';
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

  it('preserves the pending logo and revision after a conflict', async () => {
    const original = {
      revision: 'original-revision', customization: null, inherited: true,
      can_edit: true, can_configure: false, can_restore: false,
    };
    const logo = 'data:image/png;base64,fixture';
    const conflict = { status: 409 };
    const put = vi.fn(() => throwError(() => conflict));
    const error = vi.fn();
    const success = vi.fn();
    const page = Object.assign(Object.create(WorkspaceStampIdentityPageComponent.prototype), {
      tenant: signal({ id: 'branch' }),
      identity: signal(original),
      draft: signal({ show_logo: true, logo_png_data_url: logo }),
      busy: signal(false),
      logoFilename: signal('pending.png'),
      api: { put },
      feedback: { error, success },
    }) as WorkspaceStampIdentityPageComponent;

    await page.save();

    expect(put).toHaveBeenCalledWith('/tenants/branch/stamp-identity/logo', {
      logo_png_data_url: logo, expected_revision: original.revision,
    });
    expect(error).toHaveBeenCalledWith(conflict);
    expect(success).not.toHaveBeenCalled();
    expect(page.identity()).toEqual(original);
    expect(page.draft().logo_png_data_url).toBe(logo);
    expect(page.logoFilename()).toBe('pending.png');
    expect(page.busy()).toBe(false);
  });
});
