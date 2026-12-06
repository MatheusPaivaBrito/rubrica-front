import { of } from 'rxjs';
import { AccountDocumentsPageComponent } from './account-documents-page.component';

function setup(context: { mfa_setup_required: boolean } | null) {
  const api = { get: vi.fn(() => of([])), post: vi.fn(() => of({})) };
  const router = { navigate: vi.fn() };
  const dependencies = [api, { restore: async () => context }, router, {}, { locale: () => 'pt-BR', text: (key: string) => key }];
  const page = new AccountDocumentsPageComponent(
    ...dependencies as ConstructorParameters<typeof AccountDocumentsPageComponent>,
  );
  return { page, api, router };
}

describe('account documents', () => {
  it.each([[null, '/login'], [{ mfa_setup_required: true }, '/security']] as const)(
    'redirects restricted sessions without requesting documents',
    async (context, destination) => {
      const { page, api, router } = setup(context);
      await page.ngOnInit();
      expect(router.navigate).toHaveBeenCalledWith([destination]);
      expect(api.get).not.toHaveBeenCalled();
    },
  );

  it('adds a passport at the account endpoint without sending workspace data', async () => {
    const { page, api } = setup({ mfa_setup_required: false });
    await page.ngOnInit();
    page.setIdentityCountry('US');
    page.setIdentityValue('ab1234567');
    await page.addIdentifier();

    expect(api.post).toHaveBeenCalledWith('/users/me/identifiers', {
      issuing_country: 'US', identifier_type: 'PASSPORT', value: 'AB1234567',
    });
    expect(api.get).toHaveBeenCalledTimes(2);
  });
});
