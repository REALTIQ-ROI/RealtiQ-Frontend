import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanonicalFieldDictionary } from '../../services/canonicalFieldService';
import { createCanonicalFieldDictionaryFixture } from '../../test/canonicalFieldDictionaryFixture';
import PropertyForm from './PropertyForm';
const mocks = vi.hoisted(() => ({ dictionary: null as CanonicalFieldDictionary | null }));
vi.mock('../../hooks/useCanonicalFieldDictionary', () => ({
  useCanonicalFieldDictionary: () => ({ dictionary: mocks.dictionary, loading: false, error: null, refresh: vi.fn() }),
}));
vi.mock('./LocationCascadeFields', () => ({ default: () => <div data-testid="location-cascade" /> }));
import type { CreatePropertyPayload } from '../../services/propertyService';
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('./MediaUploader', () => ({ default: () => <div>Media uploader</div> }));
vi.mock('../title/TitleDocumentStaging', () => ({ TitleDocumentStaging: ({ onChange }: { onChange: (docs: object[], pending: boolean) => void }) =>
  <button type="button" onClick={() => onChange([{ assetId: 'asset-1', documentType: 'registered_survey', accessPolicy: { mode: 'private' } }], false)}>Stage test document</button> }));
vi.mock('../../services/documentService', () => ({ documentService: { uploadTitleAsset: vi.fn() } }));
vi.mock('../../services/projectService', () => ({ projectService: { listMyProjects: vi.fn().mockResolvedValue({ projects: [] }) } }));
const initial: CreatePropertyPayload & { status: string } = { title: 'Terrace', price: 45000000, paymentTypes: ['outright'], location: 'Lekki', propertyType: 'terraced_house', bedrooms: 3, bathrooms: 3, squareFeet: 2000, description: 'Completed built property.', media: [{ url: 'image', public_id: '1', type: 'image' }], category: 'houses', completionStage: 'Newly built', currency: 'NGN', status: 'available', structuredFacts: { verification: { status: 'admin_verified', source: 'admin' } } };
describe('PropertyForm structured facts', () => {
  beforeEach(() => { mocks.dictionary = createCanonicalFieldDictionaryFixture(); });
  it('includes newly staged documents in an edit submission', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<PropertyForm mode="edit" initialData={initial} onSubmit={onSubmit} />);
    await userEvent.click(screen.getByRole('button', { name: 'Stage test document' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save Property' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ titleDocuments: [
      { assetId: 'asset-1', documentType: 'registered_survey', accessPolicy: { mode: 'private' } },
    ] })));
  });
  it('does not resend untouched seller facts during an unrelated edit', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<PropertyForm mode="edit" initialData={initial} onSubmit={onSubmit} />);
    await userEvent.click(screen.getByRole('button', { name: 'Save Property' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('structuredFacts');
  });

  it('keeps seller-entered area in square metres and does not submit a square-feet value', async () => {
    const onSubmit = vi.fn().mockResolvedValue({ _id: 'p1' });
    render(<PropertyForm mode={'edit'} initialData={initial} onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText('Internal floor area (m²)'), '185.8');
    await userEvent.click(screen.getByRole('button', { name: 'Save Property' }));
    expect(screen.queryAllByRole('alert').map((node) => node.textContent)).toEqual([]);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ canonicalFields: expect.objectContaining({ internalFloorArea: 185.8 }) })));
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('squareFeet');
  });
});

describe('PropertyForm saved transaction fee payer', () => {
  beforeEach(() => { mocks.dictionary = createCanonicalFieldDictionaryFixture(); });

  it('shows the saved payer and preserves a custom split on an unrelated edit', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<PropertyForm mode="edit" initialData={{ ...initial, canonicalFields: { transactionFeePayer: { payer: 'split', buyerPercent: 35 } } }} onSubmit={onSubmit} />);
    expect(screen.getByLabelText(/Transaction fee payer/i)).toHaveValue('split');
    await userEvent.click(screen.getByRole('button', { name: 'Save Property' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0].canonicalFields?.transactionFeePayer).toBeUndefined();
  });

  it('submits a changed payer while accepting legacy string values', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<PropertyForm mode="edit" initialData={{ ...initial, canonicalFields: { transactionFeePayer: 'buyer' } }} onSubmit={onSubmit} />);
    const payer = screen.getByLabelText(/Transaction fee payer/i);
    expect(payer).toHaveValue('buyer');
    await userEvent.selectOptions(payer, 'seller');
    await userEvent.click(screen.getByRole('button', { name: 'Save Property' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      canonicalFields: expect.objectContaining({ transactionFeePayer: 'seller' }),
    })));
  });
});
