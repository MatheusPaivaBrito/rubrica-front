import { signal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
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

describe('personal workspace creation retries', () => {
  it('reuses the completed profile and saved document after a temporary Core failure', async () => {
    const profile = { name: 'Maria', country_code: 'JP' };
    const failure = new Error('temporary Core outage');
    const post = vi.fn()
      .mockReturnValueOnce(of({ id: 'document' }))
      .mockReturnValueOnce(throwError(() => failure))
      .mockReturnValueOnce(of({ id: 'workspace' }));
    const patch = vi.fn().mockReturnValue(of(profile));
    const error = vi.fn();
    const navigateByUrl = vi.fn();
    const component = Object.assign(Object.create(AccountReactivationPageComponent.prototype), {
      state: signal({ can_create_personal_tenant: true, suspended_tenants: [] }),
      submitting: signal(false),
      profile: signal({ name: null, country_code: null }),
      identifiers: signal([]),
      workspaceName: 'Maria',
      accountCountry: 'JP',
      documentCountry: 'BR',
      documentType: 'BR_CPF',
      documentValue: '52998224725',
      api: { post, patch },
      auth: { dashboardUrl: () => Promise.resolve('/dashboard') },
      router: { navigateByUrl },
      i18n: { locale: () => 'pt-BR' },
      feedback: { error },
    }) as AccountReactivationPageComponent;

    await component.createPersonal();
    expect(error).toHaveBeenCalledWith(failure);
    expect(navigateByUrl).not.toHaveBeenCalled();
    expect(component.submitting()).toBe(false);
    await component.createPersonal();

    expect(post.mock.calls.map(([path]) => path)).toEqual([
      '/users/me/identifiers', '/tenants/personal-after-suspension', '/tenants/personal-after-suspension',
    ]);
    expect(patch).toHaveBeenCalledExactlyOnceWith('/users/me/personal-profile', profile);
    expect(navigateByUrl).toHaveBeenCalledExactlyOnceWith('/dashboard', { replaceUrl: true });
  });
});
