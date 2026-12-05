import { SUPPORTED_COUNTRIES } from './countries';
import type { I18nService, Locale, MessageKey } from './i18n.service';
import type { SignatureMode, Signer } from './models';

const PERSONAL_TYPES: Partial<Record<string, readonly string[]>> = {
  BR: ['BR_CPF', 'PASSPORT'],
  PT: ['PT_NIF', 'PASSPORT'],
  ES: ['ES_DNI', 'ES_NIE', 'PASSPORT'],
  JP: ['PASSPORT', 'RESIDENCE_CARD'],
};
const PERSONAL_LABELS: Partial<Record<string, MessageKey>> = {
  BR_CPF: 'cpf', PT_NIF: 'nif', PASSPORT: 'passport', RESIDENCE_CARD: 'residenceCard',
  DRIVER_LICENSE: 'driverLicense', NATIONAL_ID: 'nationalId', TAX_ID: 'taxId', OTHER: 'other',
};
const COMPANY_DOCUMENTS: Record<string, { type: string; currency: string }> = {
  BR: { type: 'BR_CNPJ', currency: 'BRL' },
  US: { type: 'US_EIN', currency: 'USD' },
  PT: { type: 'PT_NIPC', currency: 'EUR' },
  ES: { type: 'ES_NIF_ENTITY', currency: 'EUR' },
  JP: { type: 'JP_CORPORATE_NUMBER', currency: 'JPY' },
};

export function countryOptions(i18n: I18nService) {
  return [
    { value: '', label: i18n.text('chooseCountry'), disabled: true },
    ...SUPPORTED_COUNTRIES.map(country => ({ value: country.code, label: i18n.text(country.nameKey) })),
  ];
}

export function identityDocumentLabel(type: string, i18n: I18nService): string {
  const key = PERSONAL_LABELS[type];
  if (key) return i18n.text(key);
  return ({ ES_DNI: 'DNI', ES_NIE: 'NIE', JP_MY_NUMBER: 'My Number' } as Record<string, string>)[type]
    ?? companyDocumentLabel(type, i18n.locale());
}

export function personalDocumentOptions(country: string, i18n: I18nService) {
  const types = country ? PERSONAL_TYPES[country] ?? ['PASSPORT'] : [];
  return types.map(value => ({ value, label: identityDocumentLabel(value, i18n) }));
}

export function companyDocument(country: string) {
  return COMPANY_DOCUMENTS[country] ?? COMPANY_DOCUMENTS['BR'];
}

export function companyDocumentLabel(type: string | null | undefined, locale: Locale): string {
  if (type === 'JP_CORPORATE_NUMBER') return {
    'pt-BR': 'Número corporativo', en: 'Corporate Number', es: 'Número corporativo', 'ja-JP': '法人番号',
  }[locale];
  return ({
    BR_CNPJ: 'CNPJ', US_EIN: 'EIN', PT_NIPC: 'NIPC', ES_NIF_ENTITY: 'NIF',
  } as Record<string, string>)[type ?? 'BR_CNPJ'] ?? type ?? 'CNPJ';
}

export function maskedCompanyDocument(
  organization: { registration_type?: string | null; registration_masked?: string | null },
  locale: Locale,
): string {
  return organization.registration_masked
    ? `${companyDocumentLabel(organization.registration_type, locale)}: ${organization.registration_masked}`
    : '';
}

const INPUTS: Record<string, { placeholder: string; maxLength: number; inputMode: 'numeric' | 'text' }> = {
  BR_CPF: { placeholder: '000.000.000-00', maxLength: 14, inputMode: 'numeric' },
  BR_CNPJ: { placeholder: '00.000.000/0000-00', maxLength: 18, inputMode: 'text' },
  PT_NIF: { placeholder: '000 000 000', maxLength: 11, inputMode: 'numeric' },
  PT_NIPC: { placeholder: '000 000 000', maxLength: 11, inputMode: 'numeric' },
  ES_DNI: { placeholder: '00000000X', maxLength: 9, inputMode: 'text' },
  ES_NIE: { placeholder: 'X0000000X', maxLength: 9, inputMode: 'text' },
  ES_NIF_ENTITY: { placeholder: 'A00000000', maxLength: 9, inputMode: 'text' },
  JP_CORPORATE_NUMBER: { placeholder: '0000000000000', maxLength: 13, inputMode: 'numeric' },
  RESIDENCE_CARD: { placeholder: 'AB12345678CD', maxLength: 12, inputMode: 'text' },
  US_EIN: { placeholder: '00-0000000', maxLength: 10, inputMode: 'numeric' },
};

export function documentInput(type: string) {
  return INPUTS[type] ?? { placeholder: 'AB1234567', maxLength: 80, inputMode: 'text' };
}

export function formatDocument(type: string, value: string): string {
  const rule = documentInput(type);
  const normalized = value.toUpperCase().replace(rule.inputMode === 'numeric' ? /[^0-9]/g : /[^A-Z0-9]/g, '');
  switch (type) {
    case 'BR_CPF': return normalized.slice(0, 11).replace(/^(\d{3})(\d)/, '$1.$2').replace(/\.(\d{3})(\d)/, '.$1.$2').replace(/\.(\d{3})\.(\d{3})(\d)/, '.$1.$2-$3');
    case 'BR_CNPJ': return normalized.slice(0, 14).replace(/^(.{2})(.)/, '$1.$2').replace(/^(..\..{3})(.)/, '$1.$2').replace(/^(..\..{3}\..{3})(.)/, '$1/$2').replace(/\/(.{4})(.)/, '/$1-$2');
    case 'PT_NIF':
    case 'PT_NIPC': return normalized.slice(0, 9).replace(/(\d{3})(?=\d)/g, '$1 ');
    case 'US_EIN': return normalized.slice(0, 9).replace(/^(\d{2})(\d)/, '$1-$2');
    default: return normalized.slice(0, rule.maxLength);
  }
}


export function signerNeedsDocument(signer: Signer, requestMode: SignatureMode): boolean {
  const type = signer.identity_document_type;
  const mode = signer.signature_mode ?? requestMode;
  if (!type || (type === 'BR_CNPJ' && signer.participant_role !== 'company_representative')) return true;
  if (mode === 'evidence') return false;
  return signer.identity_document_country !== 'BR' || !['BR_CPF', 'BR_CNPJ'].includes(type);
}
