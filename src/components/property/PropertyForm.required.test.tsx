import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PropertyForm, { type PropertyFormPayload } from './PropertyForm';
import { createCanonicalFieldDictionaryFixture } from '../../test/canonicalFieldDictionaryFixture';

vi.mock('../../hooks/useCanonicalFieldDictionary', () => ({
  useCanonicalFieldDictionary: () => ({ dictionary: createCanonicalFieldDictionaryFixture(), loading: false }),
}));
vi.mock('../title/TitleDocumentStaging', () => ({ TitleDocumentStaging: () => <div>Private title documents</div> }));
vi.mock('./LocationCascadeFields', () => ({ default: () => null }));
vi.mock('./MediaUploader', () => ({ default: () => null }));
vi.mock('../../services/projectService', () => ({
  projectService: {
    listMyProjects: async () => ({ projects: [{ _id: 'project-1', name: 'Project' }] }),
    listUnitTypes: async () => ({ unitTypes: [{ id: 'unit-1', canonicalFields: { unitTypeName: 'Flat' } }] }),
  },
}));
afterEach(() => window.history.replaceState({}, '', '/'));

describe('property required indicators', () => {
  it('requires an explicit payer for owner resubmission and maps full bathrooms canonically', async () => {
    const onSubmit = vi.fn(async (_payload: PropertyFormPayload) => undefined);
    render(<PropertyForm mode="edit" initialData={{ price: 100, category: 'houses', propertyType: 'detached_duplex' }} allowSubmitForReview onSubmit={onSubmit} />);
    const payer = screen.getByRole('combobox', { name: /transaction fee payer/i });
    expect(payer).toHaveValue('');
    expect(screen.getAllByRole('button', { name: /submit.*review/i })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Submit changes for review' }));
    expect(onSubmit).not.toHaveBeenCalled();
    await waitFor(() => expect(payer).toHaveAttribute('aria-invalid', 'true'));
    fireEvent.change(payer, { target: { value: 'split' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Bedrooms' }), { target: { value: '4' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Bathrooms' }), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit changes for review' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({
      publicationAction: 'submit_for_review',
      canonicalFields: { transactionFeePayer: 'split', fullBathrooms: 2 },
    });
    expect(onSubmit.mock.calls[0]?.[0]?.bathrooms).toBeUndefined();
  });
  it('switches between review, draft and POA without making title uploads mandatory', async () => {
    render(<PropertyForm allowSubmitForReview onSubmit={vi.fn()} />);
    const title = screen.getByRole('textbox', { name: 'Title' });
    const location = screen.getByRole('textbox', { name: 'Location' });
    const type = screen.getByRole('combobox', { name: 'Property Type' });
    const price = screen.getByRole('spinbutton', { name: 'Asking price' });
    expect([title, location, type, price].every(el => el.getAttribute('aria-required') === 'true')).toBe(true);
    expect(screen.getByText(/required to submit for review/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Price on application' }));
    expect(price).toBeDisabled();
    expect(price).not.toHaveAttribute('aria-required', 'true');
    expect(screen.getByRole('checkbox', { name: 'Price on application' })).toHaveAttribute('aria-required', 'true');
    await userEvent.click(screen.getByRole('radio', { name: 'Save draft' }));
    expect(title).not.toHaveAttribute('aria-required', 'true');
    expect(type).not.toHaveAttribute('aria-required', 'true');
    expect(screen.queryByText(/required to submit for review/i)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'Submit for review' }));
    expect(title).toHaveAttribute('aria-required', 'true');
  });
  it('requires project selections without marking inherited listing values', async () => {
    window.history.replaceState({}, '', '/?projectId=project-1');
    render(<PropertyForm allowSubmitForReview onSubmit={vi.fn()} />);
    expect(screen.getByRole('combobox', { name: 'Project' })).toHaveAttribute('aria-required', 'true');
    expect(screen.getByRole('combobox', { name: 'Project unit type' })).toHaveAttribute('aria-required', 'true');
    expect(screen.getByRole('textbox', { name: 'Unit number' })).toHaveAttribute('aria-required', 'true');
    expect(screen.getByRole('textbox', { name: 'Title' })).not.toHaveAttribute('aria-required', 'true');
    expect(await screen.findByRole('option', { name: 'Flat' })).toBeInTheDocument();
  });
});
