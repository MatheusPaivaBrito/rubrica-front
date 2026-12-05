import { signal } from '@angular/core';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { SignatureMode } from '../core/models';
import { DashboardPageComponent } from './dashboard-page.component';

const representative = { member_id: 'membership', tenant_id: 'company', email: 'member@example.test', name: 'Representante' };
const external = { name: 'Cliente de teste', email: 'client@example.test' };

function fixture() {
  const post = vi.fn(() => of({
    identity_account_status: 'active', identity_document_type: 'BR_CPF', identity_document_country: 'BR',
  }));
  const updateRequest = vi.fn();
  const component = Object.assign(Object.create(DashboardPageComponent.prototype), {
    signerRepresentatives: signal([representative]),
    signerContacts: signal([external]),
    stampCapabilities: signal<{ placement: boolean; branding: boolean; manage_branding?: boolean; edit_request_logo?: boolean; self_personal_signer?: boolean; signature_modes?: SignatureMode[] } | null>(null),
    signers: signal<{ email: string }[]>([]),
    submitting: signal(false),
    signerLocale: 'pt-BR',
    signerName: '',
    signerEmail: '',
    contactSearch: signal(''),
    representativeSearch: signal(''),
    contactMatches: signal(null),
    auth: { context: () => ({ subject: representative.email }) },
    i18n: { locale: () => 'pt-BR' },
    selectedRequest: () => ({ id: 'draft', signature_mode: 'evidence' }),
    api: { post, get: () => of({ id: 'draft' }) },
    run: async (work: () => Promise<void>) => work(),
    loadSigners: vi.fn().mockResolvedValue(undefined),
    loadSignerContacts: vi.fn().mockResolvedValue(undefined),
    updateRequest,
  }) as DashboardPageComponent;
  return { component, post, updateRequest };
}

describe('seleção de signatários no dashboard', () => {
  it('identifica o próprio membro, filtra por nome e e-mail e esconde quem já foi adicionado', () => {
    const { component } = fixture();
    expect(component.signerRepresentativeLabel(representative)).toBe('Eu mesmo');
    for (const query of ['eu mesmo', 'representante', 'MEMBER@']) {
      component.representativeSearch.set(query);
      expect(component.filteredRepresentatives()).toEqual([representative]);
    }
    component.signers.set([{ email: representative.email }] as ReturnType<typeof component.signers>);
    expect(component.filteredRepresentatives()).toEqual([]);
  });

  it('filtra contatos por nome sem acentos e por e-mail sem distinguir maiúsculas', () => {
    const { component } = fixture();
    component.signerContacts.set([{ ...external, name: 'Érica' }]);
    for (const query of ['erica', 'CLIENT@']) {
      component.contactSearch.set(query);
      expect(component.filteredContacts()).toHaveLength(1);
    }
    component.contactSearch.set('outro');
    expect(component.filteredContacts()).toEqual([]);
  });

  it('mostra o botão de assinatura segundo as permissões do rascunho', () => {
    const { component } = fixture();
    expect(component.customStampPlacementEnabled()).toBe(false);
    component.stampCapabilities.set({ placement: true, branding: false });
    expect(component.customStampPlacementEnabled()).toBe(true);
    expect(component.stampActionLabel()).toBe('Posicionar carimbo');
    component.stampCapabilities.set({ placement: true, branding: true });
    expect(component.stampActionLabel()).toBe('Personalizar assinatura');
  });

  it('oferece só a modalidade autorizada no plano pessoal gratuito', () => {
    const { component } = fixture();
    component.stampCapabilities.set({ placement: false, branding: false, signature_modes: ['evidence'] });
    expect(component.customStampPlacementEnabled()).toBe(false);
    expect(component.customStampBrandingEnabled()).toBe(false);
    const options = component.stampSignatureModeOptions('evidence');
    expect(options.map(({ value, disabled }) => ({ value, disabled }))).toEqual([
      { value: 'evidence', disabled: false },
    ]);
  });

  it.each(['serpro_timestamp', 'serproid'] as const)(
    'mantém %s visível e indisponível depois do downgrade',
    current => {
      const { component } = fixture();
      component.stampCapabilities.set({ placement: false, branding: false, signature_modes: ['evidence'] });
      expect(component.stampSignatureModeOptions(current).map(({ value, disabled }) => ({ value, disabled }))).toEqual([
        { value: 'evidence', disabled: false },
        { value: current, disabled: true },
      ]);
    },
  );

  it('separa edição de carimbo pessoal da permissão de alterar a logo', () => {
    const { component } = fixture();
    component.stampCapabilities.set({
      placement: true, branding: true, manage_branding: true, edit_request_logo: false,
      signature_modes: ['evidence', 'serpro_timestamp', 'serproid'],
    });
    expect(component.canManageStampBranding()).toBe(true);
    expect(component.canEditRequestLogo()).toBe(false);
    expect(component.stampSignatureModeOptions('evidence').map(option => option.value))
      .toEqual(['evidence', 'serpro_timestamp', 'serproid']);
  });

  it('adiciona a conta autenticada sem mandar nome ou e-mail e desabilita a repetição', async () => {
    const { component, post } = fixture();
    component.stampCapabilities.set({ placement: false, branding: false, self_personal_signer: true });
    await component.addSigner(true);
    expect(post).toHaveBeenCalledWith('/signature-requests/draft/signers/self', { preferred_locale: 'pt-BR' });
    component.signers.set([{ email: representative.email }] as ReturnType<typeof component.signers>);
    expect(component.selfAlreadyAdded()).toBe(true);
    await component.addSigner(true);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('usa o vínculo da conta para adicionar representante sem digitar nome ou e-mail', async () => {
    const { component, post } = fixture();
    await component.addSigner(false, representative);
    expect(post).toHaveBeenCalledWith('/signature-requests/draft/signers', expect.objectContaining({
      email: representative.email, participant_role: 'company_representative',
      represented_tenant_id: representative.tenant_id, representative_member_id: representative.member_id,
    }));
  });

  it('adiciona uma pessoa com passaporte estrangeiro à assinatura de evidência sem reenviar convite', async () => {
    const { component, post, updateRequest } = fixture();
    post.mockReturnValueOnce(of({
      identity_account_status: 'active', identity_document_type: 'PASSPORT', identity_document_country: 'JP',
    }));
    await component.addSigner(false, external);
    expect(post).toHaveBeenCalledTimes(1);
    expect(updateRequest).toHaveBeenCalledOnce();
  });

  it('preenche o contato externo sem carregar dados de representação no convite', async () => {
    const { component, post } = fixture();
    await component.addSigner(false, external);
    expect(post).toHaveBeenCalledWith('/signature-requests/draft/signers', expect.objectContaining({
      ...external, participant_role: 'external_signer', represented_tenant_id: null, representative_member_id: null,
    }));
  });
});
