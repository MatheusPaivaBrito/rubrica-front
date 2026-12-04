import { SigningPageComponent } from './signing-page.component';

describe('signing identity selection', () => {
  const passport = { id: 'passport', identifier_type: 'PASSPORT', issuing_country: 'JP' };
  const cpf = { id: 'cpf', identifier_type: 'BR_CPF', issuing_country: 'BR' };

  it.each([
    ['evidence', passport, true],
    ['evidence', cpf, true],
    ['serpro_timestamp', passport, false],
    ['serpro_timestamp', cpf, true],
    ['serproid', passport, false],
    ['serproid', cpf, true],
  ] as const)('applies the document rules for %s with %j', (mode, selected, expected) => {
    const state = {
      identifiers: () => [passport, cpf],
      selectedIdentifier: () => selected.id,
      signatureMode: () => mode,
      context: () => ({ signer: { identity_document_type: 'BR_CPF' } }),
    } as unknown as SigningPageComponent;

    expect(SigningPageComponent.prototype.identityEligible.call(state)).toBe(expected);
  });

  it('blocks an evidence signature without an eligible identity', () => {
    const state = {
      identifiers: () => [],
      selectedIdentifier: () => '',
      signatureMode: () => 'evidence',
      context: () => ({ signer: {} }),
    } as unknown as SigningPageComponent;

    expect(SigningPageComponent.prototype.identityEligible.call(state)).toBe(false);
  });

  it.each([
    [false, false, 'JP'],
    [true, false, 'BR'],
    [false, true, 'BR'],
  ])('preserves the recorded country for completed or administrative views', (completed, administrator, country) => {
    const state = {
      identifiers: () => [passport, cpf],
      selectedIdentifier: () => passport.id,
      context: () => ({ signer: { identity_document_country: 'BR' }, account_country: 'US' }),
      completed: () => completed,
      administrativeView: () => administrator,
    } as unknown as SigningPageComponent;

    expect(SigningPageComponent.prototype.signerCountry.call(state)).toBe(country);
  });
});

describe('representation fixed for signing', () => {
  const state = (fixed: string | null, canSignPersonally = true, options = ['issuer', 'other']) => Object.assign(
    Object.create(SigningPageComponent.prototype) as SigningPageComponent,
    {
      context: () => ({
        signer: { allow_workspace_choice: true, represented_tenant_id: fixed },
        can_sign_personally: canSignPersonally,
        representation_options: options.map(tenant_id => ({ tenant_id })),
        issuer_snapshot: { tenant_id: 'issuer' },
        stamp_customization: { show_logo: true, logo_png_data_url: 'issuer-logo' },
      }),
    },
  );

  it('keeps the company assigned by the emitter even with other memberships', () => {
    expect(state('other').representationCompanyId()).toBe('other');
    expect(state('other').previewCustomization()?.logo_png_data_url).toBeNull();
    expect(state('issuer').previewCustomization()?.show_logo).toBe(true);
  });

  it('keeps an older personal invitation personal when a company is optional', () => {
    expect(state(null).representationCompanyId()).toBeNull();
    expect(state(null).representationEligible()).toBe(true);
  });

  it('requires a fixed company for an older company-only link', () => {
    expect(state(null, false).representationCompanyId()).toBeNull();
    expect(state(null, false).representationEligible()).toBe(false);
  });

  it.each([[[]], [['other']]])('does not sign a company-only invitation without the issuer (%j)', available => {
    expect(state(null, false, available).representationEligible()).toBe(false);
  });

  it('uses no company logo for a personal signature', () => {
    expect(state(null).previewCustomization()?.logo_png_data_url).toBeNull();
  });
});
