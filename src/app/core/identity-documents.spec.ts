import { describe, expect, it } from 'vitest';

import { companyDocument, documentInput, formatDocument, maskedCompanyDocument, personalDocumentOptions, signerNeedsDocument } from './identity-documents';
import type { I18nService } from './i18n.service';
import type { Signer } from './models';

const i18n = { text: (key: string) => key, locale: () => 'pt-BR' } as unknown as I18nService;

describe('document catalog', () => {
  it.each([
    ['BR', ['BR_CPF', 'PASSPORT']],
    ['US', ['PASSPORT']],
    ['PT', ['PT_NIF', 'PASSPORT']],
    ['ES', ['ES_DNI', 'ES_NIE', 'PASSPORT']],
    ['JP', ['PASSPORT', 'RESIDENCE_CARD']],
  ])('offers only the applicable personal documents for %s', (country, expected) => {
    expect(personalDocumentOptions(country, i18n).map(option => option.value)).toEqual(expected);
  });

  it.each([
    ['BR_CPF', '52998224725', '529.982.247-25'],
    ['BR_CNPJ', '12abc34501de35', '12.ABC.345/01DE-35'],
    ['PT_NIF', '123456789', '123 456 789'],
    ['PT_NIPC', '501964843', '501 964 843'],
    ['ES_NIE', 'x1234567l', 'X1234567L'],
    ['RESIDENCE_CARD', 'ab12345678cd', 'AB12345678CD'],
    ['US_EIN', '123456789', '12-3456789'],
  ])('formats a %s consistently', (type, value, expected) => {
    expect(formatDocument(type, value)).toBe(expected);
    expect(formatDocument(type, expected)).toBe(expected);
  });

  it('keeps letters and digits available on mobile for the Brazilian business number', () => {
    expect(documentInput('BR_CNPJ').inputMode).toBe('text');
  });

  it('labels a foreign company correctly and keeps the identifier masked', () => {
    expect(companyDocument('US')).toEqual({ type: 'US_EIN', currency: 'USD' });
    expect(maskedCompanyDocument({ registration_type: 'US_EIN', registration_masked: '••••6789' }, 'pt-BR')).toBe('EIN: ••••6789');
    expect(maskedCompanyDocument({ registration_type: 'JP_CORPORATE_NUMBER', registration_masked: '••••5901' }, 'ja-JP')).toBe('法人番号: ••••5901');
  });
});


describe('signer document notices', () => {
  const passport = { identity_document_country: 'JP', identity_document_type: 'PASSPORT' } as Signer;
  it('allows an international passport for evidence signing without a Brazilian document notice', () => {
    expect(signerNeedsDocument(passport, 'evidence')).toBe(false);
  });
  it('preserves the document requirement for a Brazilian signing method selected for the individual signer', () => {
    expect(signerNeedsDocument({ ...passport, signature_mode: 'serproid' }, 'evidence')).toBe(true);
  });
});
