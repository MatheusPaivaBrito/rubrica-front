import { AccountReactivationPageComponent } from './account-reactivation-page.component';

describe('personal workspace profile readiness', () => {
  it.each([
    ['Maria', 'JP', true, '', '', true],
    ['', 'JP', true, '', '', false],
    ['Maria', '', true, '', '', false],
    ['Maria', 'JP', false, '', '', false],
    ['', '', false, '', '', false],
    ['Maria', 'JP', false, 'BR', '52998224725', true],
  ] as const)('checks name, account country and document (%s, %s, %s)', (name, country, hasDocument, issuer, number, expected) => {
    const state = {
      workspaceName: name,
      accountCountry: country,
      identifiers: () => hasDocument ? [{}] : [],
      documentCountry: issuer,
      documentType: issuer ? 'BR_CPF' : '',
      documentValue: number,
    } as unknown as AccountReactivationPageComponent;
    expect(AccountReactivationPageComponent.prototype.ready.call(state)).toBe(expected);
  });
});
