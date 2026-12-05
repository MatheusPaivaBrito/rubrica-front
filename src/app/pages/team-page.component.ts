import { Component, ElementRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { StampAccess } from '../core/models';
import { ApiService } from '../core/api.service';
import { AuthService, tenantDashboardUrl } from '../core/auth.service';
import { FeedbackService } from '../core/feedback.service';
import { I18nService } from '../core/i18n.service';
import { DocumentScope, TenantItem, TenantMember, TenantTeam } from '../core/models';
import { companyDocumentLabel, countryOptions, documentInput, formatDocument, personalDocumentOptions } from '../core/identity-documents';
import { teamCopy } from '../core/team-copy';
import { WorkspaceSidebarComponent } from '../components/workspace-sidebar.component';
import { RubricaSelectComponent, RubricaSelectOption } from '../components/rubrica-select.component';

interface BranchReview {
  id: string;
  legal_name: string;
  cnpj_masked: string;
  registration_type?: string | null;
  registration_country?: string | null;
  status: 'pending' | 'approved' | 'rejected';
  workspace_active?: boolean;
  workspace_closed?: boolean;
  business_tenant_id?: string | null;
  member_count: number;
  current_workspace?: boolean;
}

@Component({
  standalone: true, imports: [WorkspaceSidebarComponent, FormsModule, NgTemplateOutlet, RubricaSelectComponent, RouterLink],
  styles: [`
    .team-roster { padding: 0; overflow: visible; }
    .team-roster-header, .team-roster-footer {
      display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap;
      gap: 1rem; padding: 1.25rem 1.5rem;
    }
    .team-roster h2, .team-roster p { margin: 0; }
    .team-roster-header p { margin-top: .35rem; }
    .team-seat-count { display: grid; gap: .2rem; border-radius: .65rem; background: #f3f6fa; padding: .65rem 1rem; }
    .team-seat-count strong { font-size: 1.25rem; line-height: 1.1; }
    .team-seat-count small, .team-member-identity small { color: #53647a; }
    .team-members { list-style: none; padding: 0; margin: 0; }
    .team-member, .team-roster-footer { border-top: 1px solid #e6ecf3; }
    .team-member-summary {
      display: grid; grid-template-columns: minmax(0, 1fr) minmax(6rem, auto) minmax(6rem, auto) 7rem;
      align-items: center; gap: 1rem; padding: .85rem 1.5rem;
    }
    .team-member-identity { display: flex; align-items: center; gap: .75rem; min-width: 0; }
    .team-member-identity strong { display: block; overflow-wrap: anywhere; }
    .team-member-identity small { display: block; margin-top: .15rem; }
    .team-avatar { display: grid; place-items: center; flex: 0 0 2.25rem; height: 2.25rem; border-radius: .65rem; background: #eef3f9; color: #354960; font-weight: 700; }
    .team-member-summary .badge { justify-self: start; }
    .team-seat-option { display: inline-flex; align-items: center; gap: .5rem; font-size: .875rem; margin: 0; }
    .team-seat-option input.team-checkbox { inline-size: 1rem; block-size: 1rem; min-height: 0; flex: 0 0 1rem; padding: 0; margin: 0; }
    .team-manage { min-width: 0; padding: .45rem .65rem; justify-self: stretch; }
    .team-permissions-dialog { margin: auto; width: min(37rem, calc(100% - 2rem)); max-height: calc(100dvh - 2rem); overflow: hidden; border: 1px solid #e6ecf3; padding: 0; color: inherit; }
    .team-permissions-dialog:not([open]) { display: none; }
    .team-permissions-dialog[open] { display: flex; flex-direction: column; }
    .team-permissions-dialog .modal-header, .team-permissions-dialog .modal-footer { flex: 0 0 auto; }
    .team-permissions-dialog .modal-footer { position: static; margin: 0; flex-wrap: wrap; }
    .team-permissions-dialog::backdrop { background: rgb(22 34 52 / .5); }
    .team-permissions-dialog .modal-header p { margin: .3rem 0 0; overflow-wrap: anywhere; }
    .team-member-settings { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .85rem 1rem; min-height: 0; overflow: auto; overscroll-behavior: contain; }
    .team-member-settings > :not(.form-field) { grid-column: 1 / -1; }
    @media (max-width: 540px) {
      .team-member-settings { grid-template-columns: minmax(0, 1fr); }
    }
    .team-member-settings .form-field small { line-height: 1.4; }
    .team-stamp-permissions { min-width: 0; margin: 0; padding: .65rem .8rem .8rem; border: 1px solid #e6ecf3; border-radius: .65rem; }
    .team-stamp-permissions legend { width: auto; margin: 0; padding: 0 .25rem; float: none; }
    .team-stamp-permissions > div { display: grid; gap: .65rem; }
    .team-stamp-permission-help { margin: .15rem 0 0 1.5rem; }
    .team-member-actions { border-top: 1px solid #e6ecf3; padding-top: .85rem; }
    .team-member-actions p { margin: .35rem 0 0; }
    .team-member-actions { display: flex; flex-wrap: wrap; gap: .5rem; grid-column: 1 / -1; }
    .team-destructive { color: #a82035; }
    .team-container { align-content: start; }
    .branch-section { display: grid; align-content: start; gap: 1rem; }
    .branch-section h2, .branch-section p { margin: 0; }
    .branch-controls { display: grid; grid-template-columns: minmax(0, 1fr) minmax(10rem, 20rem) auto; align-items: end; gap: .75rem 1rem; padding: 1rem; }
    .branch-controls h2 { align-self: center; }
    .branch-create { display: inline-flex; align-items: center; gap: .4rem; justify-self: start; text-decoration: none; }
    .branch-list { display: grid; align-content: start; gap: .7rem; }
    .branch-card { padding: 0; }
    .branch-card.current-branch { border-color: #ccd8e6; }
    .branch-search { min-width: 0; }
    .branch-pagination { display: flex; justify-content: space-between; align-items: center; gap: .5rem; }
    .branch-list-empty { padding: .85rem 1rem; }
    .branch-card-header { width: 100%; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .6rem; padding: .85rem 1rem; }
    button.branch-card-header { color: inherit; text-align: left; background: transparent; border: 0; border-radius: inherit; cursor: pointer; }
    .branch-card-header:hover { background: #f5f8fc; }
    .branch-card-header:focus-visible { outline: 2px solid #a82035; outline-offset: -3px; }
    .branch-card-name { display: grid; min-width: 0; gap: .2rem; overflow-wrap: anywhere; }
    .branch-card-meta { display: flex; align-items: center; flex-wrap: wrap; gap: .6rem; }
    .branch-card-body { display: grid; gap: .75rem; padding: 1rem; border-top: 1px solid #e6ecf3; }
    .branch-card-body .team-roster { border: 0; border-radius: 0; box-shadow: none; }
    .branch-card-body .team-roster-header { padding: .25rem .5rem .85rem; }
    .branch-panel { display: grid; grid-template-rows: 0fr; transition: grid-template-rows .22s ease; }
    .branch-panel.is-open { grid-template-rows: 1fr; }
    .branch-panel-clip { min-height: 0; overflow: hidden; }
    .branch-chevron { transition: transform .22s ease; }
    .branch-chevron.is-open { transform: rotate(180deg); }
    @media (prefers-reduced-motion: reduce) {
      .branch-panel, .branch-chevron { transition: none; }
    }
    .permission-feedback { margin: 0 1.25rem .5rem; }
    .branch-card-body > .button { justify-self: start; }
    .branch-card-body td:first-child { overflow-wrap: anywhere; }
    @media (max-width: 700px) {
      .branch-controls { grid-template-columns: minmax(0, 1fr) auto; }
      .branch-search { grid-column: 1 / -1; grid-row: 2; }
      .branch-create { grid-column: 2; grid-row: 1; }
      .team-member-summary { grid-template-columns: 1fr auto; gap: .65rem; }
      .team-member-identity { grid-column: 1 / -1; }
      .team-manage { grid-column: 1 / -1; justify-self: start; }
    }
  `],
  template: `<main class="shell">
    <div class="workspace-layout"><app-workspace-sidebar [tenant]="tenant()" />
      <section class="container dashboard-container team-container">
        <header class="dashboard-header"><div><p class="eyebrow">{{ tenant()?.name }}</p><h1>{{ copy().team }}</h1><p class="muted">{{ copy().help }}</p></div>
          @if (team()?.can_manage && !team()?.export_until && !team()?.can_request_branch) { <button class="button" (click)="openInvite()"><i class="bi bi-person-plus" aria-hidden="true"></i> {{ inviteLabel() }}</button> }
        </header>
        @if (loading()) { <p class="notice">{{ i18n.text('loading') }}</p> }
        @else if (team(); as state) {
          @if (!state.export_until) {
          @if (state.requires_selection) { <p class="notice warning" role="alert">{{ copy().overLimit }}</p> }
          @if (!state.can_manage) { <p class="notice">{{ copy().readonly }}</p> }
          <ng-template #workspaceRoster>
          <article class="card team-roster">
            <div class="team-roster-header">
              <div><h2>{{ copy().choose }}</h2><p class="muted">{{ cycleHelp(state) }}</p><p class="muted">{{ permissionHelp('seat') }}</p></div>
              <div class="team-seat-count"><strong>{{ selected().size }} / {{ memberLimitLabel(state) }}</strong><small>{{ copy().selected }}</small></div>
            </div>
            <ul class="team-members">
              @for (member of state.members; track member.id) {
                <li class="team-member">
                  <div class="team-member-summary">
                    <div class="team-member-identity">
                      <span class="team-avatar" aria-hidden="true">{{ member.auth_user_id.slice(0, 1).toUpperCase() }}</span>
                      <div><strong>{{ member.auth_user_id }}</strong><small>{{ roleLabel(member) }}</small></div>
                    </div>
                    <span class="badge" [class.complete]="member.status === 'active'">{{ member.status === 'active' ? copy().active : member.status === 'offboarded' ? offboardedLabel() : withoutSeatLabel() }}</span>
                    <label class="team-seat-option">
                      <input class="team-checkbox" type="checkbox" [attr.aria-label]="copy().choose + ' · ' + member.auth_user_id"
                        [checked]="selected().has(member.id)" [disabled]="disabled(member)" (change)="toggle(member.id)" />
                      {{ seatLabel() }}
                    </label>
                    @if (state.can_manage && (member.id !== state.current_member_id || tenant()?.kind === 'business')) {
                      <button type="button" class="button secondary team-manage"
                        aria-haspopup="dialog"
                        (click)="openPermissions(member.id)">
                        {{ manageLabel() }}
                      </button>
                    }
                  </div>
                </li>
              }
            </ul>
            <footer class="team-roster-footer">
              <div><p class="muted">{{ copy().preserved }}</p>@if (saved()) { <p role="status">{{ copy().saved }}</p> }</div>
              @if (state.can_manage) {
                <button class="button" [disabled]="saving() || !dirty() || exceedsMemberLimit(state)" (click)="save()">{{ saving() ? i18n.text('loading') : copy().save }}</button>
              }
            </footer>
          </article>
          </ng-template>
          @if (!state.can_request_branch) {
            <ng-container [ngTemplateOutlet]="workspaceRoster" />
          }
          @if (state.can_request_branch) {
            <section class="branch-section">
              <div class="card branch-controls">
                <h2>{{ branchLabel() }}</h2>
                <label class="branch-search">{{ branchCopy('search') }}
                  <input type="search" [value]="branchSearch()" (input)="setBranchSearch($event)" />
                </label>
                <a class="button secondary branch-create" routerLink="../plan" fragment="billing-branches">
                  <i class="bi bi-plus-lg" aria-hidden="true"></i>{{ createBranchLabel() }}
                </a>
              </div>
              <div class="branch-list">
              @for (branch of visibleBranches(); track branch.id) {
                <article class="card branch-card" [class.current-branch]="branch.current_workspace">
                    <button type="button" class="branch-card-header" [attr.aria-expanded]="expandedBranch() === branch.id"
                      [attr.aria-controls]="'branch-members-' + branch.id" (click)="toggleBranch(branch)">
                      <span class="branch-card-name"><strong>{{ branch.legal_name }}</strong>@if (branch.cnpj_masked) { <small class="muted">{{ companyRegistrationLabel(branch.registration_type) }} {{ branch.cnpj_masked }}</small> }</span>
                      <span class="branch-card-meta">
                        {{ branch.workspace_active ? branchMemberCount(branch.member_count) : branchStatus(branch) }}
                        @if (branch.current_workspace) { <span class="muted">· {{ activeMemberCount(state.active_count) }}</span> }
                        <i class="bi bi-chevron-down branch-chevron" [class.is-open]="expandedBranch() === branch.id" aria-hidden="true"></i>
                      </span>
                    </button>
                    <div class="branch-panel" [id]="'branch-members-' + branch.id"
                      [class.is-open]="expandedBranch() === branch.id" [attr.inert]="expandedBranch() === branch.id ? null : ''">
                      <div class="branch-panel-clip"><div class="branch-card-body">
                        @if (branch.current_workspace) {
                          <button type="button" class="button secondary" (click)="openInvite()"><i class="bi bi-person-plus" aria-hidden="true"></i> {{ inviteLabel() }}</button>
                          <ng-container [ngTemplateOutlet]="workspaceRoster" />
                        } @else if (branch.workspace_active && branch.business_tenant_id) {
                        <button type="button" class="button secondary" (click)="openInvite(branch)"><i class="bi bi-person-plus" aria-hidden="true"></i> {{ inviteLabel() }}</button>
                        @if (branchLoading() === branch.id) { <p role="status">{{ i18n.text('loading') }}</p> }
                        @else if (branchMembers()[branch.id]; as members) {
                          @if (!members.length) { <p class="muted">{{ emptyBranchLabel() }}</p> }
                          @else {
                            <div class="table-wrap"><table class="data-table"><thead><tr><th>{{ i18n.text('email') }}</th><th>{{ i18n.text('profile') }}</th><th>{{ i18n.text('status') }}</th></tr></thead>
                              <tbody>
                                @for (member of members; track member.id) {
                                  <tr><td [attr.data-label]="i18n.text('email')">{{ member.auth_user_id }}</td>
                                    <td [attr.data-label]="i18n.text('profile')">{{ roleLabel(member) }}</td>
                                    <td [attr.data-label]="i18n.text('status')">{{ member.status === 'active' ? copy().active : member.status === 'offboarded' ? offboardedLabel() : withoutSeatLabel() }}</td></tr>
                                }
                              </tbody>
                            </table></div>
                          }
                        }
                        } @else {
                          <p class="muted">{{ branchDetail(branch) }}</p>
                          @if (branch.status === 'approved' && !branch.workspace_closed) {
                            <a class="button secondary" routerLink="../plan" fragment="billing-branches">{{ branchCheckoutLabel() }}</a>
                          }
                        }
                      </div></div>
                    </div>
                </article>
              } @empty {
                <p class="muted branch-list-empty">{{ branchCopy('noResults') }}</p>
              }
              </div>
              @if (branchPageCount() > 1) {
                <nav class="branch-pagination" [attr.aria-label]="branchLabel()">
                  <button type="button" class="button secondary" [disabled]="branchPage() === 0" (click)="moveBranchPage(-1)">{{ branchCopy('previous') }}</button>
                  <span>{{ branchPage() + 1 }} / {{ branchPageCount() }}</span>
                  <button type="button" class="button secondary" [disabled]="branchPage() + 1 >= branchPageCount()" (click)="moveBranchPage(1)">{{ branchCopy('next') }}</button>
                </nav>
              }
            </section>
          }
          }
          @if (state.export_until) { <p class="notice" role="status">{{ exportNotice(state.export_until) }}</p> }
        } @else { <p class="notice">{{ copy().empty }}</p> }
      </section>
    </div>
    <dialog #permissionsDialog class="app-modal team-permissions-dialog" aria-labelledby="team-permissions-title"
      (close)="expandedMember.set(null)" (cancel)="saving() && $event.preventDefault()">
      @if (permissionMember(); as member) {
        <header class="modal-header">
          <div><h2 id="team-permissions-title">{{ manageLabel() }}</h2><p class="muted">{{ member.auth_user_id }}</p></div>
          <button type="button" class="icon-button" [attr.aria-label]="i18n.text('close')" [disabled]="saving()" (click)="permissionsDialog.close()">×</button>
        </header>
                    <div class="modal-body team-member-settings">
                      <div class="form-field"><span class="field-label">{{ i18n.text('profile') }}</span>
                        <small class="muted">{{ permissionHelp('role') }}</small>
                        <app-rubrica-select [ariaLabel]="i18n.text('profile') + ' · ' + member.auth_user_id"
                          [disabled]="saving() || member.id === team()?.current_member_id" [value]="draftRole()" [options]="workspaceRoleOptions(member)" (valueChange)="setDraftRole($event)" />
                      </div>
                      <div class="form-field"><span class="field-label">{{ documentScopeLabel() }}</span>
                        <small class="muted">{{ permissionHelp('files') }}</small>
                        @if (draftRole() === 'admin') { <span>{{ documentScopeText('all') }}</span> }
                        @else {
                          <app-rubrica-select [ariaLabel]="documentScopeLabel() + ' · ' + member.auth_user_id"
                            [disabled]="saving()" [value]="draftScope()" [options]="documentScopeOptions(member)"
                            (valueChange)="setDraftScope($event)" />
                        }
                      </div>
                      @if (draftRole() === 'admin' && member.role !== 'admin') {
                        <p class="notice warning">{{ administratorAccessNotice() }}</p>
                      }
                      @if (tenant()?.kind === 'business') {
                        <label class="team-seat-option team-company-option">
                          <input class="team-checkbox" type="checkbox" [checked]="!draftCompanyOnly()" [disabled]="saving()"
                            (change)="setDraftCompanyOnly($event)" />
                          {{ memberQuotaCopy().personal }}
                        </label><small class="muted">{{ memberQuotaCopy().personalHelp }}</small>
                        <label class="form-field">
                          <span class="field-label">{{ memberQuotaCopy().limit }}</span>
                          <input type="number" min="0" max="1000000" step="1" [disabled]="saving()"
                            [ngModel]="draftDocumentLimit()" (ngModelChange)="draftDocumentLimit.set($event); permissionsSaved.set(false)" />
                          <small class="muted">{{ memberQuotaCopy().limitHelp }}</small>
                        </label>
                        @if (draftRole() !== 'admin') {
                          <label class="team-seat-option">
                            <input class="team-checkbox" type="checkbox" [checked]="draftShowWorkspaceQuota()" [disabled]="saving()"
                              (change)="setDraftShowWorkspaceQuota($event)" />
                            {{ memberQuotaCopy().visible }}
                          </label>
                        }
                      }
                      @if (tenant()?.kind === 'business' && (draftRole() === 'member' || (draftRole() === 'auditor' && team()?.organization_root === false))) {
                        <fieldset class="team-stamp-permissions" [disabled]="saving()">
                          <legend class="field-label">{{ stampAccessLabel() }}</legend>
                          <div>
                            @if (draftRole() === 'member') {
                              <label class="team-seat-option">
                                <input class="team-checkbox" type="checkbox" [checked]="draftStampAccess() !== 'default'"
                                  (change)="toggleStampPermission('placement', $event)" />
                                {{ stampPermissionLabel('placement') }}
                              </label>
                              <div>
                                <label class="team-seat-option">
                                  <input class="team-checkbox" type="checkbox" [checked]="draftStampAccess() === 'configure'"
                                    aria-describedby="team-stamp-format-help" (change)="toggleStampPermission('configure', $event)" />
                                  {{ stampPermissionLabel('configure') }}
                                </label>
                                <p id="team-stamp-format-help" class="muted team-stamp-permission-help">
                                  {{ stampFormatPermissionHelp() }}
                                </p>
                              </div>
                              <label class="team-seat-option">
                                <input class="team-checkbox" type="checkbox" [checked]="draftRequestLogo()"
                                  [disabled]="saving()" (change)="setDraftRequestLogo($event)" />
                                {{ requestLogoPermissionLabel() }}
                              </label>
                            }
                            @if (team()?.organization_root === false) {
                              <label class="team-seat-option">
                                <input class="team-checkbox" type="checkbox" [checked]="draftBranchLogo()" [disabled]="saving()"
                                  (change)="setDraftBranchLogo($event)" />
                                {{ branchLogoPermissionLabel() }}
                              </label>
                            }
                          </div>
                        </fieldset>
                      }
                      @if (member.role !== 'admin') {
                        <div class="team-member-actions">
                          @if (member.status === 'offboarded') {
                            <div><button type="button" class="button secondary" [disabled]="saving()" (click)="changeMemberAccess(member, 'restore')">{{ accessActionText('restore') }}</button><p class="muted">{{ permissionHelp('restore') }}</p></div>
                            <div><button type="button" class="button secondary" [disabled]="saving()" (click)="changeMemberAccess(member, 'fresh')">{{ accessActionText('fresh') }}</button><p class="muted">{{ permissionHelp('fresh') }}</p></div>
                          } @else {
                            <div><button type="button" class="button secondary team-destructive" [disabled]="saving()" (click)="changeMemberAccess(member, 'offboard')">{{ accessActionText('offboard') }}</button><p class="muted">{{ permissionHelp('offboard') }}</p></div>
                          }
                        </div>
                      }
                    </div>
        @if (permissionError()) { <p class="notice warning permission-feedback" role="alert">{{ permissionError() }}</p> }
        @if (permissionsSaved()) { <p class="notice permission-feedback" role="status">{{ roleUpdatedLabel() }}</p> }
        <footer class="modal-footer">
          <button type="button" class="button secondary" [disabled]="saving()" (click)="permissionsDialog.close()">{{ i18n.text('close') }}</button>
          <button type="button" class="button" [disabled]="saving() || !quotaValid() || !permissionsDirty(member)" (click)="savePermissions(member)">{{ savePermissionsLabel() }}</button>
        </footer>
      }
    </dialog>
    @if (inviteOpen()) {
      <div class="modal-backdrop" (click)="closeInvite($event)"><section class="app-modal" role="dialog" aria-modal="true" [attr.aria-label]="inviteLabel()" (click)="$event.stopPropagation()">
        <header class="modal-header"><div><p class="eyebrow">{{ inviteBranch()?.legal_name ?? tenant()?.name }}</p><h2>{{ inviteLabel() }}</h2></div><button type="button" class="icon-button" [attr.aria-label]="i18n.text('close')" (click)="inviteOpen.set(false)">×</button></header>
        <form class="modal-body form" (ngSubmit)="invite()">
          <label>{{ i18n.text('name') }}<input name="memberName" [(ngModel)]="memberName" required autocomplete="name" /></label>
          <div class="form-field">
            <span class="field-label">{{ i18n.text('documentCountry') }}</span>
            <app-rubrica-select [value]="memberDocumentCountry" [options]="invitationCountries()" [fitViewport]="true"
              menuGroup="member-invite" [ariaLabel]="i18n.text('documentCountry')" (valueChange)="setMemberDocumentCountry($event)" />
          </div>
          <div class="form-field">
            <span class="field-label">{{ i18n.text('documentType') }}</span>
            <app-rubrica-select [value]="memberDocumentType" [options]="invitationDocuments()" [fitViewport]="true"
              menuGroup="member-invite" [ariaLabel]="i18n.text('documentType')" (valueChange)="memberDocumentType = $event; memberDocument = ''" />
          </div>
          <label>{{ i18n.text('documentNumber') }}<input name="memberDocument" [ngModel]="memberDocument" (ngModelChange)="setMemberDocument($event)"
            required [maxlength]="invitationDocumentRule().maxLength" [placeholder]="invitationDocumentRule().placeholder"
            [attr.inputmode]="invitationDocumentRule().inputMode" autocomplete="off" /></label>
          <label>{{ i18n.text('email') }}<input name="memberEmail" type="email" [(ngModel)]="memberEmail" required autocomplete="email" /></label>
          <div class="form-field"><span class="field-label">{{ i18n.text('profile') }}</span><app-rubrica-select [ariaLabel]="i18n.text('profile')" [value]="memberRole" [options]="roleOptions()" (valueChange)="selectMemberRole($event)" /></div>
          <p class="muted">{{ inviteHelp() }}</p>
          <footer class="modal-footer"><button type="button" class="button secondary" (click)="inviteOpen.set(false)">{{ i18n.text('cancel') }}</button><button class="button" [disabled]="saving() || !memberName.trim() || !memberDocument.trim() || !memberEmail.trim()">{{ saving() ? i18n.text('loading') : sendInviteLabel() }}</button></footer>
        </form>
      </section></div>
    }
  </main>`,
})
export class TeamPageComponent implements OnInit {
  readonly auth = inject(AuthService);
  readonly i18n = inject(I18nService);
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly feedback = inject(FeedbackService);
  readonly expandedMember = signal<string | null>(null);
  readonly permissionsDialogRef = viewChild<ElementRef<HTMLDialogElement>>('permissionsDialog');
  readonly permissionMember = computed(() => this.team()?.members.find(member => member.id === this.expandedMember()));
  readonly draftRole = signal<TenantMember['role']>('member');
  readonly draftScope = signal<DocumentScope | 'legacy'>('own');
  readonly draftCompanyOnly = signal(true);
  readonly draftDocumentLimit = signal<number | null>(null);
  readonly draftShowWorkspaceQuota = signal(false);
  readonly draftStampAccess = signal<StampAccess>('placement');
  readonly draftRequestLogo = signal(false);
  readonly draftBranchLogo = signal(false);
  readonly permissionsSaved = signal(false);
  readonly permissionError = signal('');
  openPermissions(memberId: string): void {
    const member = this.team()?.members.find(item => item.id === memberId);
    if (!member) return;
    this.draftRole.set(member.role);
    this.draftScope.set(member.document_scope ?? 'own');
    this.draftCompanyOnly.set(member.sign_company_only ?? true);
    this.draftDocumentLimit.set(member.document_limit ?? null);
    this.draftShowWorkspaceQuota.set(member.show_workspace_quota ?? false);
    this.draftStampAccess.set(member.stamp_access ?? 'placement');
    this.draftRequestLogo.set(member.edit_request_logo ?? false);
    this.draftBranchLogo.set(member.edit_branch_logo ?? false);
    this.permissionsSaved.set(false);
    this.permissionError.set('');
    this.expandedMember.set(memberId);
    this.permissionsDialogRef()?.nativeElement.showModal();
  }
  readonly tenant = signal<TenantItem | undefined>(undefined);
  readonly team = signal<TenantTeam | null>(null);
  readonly selected = signal(new Set<string>());
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly saved = signal(false);
  readonly inviteOpen = signal(false);
  readonly branches = signal<BranchReview[]>([]);
  readonly branchSearch = signal('');
  readonly branchPage = signal(0);
  private readonly branchesPerPage = 10;
  readonly filteredBranches = computed(() => {
    const query = this.branchSearch().trim().toLocaleLowerCase(this.i18n.locale());
    const workspace = this.tenant();
    const team = this.team();
    const branches = [...this.branches()];
    if (workspace && team?.can_request_branch) {
      branches.unshift({
        id: workspace.id,
        legal_name: workspace.legal_name || workspace.name,
        cnpj_masked: workspace.registration_masked ?? '',
        registration_type: workspace.registration_type,
        registration_country: workspace.registration_country,
        status: 'approved',
        workspace_active: true,
        current_workspace: true,
        member_count: team.members.filter(member => member.status !== 'offboarded' && member.status !== 'pending').length,
      });
    }
    return branches.filter(branch => branch.legal_name.toLocaleLowerCase(this.i18n.locale()).includes(query)
      || branch.cnpj_masked.includes(query));
  });
  readonly branchPageCount = computed(() => Math.ceil(this.filteredBranches().length / this.branchesPerPage));
  readonly visibleBranches = computed(() => {
    const start = this.branchPage() * this.branchesPerPage;
    return this.filteredBranches().slice(start, start + this.branchesPerPage);
  });
  readonly expandedBranch = signal<string | null>(null);
  readonly branchLoading = signal<string | null>(null);
  readonly branchMembers = signal<Record<string, TenantMember[]>>({});
  readonly inviteBranch = signal<BranchReview | null>(null);
  memberName = '';
  memberDocument = '';
  memberDocumentCountry = 'BR';
  memberDocumentType = 'BR_CPF';
  memberEmail = '';
  memberRole: 'member' | 'auditor' = 'member';
  copy() { return teamCopy[this.i18n.locale()]; }
  permissionHelp(action: 'seat' | 'role' | 'files' | 'sign' | 'offboard' | 'restore' | 'fresh'): string {
    const copy = {
      seat: {
        'pt-BR': 'Desmarque e salve para retirar o acesso na virada do ciclo. A pessoa continua no time e pode receber um assento em outro ciclo.',
        en: 'Uncheck and save to remove access at the next cycle. The person stays on the team and can receive a seat in a later cycle.',
        es: 'Desmarca y guarda para retirar el acceso en el próximo ciclo. La persona sigue en el equipo y puede recibir un asiento más adelante.',
        'ja-JP': 'チェックを外して保存すると、次のサイクルでアクセスが停止します。メンバー登録は残り、後のサイクルで再割り当てできます。',
      },
      role: {
        'pt-BR': 'Define o que a pessoa pode fazer no workspace, como administrar o time ou atuar como auditora.',
        en: 'Controls what the person can do in this workspace, such as managing the team or auditing.',
        es: 'Define lo que la persona puede hacer en el espacio, como administrar el equipo o auditar.',
        'ja-JP': 'チームの管理や監査など、ワークスペースでできる操作を設定します。',
      },
      files: {
        'pt-BR': 'Escolha se a pessoa vê os próprios arquivos, os adicionados desde a entrada no time ou todos os arquivos.',
        en: 'Choose whether they see their own files, files added since they joined, or all files.',
        es: 'Elige si puede ver sus archivos, los que se añadieron desde su incorporación o todos los archivos.',
        'ja-JP': '本人のファイル、参加後に追加されたファイル、またはすべてのファイルから選びます。',
      },
      sign: {
        'pt-BR': 'Ao marcar, a pessoa só pode assinar como representante da empresa neste workspace.',
        en: 'When checked, the person can only sign as a company representative in this workspace.',
        es: 'Al marcarlo, la persona solo puede firmar como representante de la empresa en este espacio.',
        'ja-JP': '有効にすると、このワークスペースでは会社の代表者としてのみ署名できます。',
      },
      offboard: {
        'pt-BR': 'Encerra o vínculo e corta o acesso agora, inclusive por links antigos. Os documentos ficam com a empresa.',
        en: 'Ends the membership and revokes access now, including old links. Documents stay with the company.',
        es: 'Termina el vínculo y revoca el acceso de inmediato, incluidos los enlaces anteriores. Los documentos quedan en la empresa.',
        'ja-JP': 'メンバー資格を解除し、古いリンクを含むアクセスを即時停止します。文書は会社に残ります。',
      },
      restore: {
        'pt-BR': 'Recupera a data de entrada e as permissões anteriores. O acesso depende de haver assento disponível.',
        en: 'Restores the original join date and permissions. Access depends on an available seat.',
        es: 'Recupera la fecha de incorporación y los permisos anteriores. El acceso depende de que haya un asiento disponible.',
        'ja-JP': '以前の参加日と権限を復元します。アクセスには空きシートが必要です。',
      },
      fresh: {
        'pt-BR': 'Cria uma nova entrada no time. A pessoa começa com acesso apenas aos próprios arquivos novos quando houver assento.',
        en: 'Starts a new membership. With a seat, the person starts with access to their own new files only.',
        es: 'Inicia un vínculo nuevo. Con un asiento, la persona empieza con acceso solo a sus propios archivos nuevos.',
        'ja-JP': '新規メンバーとして登録します。空きシートがあれば、本人の新しいファイルにのみアクセスできます。',
      },
    };
    return this.local(copy[action]);
  }
  roleLabel(member: TenantMember): string {
    return member.role === 'admin' ? this.copy().admin : member.role === 'auditor' ? this.copy().auditor : this.copy().member;
  }
  manageLabel(): string {
    return this.local({ 'pt-BR': 'Permissões', en: 'Permissions', es: 'Permisos', 'ja-JP': '権限' });
  }
  seatLabel(): string {
    return this.local({ 'pt-BR': 'Assento', en: 'Seat', es: 'Asiento', 'ja-JP': 'シート' });
  }
  roleOptions(): RubricaSelectOption[] { return [{ value: 'member', label: this.copy().member }, { value: 'auditor', label: this.copy().auditor }]; }
  workspaceRoleOptions(member: TenantMember): RubricaSelectOption[] {
    const roles = this.roleOptions();
    if (this.tenant()?.kind === 'business' && (member.status === 'active' || member.role === 'admin')) {
      roles.push({ value: 'admin', label: this.copy().admin });
    }
    return roles;
  }
  selectMemberRole(value: string): void { this.memberRole = value as 'member' | 'auditor'; }
  async ngOnInit() {
    try {
      const context = await this.auth.restore();
      if (!context) { await this.router.navigateByUrl('/login'); return; }
      if (context.mfa_setup_required) { await this.router.navigateByUrl('/security'); return; }
      const tenants = await firstValueFrom(this.api.get<TenantItem[]>('/tenants'));
      const slug = this.route.snapshot.paramMap.get('tenantSlug');
      const accountSlug = this.route.snapshot.paramMap.get('accountSlug');
      const tenant = accountSlug === context.account_public_slug
        ? tenants.find(t => slug ? t.slug === slug : t.kind === 'personal') : tenants[0];
      if (!tenant) return;
      if (tenant.role !== 'admin') {
        await this.router.navigateByUrl(tenantDashboardUrl(tenant, context.account_public_slug), { replaceUrl: true });
        return;
      }
      const canonical = tenantDashboardUrl(tenant, context.account_public_slug).replace(/dashboard$/, 'team');
      if (this.router.url.split('?')[0] !== canonical) { await this.router.navigateByUrl(canonical, { replaceUrl: true }); return; }
      this.tenant.set(tenant);
      const team = await firstValueFrom(this.api.get<TenantTeam>(`/tenants/${tenant.id}/team`));
      if (!team.export_until && shouldLeaveTeamPage(team)) {
        await this.router.navigateByUrl(tenantDashboardUrl(tenant, context.account_public_slug), { replaceUrl: true });
        return;
      }
      this.setTeam(team);
      if (team.can_request_branch) {
        this.showCurrentWorkspace();
        await this.loadBranches(tenant.id);
      }
    } catch (error) { await this.feedback.error(error); }
    finally { this.loading.set(false); }
  }
  exportNotice(deadline: string): string {
    const date = new Intl.DateTimeFormat(this.i18n.locale(), { dateStyle: 'long', timeStyle: 'short' }).format(new Date(deadline));
    return this.local({
      'pt-BR': `Workspace encerrado. Baixe os PDFs pelo painel até ${date}.`,
      en: `Workspace closed. Download PDFs from the dashboard before ${date}.`,
      es: `Espacio cerrado. Descarga los PDF desde el panel antes del ${date}.`,
      'ja-JP': `ワークスペースは閉鎖されました。${date}までにダッシュボードからPDFをダウンロードしてください。`,
    });
  }
  createBranchLabel(): string {
    return this.local({ 'pt-BR': 'Solicitar nova filial', en: 'Request a new branch', es: 'Solicitar una sucursal', 'ja-JP': '支店を申請する' });
  }
  branchMemberCount(count: number): string {
    return new Intl.NumberFormat(this.i18n.locale()).format(count) + ' ' + (count === 1
      ? this.local({ 'pt-BR': 'membro', en: 'member', es: 'miembro', 'ja-JP': '人' })
      : this.local({ 'pt-BR': 'membros', en: 'members', es: 'miembros', 'ja-JP': '人' }));
  }
  activeMemberCount(count: number): string {
    const value = new Intl.NumberFormat(this.i18n.locale()).format(count);
    return this.local({
      'pt-BR': `${value} ${count === 1 ? 'ativo' : 'ativos'}`,
      en: `${value} active`,
      es: `${value} ${count === 1 ? 'activo' : 'activos'}`,
      'ja-JP': `有効 ${value} 人`,
    });
  }
  emptyBranchLabel(): string {
    return this.local({ 'pt-BR': 'Esta filial ainda não tem membros.', en: 'This branch has no members yet.', es: 'Esta sucursal aún no tiene miembros.', 'ja-JP': 'この支店にはまだメンバーがいません。' });
  }
  async toggleBranch(branch: BranchReview): Promise<void> {
    if (this.expandedBranch() === branch.id) { this.expandedBranch.set(null); return; }
    this.expandedBranch.set(branch.id);
    if (branch.current_workspace || !branch.workspace_active) return;
    try { await this.loadBranchMembers(branch); }
    catch (error) { await this.feedback.error(error); }
  }
  private async loadBranchMembers(branch: BranchReview): Promise<void> {
    if (!branch.business_tenant_id) return;
    this.branchLoading.set(branch.id);
    try {
      const members = await firstValueFrom(this.api.get<TenantMember[]>(`/tenants/${branch.business_tenant_id}/members`));
      this.branchMembers.update(current => ({ ...current, [branch.id]: members }));
    } finally {
      if (this.branchLoading() === branch.id) this.branchLoading.set(null);
    }
  }
  openInvite(branch: BranchReview | null = null): void {
    this.memberName = '';
    this.setMemberDocumentCountry(branch?.registration_country || this.tenant()?.registration_country || this.tenant()?.country_code || 'BR');
    this.memberEmail = '';
    this.memberRole = 'member';
    this.inviteBranch.set(branch);
    this.inviteOpen.set(true);
  }
  branchLabel(): string {
    return this.local({ 'pt-BR': 'Filiais', en: 'Branches', es: 'Sucursales', 'ja-JP': '支店' });
  }
  branchCheckoutLabel(): string {
    return this.local({ 'pt-BR': 'Continuar para pagamento', en: 'Continue to payment', es: 'Continuar al pago', 'ja-JP': '支払いに進む' });
  }
  setBranchSearch(event: Event): void {
    this.branchSearch.set((event.target as HTMLInputElement).value);
    this.branchPage.set(0);
    this.showCurrentWorkspace();
  }
  moveBranchPage(direction: number): void {
    this.branchPage.update(page => Math.max(0, Math.min(page + direction, this.branchPageCount() - 1)));
    this.showCurrentWorkspace();
  }
  private showCurrentWorkspace(): void {
    this.expandedBranch.set(this.visibleBranches().find(branch => branch.current_workspace)?.id ?? null);
  }
  branchCopy(key: 'search' | 'noResults' | 'previous' | 'next'): string {
    return this.local({
      search: { 'pt-BR': 'Buscar filial', en: 'Find a branch', es: 'Buscar sucursal', 'ja-JP': '支店を検索' },
      noResults: { 'pt-BR': 'Nenhuma filial encontrada.', en: 'No branches found.', es: 'No se encontraron sucursales.', 'ja-JP': '支店が見つかりません。' },
      previous: { 'pt-BR': 'Anterior', en: 'Previous', es: 'Anterior', 'ja-JP': '前へ' },
      next: { 'pt-BR': 'Próxima', en: 'Next', es: 'Siguiente', 'ja-JP': '次へ' },
    }[key]);
  }
  branchStatus(branch: BranchReview): string {
    if (branch.workspace_closed) {
      return this.local({ 'pt-BR': 'Encerrada', en: 'Closed', es: 'Cerrada', 'ja-JP': '閉鎖済み' });
    }
    return {
      pending: this.local({ 'pt-BR': 'Aguardando análise do registro', en: 'Registration review pending', es: 'Registro pendiente de revisión', 'ja-JP': '登録番号の審査待ち' }),
      approved: this.local({ 'pt-BR': 'Aguardando pagamento', en: 'Awaiting payment', es: 'Pendiente de pago', 'ja-JP': '支払い待ち' }),
      rejected: this.local({ 'pt-BR': 'Registro não aprovado', en: 'Registration not approved', es: 'Registro no aprobado', 'ja-JP': '登録番号未承認' }),
    }[branch.status];
  }
  branchDetail(branch: BranchReview): string {
    if (branch.workspace_closed) return this.branchStatus(branch);
    return {
      pending: this.local({
        'pt-BR': 'A solicitação foi recebida. Após a análise manual do registro, o pagamento será liberado. A filial fica disponível para convidar membros após a confirmação do pagamento.',
        en: 'Request received. Payment becomes available after manual registration review. You can invite members once payment is confirmed.',
        es: 'Solicitud recibida. El pago se habilita tras la revisión manual del registro. Podrás invitar miembros cuando se confirme el pago.',
        'ja-JP': '申請を受け付けました。登録番号の審査後に支払いが可能です。支払い確認後にメンバーを招待できます。',
      }),
      approved: this.local({ 'pt-BR': 'Registro aprovado. Conclua o pagamento para ativar a filial.', en: 'Registration approved. Complete payment to activate the branch.', es: 'Registro aprobado. Completa el pago para activar la sucursal.', 'ja-JP': '登録番号が承認されました。支払いを完了して支店を有効にしてください。' }),
      rejected: this.local({ 'pt-BR': 'Confira os dados e envie uma nova solicitação em Plano e cobrança.', en: 'Check the details and resubmit in Plan and billing.', es: 'Revisa los datos y vuelve a enviar la solicitud en Plan y facturación.', 'ja-JP': '情報を確認し、プランとお支払いから再申請してください。' }),
    }[branch.status];
  }
  private async loadBranches(tenantId: string): Promise<void> {
    this.branches.set(await firstValueFrom(this.api.get<BranchReview[]>(`/tenants/${tenantId}/branches`)));
  }
  private setTeam(team: TenantTeam) {
    this.team.set(team);
    this.selected.set(new Set(team.next_cycle_member_ids?.length ? team.next_cycle_member_ids : team.current_seat_member_ids));
  }
  exceedsMemberLimit(team: TenantTeam): boolean { return team.member_limit !== null && this.selected().size > team.member_limit; }
  memberLimitLabel(team: TenantTeam): string | number { return team.member_limit ?? this.i18n.text('unlimited'); }
  disabled(member: TenantMember): boolean {
    if (member.status === 'offboarded') return true;
    const team = this.team();
    return !team?.can_manage || this.saving() || member.id === team.current_member_id
      || (team.member_limit !== null && !this.selected().has(member.id) && this.selected().size >= team.member_limit);
  }
  toggle(id: string) {
    const selected = new Set(this.selected());
    if (selected.has(id)) selected.delete(id); else selected.add(id);
    this.selected.set(selected); this.saved.set(false);
  }
  dirty(): boolean {
    const expected = new Set(this.team()?.next_cycle_member_ids ?? []);
    return expected.size !== this.selected().size || [...this.selected()].some(id => !expected.has(id));
  }
  async save() {
    this.saving.set(true);
    try {
      this.setTeam(await firstValueFrom(this.api.put<TenantTeam>(`/tenants/${this.tenant()!.id}/team/next-cycle`, { member_ids: [...this.selected()] })));
      this.saved.set(true);
    } catch (error) { await this.feedback.error(error); }
    finally { this.saving.set(false); }
  }
  async invite() {
    const branch = this.inviteBranch();
    const tenant = this.tenant();
    const destination = branch ? branch.business_tenant_id : tenant?.id;
    if (!tenant || !destination || this.saving()) return;
    this.saving.set(true);
    try {
      await firstValueFrom(this.api.post(`/tenants/${destination}/member-invitations`, { name: this.memberName.trim(), document: this.memberDocument.trim(), document_country: this.memberDocumentCountry, document_type: this.memberDocumentType, email: this.memberEmail.trim().toLowerCase(), role: this.memberRole }));
      this.inviteOpen.set(false);
      if (branch) await Promise.all([this.loadBranchMembers(branch), this.loadBranches(tenant.id)]);
      else this.setTeam(await firstValueFrom(this.api.get<TenantTeam>(`/tenants/${tenant.id}/team`)));
      this.memberName = ''; this.memberDocument = ''; this.memberEmail = ''; this.memberRole = 'member';
      await this.feedback.success(this.inviteSentLabel());
    } catch (error) { await this.feedback.error(error); }
    finally { this.saving.set(false); }
  }
  accessActionLabel() {
    return this.local({ 'pt-BR': 'Vínculo', en: 'Membership', es: 'Vínculo', 'ja-JP': '所属' });
  }
  offboardedLabel() {
    return this.local({ 'pt-BR': 'Desligado', en: 'Offboarded', es: 'Desvinculado', 'ja-JP': '所属解除済み' });
  }
  accessActionText(action: 'offboard' | 'restore' | 'fresh') {
    return {
      offboard: this.local({ 'pt-BR': 'Desligar membro', en: 'Offboard member', es: 'Desvincular miembro', 'ja-JP': 'メンバーの所属を解除' }),
      restore: this.local({ 'pt-BR': 'Restaurar vínculo anterior', en: 'Restore previous membership', es: 'Restaurar vínculo anterior', 'ja-JP': '以前の所属を復元' }),
      fresh: this.local({ 'pt-BR': 'Readmitir sem histórico', en: 'Readmit without history', es: 'Readmitir sin historial', 'ja-JP': '履歴なしで再登録' }),
    }[action];
  }
  async changeMemberAccess(member: TenantMember, action: 'offboard' | 'restore' | 'fresh') {
    const tenant = this.tenant();
    if (!tenant || this.saving()) return;
    if (!window.confirm(`${this.accessActionText(action)} — ${member.auth_user_id}?\n\n${this.permissionHelp(action)}`)) return;
    this.saving.set(true);
    try {
      this.setTeam(await firstValueFrom(this.api.patch<TenantTeam>(
        `/tenants/${tenant.id}/team/${member.id}/access`, { action },
      )));
    } catch (error) { this.permissionsDialogRef()?.nativeElement.close();
      await this.feedback.error(error); }
    finally { this.saving.set(false); }
  }
  companyOnlyLabel() {
    return this.local({ 'pt-BR': 'Assina só em nome da empresa', en: 'Sign only for the company', es: 'Firma solo en nombre de la empresa', 'ja-JP': '会社名義でのみ署名' });
  }
  documentScopeLabel() {
    return this.local({ 'pt-BR': 'Acesso aos arquivos', en: 'File access', es: 'Acceso a archivos', 'ja-JP': 'ファイルアクセス' });
  }
  documentScopeText(scope: DocumentScope | 'legacy'): string {
    return {
      all: this.local({ 'pt-BR': 'Todos os arquivos', en: 'All files', es: 'Todos los archivos', 'ja-JP': 'すべてのファイル' }),
      own: this.local({ 'pt-BR': 'Somente próprios', en: 'Own files only', es: 'Solo archivos propios', 'ja-JP': '自分のファイルのみ' }),
      since_joined: this.local({ 'pt-BR': 'Desde a entrada', en: 'Since joining', es: 'Desde su incorporación', 'ja-JP': '参加日以降' }),
      legacy: this.local({ 'pt-BR': 'Acesso anterior', en: 'Previous access', es: 'Acceso anterior', 'ja-JP': '従来のアクセス' }),
    }[scope];
  }
  documentScopeOptions(member: TenantMember): RubricaSelectOption[] {
    const scopes: (DocumentScope | 'legacy')[] = ['own', 'all', 'since_joined'];
    if (member.document_scope === 'legacy') scopes.unshift('legacy');
    return scopes.map(value => ({ value, label: this.documentScopeText(value) }));
  }
  setDraftRole(value: string): void {
    if (value === 'admin' || value === 'member' || value === 'auditor') this.draftRole.set(value);
    this.permissionsSaved.set(false);
  }
  setDraftScope(value: string): void {
    if (value === 'own' || value === 'all' || value === 'since_joined' || value === 'legacy') this.draftScope.set(value);
    this.permissionsSaved.set(false);
  }
  setDraftCompanyOnly(event: Event): void {
    this.draftCompanyOnly.set(!(event.target as HTMLInputElement).checked);
    this.permissionsSaved.set(false);
  }
  setDraftShowWorkspaceQuota(event: Event): void {
    this.draftShowWorkspaceQuota.set((event.target as HTMLInputElement).checked);
    this.permissionsSaved.set(false);
  }
  memberQuotaCopy() {
    return {
      'pt-BR': { personal: 'Permitir assinatura em nome próprio', personalHelp: 'A pessoa precisa ter um workspace pessoal ativo.', limit: 'Limite de documentos por ciclo', limitHelp: 'Deixe em branco para usar a franquia compartilhada. Zero bloqueia novos envios.', visible: 'Mostrar franquia total do workspace' },
      en: { personal: 'Allow personal signatures', personalHelp: 'The person needs an active personal workspace.', limit: 'Document limit per cycle', limitHelp: 'Leave blank to use the shared allowance. Zero blocks new uploads.', visible: 'Show the total workspace allowance' },
      es: { personal: 'Permitir firma en nombre propio', personalHelp: 'La persona necesita un espacio personal activo.', limit: 'Límite de documentos por ciclo', limitHelp: 'Deja el campo vacío para usar la cuota compartida. Cero bloquea nuevas cargas.', visible: 'Mostrar la cuota total del espacio' },
      'ja-JP': { personal: '個人としての署名を許可', personalHelp: '有効な個人ワークスペースが必要です。', limit: '周期ごとの書類上限', limitHelp: '空欄は共有枠を使用します。0にすると新規アップロードを停止します。', visible: 'ワークスペース全体の利用枠を表示' },
    }[this.i18n.locale()];
  }
  quotaValid(): boolean {
    const limit = this.draftDocumentLimit();
    return limit === null || (Number.isInteger(limit) && limit >= 0 && limit <= 1000000);
  }
  stampAccessLabel(): string {
    return this.local({ 'pt-BR': 'Carimbo da assinatura', en: 'Signature stamp', es: 'Sello de firma', 'ja-JP': '署名印影' });
  }
  requestLogoPermissionLabel(): string {
    return this.local({ 'pt-BR': 'Personalizar logo por solicitação', en: 'Customize logo per request', es: 'Personalizar el logo por solicitud', 'ja-JP': '依頼ごとにロゴをカスタマイズ' });
  }
  setDraftRequestLogo(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    if (checked) this.draftStampAccess.set('configure');
    this.draftRequestLogo.set(checked);
    this.permissionsSaved.set(false);
  }
  branchLogoPermissionLabel(): string {
    return this.local({ 'pt-BR': 'Pode editar a logo desta filial', en: 'Can edit this branch logo', es: 'Puede editar el logo de esta sucursal', 'ja-JP': 'この支店のロゴを編集できる' });
  }
  stampPermissionLabel(permission: 'placement' | 'configure'): string {
    return permission === 'placement'
      ? this.local({ 'pt-BR': 'Posicionar carimbos no PDF', en: 'Position stamps on the PDF', es: 'Colocar sellos en el PDF', 'ja-JP': 'PDFに印影を配置' })
      : this.local({ 'pt-BR': 'Escolher o formato do carimbo', en: 'Choose the stamp format', es: 'Elegir el formato del sello', 'ja-JP': '印影の形式を選ぶ' });
  }
  stampFormatPermissionHelp(): string {
    return this.local({
      'pt-BR': 'Permite escolher carimbo completo, mínimo ou desenhado e exigir assinatura à mão. Ativa o posicionamento no PDF porque o formato é aplicado ao carimbo colocado na página.',
      en: 'Choose a full, minimal or drawn stamp and require a handwritten signature. This also enables PDF placement, because the format applies to the stamp placed on the page.',
      es: 'Permite elegir un sello completo, mínimo o dibujado y exigir una firma manuscrita. También activa la colocación en el PDF porque el formato se aplica al sello colocado en la página.',
      'ja-JP': '詳細・簡易・手書きの印影を選び、手書き署名を必須にできます。形式はページに配置する印影に適用されるため、PDF上への配置も有効になります。',
    });
  }
  toggleStampPermission(permission: 'placement' | 'configure', event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    if (permission === 'placement') {
      if (!checked) this.draftStampAccess.set('default');
      else if (this.draftStampAccess() === 'default') this.draftStampAccess.set('placement');
    } else {
      this.draftStampAccess.set(checked ? 'configure' : 'placement');
    }
    if (this.draftStampAccess() !== 'configure') this.draftRequestLogo.set(false);
    this.permissionsSaved.set(false);
  }
  setDraftBranchLogo(event: Event): void {
    this.draftBranchLogo.set((event.target as HTMLInputElement).checked);
    this.permissionsSaved.set(false);
  }
  permissionsDirty(member: TenantMember): boolean {
    return this.draftRole() !== member.role ||
      (this.tenant()?.kind === 'business' && (
        this.draftCompanyOnly() !== (member.sign_company_only ?? true) ||
        this.draftDocumentLimit() !== (member.document_limit ?? null) ||
        this.draftShowWorkspaceQuota() !== (member.show_workspace_quota ?? false)
      )) || (this.draftRole() !== 'admin' && (
      this.draftScope() !== (member.document_scope ?? 'own') ||
      this.draftStampAccess() !== (member.stamp_access ?? 'placement') || this.draftBranchLogo() !== (member.edit_branch_logo ?? false) ||
      this.draftRequestLogo() !== (member.edit_request_logo ?? false)
    ));
  }
  savePermissionsLabel(): string {
    return this.local({ 'pt-BR': 'Salvar permissões', en: 'Save permissions', es: 'Guardar permisos', 'ja-JP': '権限を保存' });
  }
  administratorAccessNotice(): string {
    return this.team()?.organization_root ? this.local({
      'pt-BR': 'Ao salvar, este membro poderá administrar a sede e todas as filiais e acessar seus documentos.',
      en: 'Saving gives this member administrative and document access to every workspace in the organization.',
      es: 'Al guardar, este miembro podrá administrar la sede y todas las sucursales y acceder a sus documentos.',
      'ja-JP': '保存すると、組織内のすべての拠点を管理し、文書にアクセスできるようになります。',
    }) : this.local({
      'pt-BR': 'Ao salvar, este membro poderá administrar o workspace e acessar todos os documentos.',
      en: 'Saving gives this member administrative access and access to every document in this workspace.',
      es: 'Al guardar, este miembro podrá administrar el espacio y acceder a todos sus documentos.',
      'ja-JP': '保存すると、このワークスペースを管理し、すべての文書にアクセスできるようになります。',
    });
  }
  async savePermissions(member: TenantMember): Promise<void> {
    const tenant = this.tenant();
    if (!tenant || this.saving() || !this.quotaValid() || !this.permissionsDirty(member)) return;
    const role = this.draftRole();
    const scope = this.draftScope();
    const companyOnly = this.draftCompanyOnly();
    this.saving.set(true);
    this.permissionError.set('');
    this.permissionsSaved.set(false);
    try {
      const result = await firstValueFrom(this.api.patch<TenantTeam>(`/tenants/${tenant.id}/team/${member.id}/role`, {
        role,
        document_scope: role !== 'admin' && scope !== 'legacy' && scope !== (member.document_scope ?? 'own') ? scope : undefined,
        stamp_access: role === 'member' && tenant.kind === 'business' && this.draftStampAccess() !== (member.stamp_access ?? 'placement') ? this.draftStampAccess() : undefined,
        edit_request_logo: role === 'member' && tenant.kind === 'business' && this.draftRequestLogo() !== (member.edit_request_logo ?? false) ? this.draftRequestLogo() : undefined,
        edit_branch_logo: role !== 'admin' && tenant.kind === 'business' && this.team()?.organization_root === false && this.draftBranchLogo() !== (member.edit_branch_logo ?? false) ? this.draftBranchLogo() : undefined,
        sign_company_only: tenant.kind === 'business' && companyOnly !== (member.sign_company_only ?? true) ? companyOnly : undefined,
        document_quota: tenant.kind === 'business' && (
          this.draftDocumentLimit() !== (member.document_limit ?? null) ||
          this.draftShowWorkspaceQuota() !== (member.show_workspace_quota ?? false)
        ) ? { limit: this.draftDocumentLimit(), show_workspace_quota: this.draftShowWorkspaceQuota() } : undefined,
      }));
      this.team.set(result);
      this.permissionsSaved.set(true);
    } catch (error) { this.permissionError.set(this.feedback.message(error)); }
    finally { this.saving.set(false); }
  }
  closeInvite(event: MouseEvent) { if (event.target === event.currentTarget) this.inviteOpen.set(false); }
  inviteLabel() { return this.local({ 'pt-BR':'Adicionar membro', en:'Add member', es:'Agregar miembro', 'ja-JP':'メンバーを追加' }); }
  companyRegistrationLabel(type: string | null | undefined) { return companyDocumentLabel(type, this.i18n.locale()); }
  invitationCountries() { return countryOptions(this.i18n); }
  invitationDocuments() { return personalDocumentOptions(this.memberDocumentCountry, this.i18n); }
  invitationDocumentRule() { return documentInput(this.memberDocumentType); }
  setMemberDocument(value: string) { this.memberDocument = formatDocument(this.memberDocumentType, value); }
  setMemberDocumentCountry(country: string) {
    this.memberDocumentCountry = country;
    this.memberDocumentType = this.invitationDocuments()[0]?.value ?? 'PASSPORT';
    this.memberDocument = '';
  }
  inviteHelp() { return this.local({ 'pt-BR':'A pessoa receberá um e-mail para confirmar a conta e criar a própria senha.', en:'The person will receive an email to confirm the account and create their password.', es:'La persona recibirá un correo para confirmar la cuenta y crear su contraseña.', 'ja-JP':'アカウントを確認し、パスワードを作成するためのメールが送信されます。' }); }
  sendInviteLabel() { return this.local({ 'pt-BR':'Enviar convite', en:'Send invitation', es:'Enviar invitación', 'ja-JP':'招待を送信' }); }
  inviteSentLabel() { return this.local({ 'pt-BR':'Convite enviado. O membro poderá criar a senha pelo e-mail.', en:'Invitation sent. The member can create a password from the email.', es:'Invitación enviada. El miembro podrá crear su contraseña desde el correo.', 'ja-JP':'招待を送信しました。メンバーはメールからパスワードを作成できます。' }); }
  roleUpdatedLabel() { return this.local({ 'pt-BR':'Perfil e acessos atualizados.', en:'Role and access updated.', es:'Perfil y accesos actualizados.', 'ja-JP':'役割とアクセス権を更新しました。' }); }
  withoutSeatLabel() { return this.local({ 'pt-BR':'Sem cadeira', en:'No seat', es:'Sin asiento', 'ja-JP':'シートなし' }); }
  cycleHelp(team: TenantTeam) {
    if (!team.next_cycle_starts_at) return this.local({ 'pt-BR':'A composição atual permanece vigente.', en:'The current roster remains active.', es:'La composición actual sigue vigente.', 'ja-JP':'現在の構成が有効です。' });
    const showTime = typeof window !== 'undefined' && window.location.hostname === 'staging.rubricasignature.com';
    const options: Intl.DateTimeFormatOptions | undefined = showTime
      ? { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }
      : undefined;
    const date = new Intl.DateTimeFormat(this.i18n.locale(), options).format(new Date(team.next_cycle_starts_at));
    return this.local({ 'pt-BR':`Escolha os ocupantes do próximo ciclo, válido a partir de ${date}. A lista atual permanece travada até lá.`, en:`Choose next cycle's occupants, effective ${date}. The current roster stays locked until then.`, es:`Elige los ocupantes del próximo ciclo, vigente desde ${date}. La lista actual queda bloqueada hasta entonces.`, 'ja-JP':`${date}からの次回サイクル利用者を選択します。現在の一覧はそれまで固定されます。` });
  }
  private local(values: Record<'pt-BR' | 'en' | 'es' | 'ja-JP', string>) { return values[this.i18n.locale()]; }
  async logout() { await this.auth.logout(); await this.router.navigateByUrl('/login'); }
}

export function shouldLeaveTeamPage(team: TenantTeam): boolean {
  return team.member_limit !== null && team.member_limit <= 1 && !team.requires_selection;
}
