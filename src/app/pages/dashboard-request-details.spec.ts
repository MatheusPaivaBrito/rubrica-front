import { signal } from '@angular/core';
import { Observable, Subject, of, throwError } from 'rxjs';
import QRCode from 'qrcode';
import { describe, expect, it, vi } from 'vitest';

import { DocumentItem, SignatureRequest, Signer } from '../core/models';
import { DashboardPageComponent } from './dashboard-page.component';

vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn(async (url: string) => `qr:${url}`) } }));

function request(id: string, status = 'draft'): SignatureRequest {
  return {
    id, status, document_id: `document-${id}`, document_title: `Contrato ${id}`,
    document_version: 3, original_filename: 'contrato.pdf', expires_at: '2027-01-10T00:00:00Z',
    created_at: '2027-01-01T00:00:00Z', opened_at: null, completed_at: null,
    created_by: 'emitter@example.test', signer_count: 1, signed_count: 0, signature_mode: 'evidence',
  };
}

function signer(id: string): Signer {
  return {
    id, name: id, email: `${id}@example.test`, preferred_locale: 'pt-BR', signed_at: null, status: 'pending',
  };
}

function setup(admin = false) {
  const pending = new Map<string, Observable<unknown>>();
  const get = vi.fn((path: string) => pending.get(path) ?? of([]));
  const getArrayBuffer = vi.fn((path: string) => pending.get(path) ?? of(new ArrayBuffer(8)));
  const post = vi.fn((): Observable<unknown> => of({}));
  const error = vi.fn();
  const component = Object.assign(Object.create(DashboardPageComponent.prototype), {
    selectedRequest: signal<SignatureRequest | null>(null),
    selectedDocument: signal(null),
    documents: signal<DocumentItem[]>([]),
    requestQrCode: signal(''),
    requestLinks: signal<Record<string, string>>({}),
    requestEvidence: signal([]),
    requestModalOpen: signal(false),
    detailsLoading: signal(false),
    contactSearch: signal(''),
    representativeSearch: signal(''),
    contactMatches: signal(null),
    signerContacts: signal([]),
    signerRepresentatives: signal([]),
    stampCapabilities: signal(null),
    signers: signal<Signer[]>([]),
    stampPlacements: signal([]),
    stampEditorPdf: signal<ArrayBuffer | null>(null),
    stampEditorOpen: signal(false),
    previewData: signal<ArrayBuffer | null>(null),
    submitting: signal(false),
    signerName: '',
    signerEmail: '',
    api: { get, getArrayBuffer, post },
    feedback: { error },
    i18n: { locale: () => 'pt-BR', text: (key: string) => key },
    selectedTenant: () => ({ id: 'branch', kind: 'business' }),
    isAdmin: () => admin,
    syncModalLock: vi.fn(),
  }) as DashboardPageComponent;
  return { component, pending, get, getArrayBuffer, post, error };
}

const first = request('first');
const second = request('second');
const firstSigner = signer('first-signer');
const secondSigner = signer('second-signer');
const signersPath = (item: SignatureRequest) => `/signature-requests/${item.id}/signers`;

