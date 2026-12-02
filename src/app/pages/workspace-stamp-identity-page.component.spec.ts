import { signal } from '@angular/core';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { WorkspaceStampIdentityPageComponent } from './workspace-stamp-identity-page.component';

describe('workspace visual identity settings', () => {
  it.each([true, false])('checks current logo editing access before opening the dropzone (%s)', async (allowed) => {
    const response = new Subject<unknown>();
    const get = vi.fn(() => response);
    const page = Object.assign(Object.create(WorkspaceStampIdentityPageComponent.prototype), {
      tenant: signal({ id: 'branch' }),
      identity: signal({ revision: 'before', can_edit: true }),
      draft: signal({}),
      busy: signal(false),
      logoUploadOpen: signal(false),
      logoFilename: signal(''),
      api: { get },
    }) as WorkspaceStampIdentityPageComponent;

    const opening = page.openLogoUpload();
    expect(get).toHaveBeenCalledWith('/tenants/branch/stamp-identity');
    expect(page.logoUploadOpen()).toBe(false);
    response.next({ revision: 'current', can_edit: allowed });
    await opening;
    expect(page.logoUploadOpen()).toBe(allowed);
    expect(page.identity()?.can_edit).toBe(allowed);
  });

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
      logoUploadOpen: signal(true),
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
      logoUploadOpen: signal(true),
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
  it('blocks saving while a selected logo is still loading', async () => {
    const put = vi.fn(() => of({
      revision: 'next', customization: null, inherited: false,
      can_edit: true, can_configure: false, can_restore: false,
    }));
    const page = Object.assign(Object.create(WorkspaceStampIdentityPageComponent.prototype), {
      tenant: signal({ id: 'branch' }),
      identity: signal({ revision: 'current', can_edit: true, can_configure: false }),
      draft: signal({ show_logo: false, logo_png_data_url: null }),
      busy: signal(false),
      logoUploadOpen: signal(true),
      logoFilename: signal(''),
      i18n: { locale: () => 'pt-BR' },
      api: { put },
      feedback: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
    }) as WorkspaceStampIdentityPageComponent;

    const reading = page.selectLogo(new File(['logo bytes'], 'new.png', { type: 'image/png' }));
    expect(page.busy()).toBe(true);
    await page.save();
    expect(put).not.toHaveBeenCalled();

    await reading;
    expect(page.busy()).toBe(false);
    expect(page.logoFilename()).toBe('new.png');
    await page.save();
    expect(put).toHaveBeenCalledWith('/tenants/branch/stamp-identity/logo', {
      logo_png_data_url: 'data:image/png;base64,bG9nbyBieXRlcw==', expected_revision: 'current',
    });
  });

  it('uses the restored branch settings even if a subsequent read would fail', async () => {
    const previous = { revision: 'previous', customization: null, can_edit: true, can_configure: false, can_restore: true };
    const restored = {
      ...previous, inherited: true, revision: 'restored', can_restore: false,
      customization: { show_logo: true, logo_png_data_url: 'data:image/png;base64,inherited' },
    };
    const remove = vi.fn(() => of(restored));
    const get = vi.fn(() => throwError(() => new Error('second request unavailable')));
    const feedback = { success: vi.fn(), error: vi.fn() };
    const page = Object.assign(Object.create(WorkspaceStampIdentityPageComponent.prototype), {
      tenant: signal({ id: 'branch' }),
      identity: signal(previous),
      draft: signal({ show_logo: true, logo_png_data_url: 'data:image/png;base64,pending' }),
      busy: signal(false),
      logoUploadOpen: signal(true),
      logoFilename: signal('pending.png'),
      i18n: { locale: () => 'pt-BR' },
      api: { delete: remove, get },
      feedback,
    }) as WorkspaceStampIdentityPageComponent;

    await page.restore();

    expect(remove).toHaveBeenCalledWith('/tenants/branch/stamp-identity/logo?expected_revision=previous');
    expect(get).not.toHaveBeenCalled();
    expect(page.identity()).toEqual(restored);
    expect(page.draft().logo_png_data_url).toBe('data:image/png;base64,inherited');
    expect(page.logoFilename()).toBe('');
    expect(feedback.success).toHaveBeenCalledOnce();
    expect(feedback.error).not.toHaveBeenCalled();
  });

});
