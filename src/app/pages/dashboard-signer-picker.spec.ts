import { signal } from '@angular/core';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { DashboardPageComponent } from './dashboard-page.component';

const representative = { member_id: 'membership', tenant_id: 'company', email: 'member@example.test', name: 'Representante' };
const external = { name: 'Cliente de teste', email: 'client@example.test' };

function fixture() {
  const post = vi.fn(() => of({ identity_document_type: 'BR_CPF' }));
  const component = Object.assign(Object.create(DashboardPageComponent.prototype), {
    signerRepresentatives: signal([representative]),
    signers: signal<{ email: string }[]>([]),
    signerLocale: 'pt-BR',
    signerName: '',
    signerEmail: '',
    signerParticipantRole: 'external_signer',
    representativeMemberId: '',
    contactSearch: signal(''),
    contactPickerOpen: signal(false),
    auth: { context: () => ({ subject: representative.email }) },
    i18n: { locale: () => 'pt-BR' },
    selectedRequest: () => ({ id: 'draft' }),
    api: { post, get: () => of({ id: 'draft' }) },
    run: async (work: () => Promise<void>) => work(),
    loadSigners: async () => {},
    loadSignerContacts: async () => {},
    updateRequest: () => {},
  }) as DashboardPageComponent;
  return { component, post };
}

describe('seleção de signatários no dashboard', () => {
  it('identifica o próprio membro e esconde quem já foi adicionado', () => {
    const { component } = fixture();
    expect(component.representativeOptions()[1]).toEqual({
      value: representative.member_id, label: `Eu mesmo · ${representative.email}`,
    });
    component.signers.set([{ email: representative.email }] as ReturnType<typeof component.signers>);
    expect(component.representativeOptions()).toHaveLength(1);
  });

  it('usa o vínculo da conta para adicionar representante sem digitar nome ou e-mail', async () => {
    const { component, post } = fixture();
    component.selectParticipantRole('company_representative');
    expect(component.canAddSigner()).toBe(false);
    component.representativeMemberId = representative.member_id;
    expect(component.canAddSigner()).toBe(true);
    await component.addSigner();
    expect(post).toHaveBeenCalledWith('/signature-requests/draft/signers', expect.objectContaining({
      email: representative.email, participant_role: 'company_representative',
      represented_tenant_id: representative.tenant_id, representative_member_id: representative.member_id,
    }));
    expect(component.representativeMemberId).toBe('');
  });

  it('preenche o contato externo sem carregar dados de representação no convite', async () => {
    const { component, post } = fixture();
    component.selectParticipantRole('company_representative');
    component.representativeMemberId = representative.member_id;
    component.selectParticipantRole('external_signer');
    component.selectContact(external);
    await component.addSigner();
    expect(post).toHaveBeenCalledWith('/signature-requests/draft/signers', expect.objectContaining({
      ...external, participant_role: 'external_signer', represented_tenant_id: null, representative_member_id: null,
    }));
  });
});
