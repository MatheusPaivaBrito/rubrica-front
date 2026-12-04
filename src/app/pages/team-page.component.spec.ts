import { signal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { TeamPageComponent, shouldLeaveTeamPage } from './team-page.component';
import type { TenantMember, TenantTeam } from '../core/models';

function team(memberLimit: number | null, requiresSelection: boolean): TenantTeam {
  return {
    current_member_id: 'admin', member_limit: memberLimit,
    active_count: memberLimit === null ? 12 : requiresSelection ? memberLimit + 1 : memberLimit,
    requires_selection: requiresSelection, can_manage: true, members: [],
    current_seat_member_ids: [], next_cycle_member_ids: [],
    next_cycle_starts_at: null, seat_roster_locked: true,
  };
}

describe('shouldLeaveTeamPage', () => {
  it('keeps the team page open after a downgrade until excess members are suspended', () => {
    expect(shouldLeaveTeamPage(team(1, true))).toBe(false);
  });

  it('leaves the team page when a single-member plan is already regularized', () => {
    expect(shouldLeaveTeamPage(team(1, false))).toBe(true);
  });

  it('keeps the team page available for multi-member plans', () => {
    expect(shouldLeaveTeamPage(team(3, false))).toBe(false);
  });

  it('keeps the team page available for unlimited lifetime tenants', () => {
    expect(shouldLeaveTeamPage(team(null, false))).toBe(false);
  });
});

describe('saving member permissions', () => {
  const member: TenantMember = {
    id: 'member', auth_user_id: 'member@example.test', role: 'member', status: 'active',
    document_scope: 'own', sign_company_only: false,
  };

  function editor() {
    const updated = team(10, false);
    const patch = vi.fn().mockReturnValue(of(updated));
    const state = {
      tenant: () => ({ id: 'workspace-a', kind: 'business' }),
      api: { patch },
      team: signal(team(10, false)),
      selected: signal(new Set(['admin'])),
      draftRole: signal<TenantMember['role']>('auditor'),
      draftScope: signal<'all' | 'own'>('all'),
      draftCompanyOnly: signal(true),
      draftDocumentLimit: signal<number | null>(null),
      draftShowWorkspaceQuota: signal(false),
      quotaValid: TeamPageComponent.prototype.quotaValid,
      draftStampAccess: signal<NonNullable<TenantMember["stamp_access"]>>("placement"),
      draftBranchLogo: signal(false),
      draftRequestLogo: signal(false),
      permissionsSaved: signal(false),
      permissionError: signal(''),
      saving: signal(false),
      feedback: { message: () => 'Falha temporária' },
      permissionsDirty: TeamPageComponent.prototype.permissionsDirty,
    };
    const save = () => TeamPageComponent.prototype.savePermissions.call(state as unknown as TeamPageComponent, member);
    return { state, patch, updated, save };
  }

  it('keeps the draft and next-cycle selections after a failed request and allows retry', async () => {
    const { state, patch, updated, save } = editor();
    patch.mockReturnValueOnce(throwError(() => new Error('temporary')));
    await save();

    expect(state.permissionError()).toBe('Falha temporária');
    expect(state.saving()).toBe(false);
    expect(state.permissionsSaved()).toBe(false);
    expect(state.draftScope()).toBe('all');
    expect(state.selected()).toEqual(new Set(['admin']));
    expect(state.team()).not.toBe(updated);

    await save();
    expect(patch).toHaveBeenCalledTimes(2);
    expect(patch).toHaveBeenLastCalledWith('/tenants/workspace-a/team/member/role', {
      role: 'auditor', document_scope: 'all', sign_company_only: true, stamp_access: undefined, edit_branch_logo: undefined,
    });
    expect(state.team()).toBe(updated);
    expect(state.permissionsSaved()).toBe(true);
    expect(state.permissionError()).toBe('');
    expect(state.selected()).toEqual(new Set(['admin']));
  });

  it('omits file scope and preserves the signing permission when promoting a member to admin', async () => {
    const { state, patch, save } = editor();
    state.draftRole.set('admin');
    await save();
    expect(patch).toHaveBeenCalledWith('/tenants/workspace-a/team/member/role', {
      role: 'admin', document_scope: undefined, sign_company_only: true, stamp_access: undefined, edit_branch_logo: undefined,
    });
  });

  it('saves a zero upload cap and visibility independently', async () => {
    const { state, patch, save } = editor();
    state.draftDocumentLimit.set(0);
    state.draftShowWorkspaceQuota.set(true);
    await save();
    expect(patch).toHaveBeenCalledWith('/tenants/workspace-a/team/member/role', expect.objectContaining({
      document_quota: { limit: 0, show_workspace_quota: true },
    }));
  });

  it('does not submit a fractional document cap', async () => {
    const { state, patch, save } = editor();
    state.draftDocumentLimit.set(1.5);
    await save();
    expect(patch).not.toHaveBeenCalled();
  });

  it('delegates branch logo editing independently from the auditor role', async () => {
    const { state, patch, save } = editor();
    state.team.set({ ...state.team(), organization_root: false });
    state.draftBranchLogo.set(true);
    await save();
    expect(patch).toHaveBeenCalledWith('/tenants/workspace-a/team/member/role', expect.objectContaining({
      role: 'auditor', edit_branch_logo: true, stamp_access: undefined,
    }));
  });

  it('combines formatting, placement and branch logo permissions', async () => {
    const { state, patch, save } = editor();
    state.team.set({ ...state.team(), organization_root: false });
    state.draftRole.set('member');
    state.draftStampAccess.set('default');
    state.draftBranchLogo.set(true);
    const component = state as unknown as TeamPageComponent;

    TeamPageComponent.prototype.toggleStampPermission.call(component, 'configure', {
      target: { checked: true },
    } as unknown as Event);
    expect(state.draftStampAccess()).toBe('configure');
    await save();
    expect(patch).toHaveBeenCalledWith('/tenants/workspace-a/team/member/role', expect.objectContaining({
      stamp_access: 'configure', edit_branch_logo: true,
    }));
  });

  it('delegates request logos for members of the main workspace without changing branch permissions', async () => {
    const { state, patch, save } = editor();
    state.draftRole.set('member');
    state.draftStampAccess.set('default');
    TeamPageComponent.prototype.setDraftRequestLogo.call(state as unknown as TeamPageComponent, {
      target: { checked: true },
    } as unknown as Event);
    expect(state.draftStampAccess()).toBe('configure');

    await save();

    expect(patch).toHaveBeenCalledWith('/tenants/workspace-a/team/member/role', expect.objectContaining({
      stamp_access: 'configure', edit_request_logo: true, edit_branch_logo: undefined,
    }));
  });

  it('sends no request for unchanged permissions', async () => {
    const { state, patch, save } = editor();
    state.draftRole.set('member');
    state.draftScope.set('own');
    state.draftCompanyOnly.set(false);
    await save();
    expect(patch).not.toHaveBeenCalled();
  });
});