describe('request details with overlapping operations', () => {
  it('clears the previous signers while the next request is loading', async () => {
    const { component, pending } = setup();
    pending.set(signersPath(first), of([firstSigner]));
    await component.openRequestDetails(first);
    const response = new Subject<Signer[]>();
    pending.set(signersPath(second), response);

    const loading = component.openRequestDetails(second);
    expect(component.signers()).toEqual([]);
    response.next([secondSigner]);
    await loading;
    expect(component.signers()).toEqual([secondSigner]);
  });

  it('ignores signers that arrive after opening a different request', async () => {
    const { component, pending } = setup();
    const older = new Subject<Signer[]>();
    pending.set(signersPath(first), older);
    pending.set(signersPath(second), of([secondSigner]));

    const oldLoad = component.openRequestDetails(first);
    await component.openRequestDetails(second);
    older.next([firstSigner]);
    await oldLoad;

    expect(component.selectedRequest()).toEqual(second);
    expect(component.signers()).toEqual([secondSigner]);
  });

  it('ignores signers from an earlier opening of the same request', async () => {
    const { component, pending } = setup();
    const older = new Subject<Signer[]>();
    pending.set(signersPath(first), older);
    const oldLoad = component.openRequestDetails(first);
    component.closeRequestModal();
    pending.set(signersPath(first), of([secondSigner]));

    await component.openRequestDetails(first);
    older.next([firstSigner]);
    await oldLoad;

    expect(component.signers()).toEqual([secondSigner]);
  });

  it('keeps the current loading state when a previous load finishes', async () => {
    const { component, pending } = setup();
    const older = new Subject<Signer[]>();
    const current = new Subject<Signer[]>();
    pending.set(signersPath(first), older);
    pending.set(signersPath(second), current);

    const oldLoad = component.openRequestDetails(first);
    const newLoad = component.openRequestDetails(second);
    older.next([firstSigner]);
    await oldLoad;
    expect(component.detailsLoading()).toBe(true);
    current.next([secondSigner]);
    await newLoad;
    expect(component.detailsLoading()).toBe(false);
  });

  it('suppresses an error from the closed request and reports a current error', async () => {
    const { component, pending, error } = setup();
    const older = new Subject<Signer[]>();
    pending.set(signersPath(first), older);
    const oldLoad = component.openRequestDetails(first);
    component.closeRequestModal();
    older.error(new Error('previous'));
    await oldLoad;
    expect(error).not.toHaveBeenCalled();

    const current = new Subject<Signer[]>();
    pending.set(signersPath(second), current);
    const newLoad = component.openRequestDetails(second);
    const failure = new Error('current');
    current.error(failure);
    await newLoad;
    expect(error).toHaveBeenCalledWith(failure, 'detailsLoadFailed');
  });

  it('opens a draft read-only when editing is denied', async () => {
    const { component, pending, get, error } = setup();
    pending.set(signersPath(first), of([firstSigner]));
    pending.set('/signature-requests/first/stamp-capabilities', throwError(() => ({ status: 403 })));

    await component.openRequestDetails(first);

    expect(component.requestModalOpen()).toBe(true);
    expect(component.signers()).toEqual([firstSigner]);
    expect(component.canEditDraft()).toBe(false);
    expect(get).not.toHaveBeenCalledWith('/signature-requests/first/representatives');
    expect(get).not.toHaveBeenCalledWith('/tenants/branch/signer-contacts');
    expect(error).not.toHaveBeenCalled();
  });

  it('discards stale stamp permissions when reopening the same draft', async () => {
    const { component, pending } = setup();
    const path = '/signature-requests/first/stamp-capabilities';
    const older = new Subject<unknown>();
    pending.set(path, older);
    const oldLoad = component.openRequestDetails(first);
    component.closeRequestModal();
    pending.set(path, of({ placement: false, branding: false }));

    await component.openRequestDetails(first);
    older.next({ placement: true, branding: true });
    await oldLoad;

    expect(component.customStampPlacementEnabled()).toBe(false);
    expect(component.customStampBrandingEnabled()).toBe(false);
  });

  it('discards remote contacts after closing and reopening the same draft', async () => {
    const { component, pending } = setup();
    const path = '/tenants/branch/signer-contacts';
    const older = new Subject<unknown>();
    pending.set(path, older);
    const oldLoad = component.openRequestDetails(first);
    component.closeRequestModal();
    pending.set(path, of([{ name: 'Atual', email: 'current@example.test' }]));

    await component.openRequestDetails(first);
    older.next([{ name: 'Antigo', email: 'previous@example.test' }]);
    await oldLoad;

    expect(component.signerContacts()).toEqual([{ name: 'Atual', email: 'current@example.test' }]);
  });

  it('discards representatives fetched before the same draft was reopened', async () => {
    const { component, pending } = setup();
    const path = '/signature-requests/first/representatives';
    const older = new Subject<unknown>();
    pending.set(path, older);
    const oldLoad = component.openRequestDetails(first);
    component.closeRequestModal();
    pending.set(path, of([]));

    await component.openRequestDetails(first);
    older.next([{ member_id: 'previous', tenant_id: 'branch', email: 'previous@example.test', name: 'Anterior' }]);
    await oldLoad;

    expect(component.signerRepresentatives()).toEqual([]);
  });

  it('keeps current evidence and QR while an older signed request finishes loading', async () => {
    const { component, pending, get } = setup(true);
    const previousEvidence = new Subject<unknown>();
    pending.set('/signature-requests/first/evidence', previousEvidence);
    pending.set('/signature-requests/first/signing-link', of({ signing_url: 'https://example.test/old' }));
    const oldLoad = component.openRequestDetails({ ...first, status: 'open' });
    await vi.waitFor(() => expect(get).toHaveBeenCalledWith('/signature-requests/first/evidence'));

    pending.set('/signature-requests/second/evidence', of([{ request_id: second.id }]));
    pending.set('/signature-requests/second/signing-link', of({ signing_url: 'https://example.test/new' }));
    await component.openRequestDetails({ ...second, status: 'open' });
    previousEvidence.next([{ request_id: first.id }]);
    await oldLoad;

    expect(component.requestEvidence()).toEqual([{ request_id: second.id }]);
    expect(component.requestQrCode()).toBe('qr:https://example.test/new');
  });

  it('does not show an old QR when the modal changes during image generation', async () => {
    const { component, pending } = setup(true);
    const render = vi.mocked(QRCode.toDataURL as (url: string) => Promise<string>);
    let resolveQr!: (value: string) => void;
    let started!: () => void;
    const startedQr = new Promise<void>(resolve => { started = resolve; });
    render.mockImplementationOnce(() => new Promise(resolve => {
      resolveQr = resolve;
      started();
    }));
    pending.set('/signature-requests/first/signing-link', of({ signing_url: 'https://example.test/old' }));
    const previous = component.openRequestDetails({ ...first, status: 'open' });
    await startedQr;

    await component.openRequestDetails(second);
    resolveQr('qr:previous');
    await previous;

    expect(component.requestQrCode()).toBe('');
    expect(component.requestEvidence()).toEqual([]);
  });

  it('uses the PDF version frozen in the draft for stamp placement', async () => {
    const { component, pending, getArrayBuffer } = setup();
    pending.set(signersPath(first), of([firstSigner]));
    pending.set('/signature-requests/first/stamp-capabilities', of({ placement: true, branding: false }));
    pending.set('/signature-requests/first/stamp-configuration', of({ placements: [], customization: null }));
    await component.openRequestDetails(first);

    await component.openStampEditor(firstSigner.id);

    expect(getArrayBuffer).toHaveBeenCalledWith('/documents/document-first/preview?version=3');
    expect(component.stampEditorOpen()).toBe(true);
    expect(component.stampSignerId).toBe(firstSigner.id);
  });

  it('does not open the stamp editor when the user moved to another request', async () => {
    const { component, pending, getArrayBuffer } = setup();
    pending.set('/signature-requests/first/stamp-capabilities', of({ placement: true, branding: false }));
    pending.set('/signature-requests/first/stamp-configuration', of({ placements: [], customization: null }));
    const pdf = new Subject<ArrayBuffer>();
    getArrayBuffer.mockReturnValueOnce(pdf);
    await component.openRequestDetails(first);

    const editing = component.openStampEditor(firstSigner.id);
    await component.openRequestDetails(second);
    pdf.next(new ArrayBuffer(8));
    await editing;

    expect(component.stampEditorOpen()).toBe(false);
    expect(component.stampEditorPdf()).toBeNull();
  });

  it('keeps the next request form intact after a pending signer save', async () => {
    const { component, post } = setup();
    await component.openRequestDetails(first);
    component.signerName = firstSigner.name;
    component.signerEmail = firstSigner.email;
    const response = new Subject<unknown>();
    post.mockReturnValueOnce(response);

    const saving = component.addSigner();
    await component.openRequestDetails(second);
    component.signerName = secondSigner.name;
    component.signerEmail = secondSigner.email;
    response.next({ ...firstSigner, identity_document_type: 'BR_CPF' });
    await saving;

    expect(post).toHaveBeenCalledWith(signersPath(first), expect.objectContaining({ email: firstSigner.email }));
    expect(component.selectedRequest()).toEqual(second);
    expect(component.signerName).toBe(secondSigner.name);
    expect(component.signerEmail).toBe(secondSigner.email);
  });
});
