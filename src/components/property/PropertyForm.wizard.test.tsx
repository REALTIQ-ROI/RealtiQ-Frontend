import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PropertyForm, { type PropertyFormPayload } from './PropertyForm';
import { readPropertyWizardDraft, clearPropertyWizardDraft } from './propertyWizardDraft';
import { createCanonicalFieldDictionaryFixture } from '../../test/canonicalFieldDictionaryFixture';
import { toast } from 'sonner';

vi.mock('../../hooks/useCanonicalFieldDictionary', () => ({
  useCanonicalFieldDictionary: () => ({ dictionary: createCanonicalFieldDictionaryFixture(), loading: false }),
}));
vi.mock('../title/TitleDocumentStaging', () => ({ TitleDocumentStaging: () => <div>Private title documents</div> }));
vi.mock('./LocationCascadeFields', () => ({ default: ({ includeEstate, onChange }: { includeEstate: boolean; onChange: (selection: object, labels: object) => void }) => includeEstate ? <input aria-label="Estate name" onChange={event => onChange({}, { estate: event.target.value })} /> : null }));
vi.mock('./MediaUploader', () => ({ default: () => null }));
vi.mock('../../services/projectService', () => ({
  projectService: { listMyProjects: async () => ({ projects: [] }), listUnitTypes: async () => ({ unitTypes: [{ id: 'unit-1', canonicalFields: { unitTypeName: 'Flat' } }] }), getProjectManage: async () => ({ project: { address: 'Project Road' } }) },
}));

afterEach(() => { cleanup(); clearPropertyWizardDraft('test-profile'); window.history.replaceState({}, '', '/'); });

describe('property creation wizard', () => {
  it('uses the gated estate address components in order and excludes the regular address', async () => {
    const submit = vi.fn(async (_payload: PropertyFormPayload) => undefined);
    render(<PropertyForm allowSubmitForReview onSubmit={submit} />);
    await screen.findByRole('textbox', { name: 'Title' });
    fireEvent.click(screen.getByRole('button', { name: /2. Location/ }));
    fireEvent.change(screen.getByLabelText('Gated estate'), { target: { value: 'true' } });
    fireEvent.change(screen.getByLabelText('Estate name'), { target: { value: 'Example Estate' } });
    fireEvent.change(screen.getByLabelText(/Estate access street/), { target: { value: 'Access Road' } });
    fireEvent.change(screen.getByLabelText(/Estate internal street/), { target: { value: 'Garden Street' } });
    fireEvent.change(screen.getByLabelText('Estate house or unit number'), { target: { value: 'House 12' } });
    expect(screen.getAllByText('Access Road, Garden Street, House 12').some(element => !element.closest('[hidden]'))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    const payload = submit.mock.calls[0][0];
    expect(payload.canonicalFields).toMatchObject({ gatedEstate: true, estateAccessStreet: 'Access Road', estateInternalStreet: 'Garden Street', estateHouseUnitNumber: 'House 12' });
    expect(payload.canonicalFields).not.toHaveProperty('streetAddress');
    expect(payload).not.toHaveProperty('location');
  });

  it('keeps project unit addresses inherited', async () => {
    window.history.replaceState({}, '', '/?projectId=project-test');
    const submit = vi.fn(async (_payload: PropertyFormPayload) => undefined);
    render(<PropertyForm onSubmit={submit} />);
    await screen.findByRole('textbox', { name: 'Title' });
    fireEvent.change(await screen.findByRole('combobox', { name: 'Project unit type' }), { target: { value: 'unit-1' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Unit number' }), { target: { value: 'A12' } });
    fireEvent.click(screen.getByRole('button', { name: /2. Location/ }));
    expect(screen.getByText('Inherited project address')).toBeVisible();
    expect(screen.queryByLabelText('Gated estate')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save unit' }));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    const payload = submit.mock.calls[0][0];
    expect(payload).not.toHaveProperty('location');
    expect(payload.canonicalFields).not.toHaveProperty('streetAddress');
    expect(payload).toMatchObject({ projectId: 'project-test', canonicalUnitTypeId: 'unit-1' });
  });
  it('previews and submits canonical street details without the legacy location', async () => {
    const submit = vi.fn(async (_payload: PropertyFormPayload) => undefined);
    render(<PropertyForm allowSubmitForReview onSubmit={submit} />);
    await screen.findByRole('textbox', { name: 'Title' });
    fireEvent.change(screen.getByRole('textbox', { name: /^Location/ }), { target: { value: 'Older location format' } });
    fireEvent.click(screen.getByRole('button', { name: /2. Location/ }));
    fireEvent.change(screen.getByLabelText('Gated estate'), { target: { value: 'false' } });
    fireEvent.change(screen.getByLabelText(/Street address/), { target: { value: ' Example Road ' } });
    fireEvent.change(screen.getByLabelText('House number'), { target: { value: ' 12 ' } });
    fireEvent.change(screen.getByLabelText(/Unit or flat number/), { target: { value: 'Flat 3' } });
    expect(screen.getAllByText('Example Road, 12, Flat 3').some(element => !element.closest('[hidden]'))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    const payload = submit.mock.calls[0][0];
    expect(payload.canonicalFields).toMatchObject({ gatedEstate: false, streetAddress: 'Example Road', houseNumber: '12', unitOrFlatNumber: 'Flat 3' });
    expect(payload).not.toHaveProperty('location');
  });

  it('keeps the legacy location when canonical address components are absent', async () => {
    const submit = vi.fn(async (_payload: PropertyFormPayload) => undefined);
    render(<PropertyForm onSubmit={submit} />);
    await screen.findByRole('textbox', { name: 'Title' });
    fireEvent.change(screen.getByRole('textbox', { name: /^Location/ }), { target: { value: 'Lekki, Lagos' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(submit.mock.calls[0][0]).toMatchObject({ location: 'Lekki, Lagos' });
  });
  it('sends canonical map pin names while preserving legacy coordinates', async () => {
    const submit = vi.fn(async (_payload: PropertyFormPayload) => undefined);
    render(<PropertyForm allowSubmitForReview onSubmit={submit} />);
    await screen.findByRole('textbox', { name: 'Title' });
    fireEvent.click(screen.getByRole('button', { name: /2. Location/ }));
    fireEvent.change(screen.getByPlaceholderText('6.45'), { target: { value: '6.45' } });
    fireEvent.change(screen.getByPlaceholderText('3.39'), { target: { value: '3.39' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(submit.mock.calls[0][0]).toMatchObject({ canonicalFields: { projectPin: { latitude: 6.45, longitude: 3.39 } }, coordinates: { lat: 6.45, lng: 3.39 } });
  });
  it('never saves when opening review or receiving an implicit form submission', async () => {
    const submit = vi.fn(async (_payload: PropertyFormPayload) => undefined);
    const { container } = render(<PropertyForm allowSubmitForReview onSubmit={submit} />);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Title' }), { target: { value: 'Draft listing' } });
    fireEvent.click(screen.getByRole('button', { name: /6. Review/ }));
    fireEvent.submit(container.querySelector('form')!);
    expect(screen.getByRole('heading', { name: 'Review your listing' })).toBeVisible();
    expect(submit).not.toHaveBeenCalled();
  });
  it('sends validation errors to the global notification instead of an inline summary', async () => {
    const notify = vi.spyOn(toast, 'error');
    try {
      render(<PropertyForm allowSubmitForReview onSubmit={vi.fn()} />);
      await screen.findByRole('textbox', { name: 'Title' });
      fireEvent.click(screen.getByRole('button', { name: /6. Review/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }));
      await waitFor(() => expect(notify).toHaveBeenCalled());
      expect(screen.queryByText('Please check these details before saving or submitting.')).not.toBeInTheDocument();
    } finally { notify.mockRestore(); }
  });
  it('sends the legacy currency as an uppercase code and the canonical dictionary key separately', async () => {
    const submit = vi.fn(async (_payload: PropertyFormPayload) => undefined);
    render(<PropertyForm allowSubmitForReview onSubmit={submit} />);
    await screen.findByRole('textbox', { name: 'Title' });
    fireEvent.change(screen.getByLabelText('Currency'), { target: { value: 'NGN' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(submit.mock.calls[0][0]).toMatchObject({ currency: 'NGN', canonicalFields: { currency: 'ngn' } });
  });
  it('scrolls to the form when moving between sections', async () => {
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
    const scroll = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scroll });
    try {
      render(<PropertyForm localDraftScope="test-profile" onSubmit={vi.fn()} />);
      await screen.findByRole('textbox', { name: 'Title' });
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      expect(scroll).toHaveBeenLastCalledWith({ block: 'start', behavior: 'instant' });
      fireEvent.click(screen.getByRole('button', { name: 'Back' }));
      expect(scroll).toHaveBeenCalledTimes(2);
    } finally {
      if (original) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', original);
      else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    }
  });

  it('keeps one section visible and restores local progress without submitting', async () => {
    const submit = vi.fn(async (_payload: PropertyFormPayload) => undefined);
    const view = render(<PropertyForm localDraftScope="test-profile" allowSubmitForReview onSubmit={submit} />);
    await screen.findByRole('textbox', { name: 'Title' });
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Sample listing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.queryByRole('textbox', { name: 'Title' })).not.toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2');
    expect(submit).not.toHaveBeenCalled();
    expect(readPropertyWizardDraft('test-profile')?.values.title).toBe('Sample listing');
    view.unmount();
    render(<PropertyForm localDraftScope="test-profile" allowSubmitForReview onSubmit={submit} />);
    expect(await screen.findByRole('progressbar')).toHaveAttribute('aria-valuenow', '2');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Sample listing');
    expect(submit).not.toHaveBeenCalled();
  });

  it('uses the existing server draft submission from any step', async () => {
    const submit = vi.fn(async (_payload: PropertyFormPayload) => undefined);
    render(<PropertyForm localDraftScope="test-profile" allowSubmitForReview onSubmit={submit} />);
    await screen.findByRole('textbox', { name: 'Title' });
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Draft listing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(submit.mock.calls[0][0]).toMatchObject({ title: 'Draft listing', publicationAction: 'save_draft' });
  });

  it('shows loading only on the draft action while saving', async () => {
    let finish!: () => void;
    const submit = vi.fn(() => new Promise<undefined>((resolve) => { finish = () => resolve(undefined); }));
    render(<PropertyForm allowSubmitForReview onSubmit={submit} />);
    await screen.findByRole('textbox', { name: 'Title' });
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Draft listing' } });
    fireEvent.click(screen.getByRole('button', { name: /6. Review/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save as draft' }));
    await screen.findByRole('button', { name: 'Saving…' });
    expect(screen.getByRole('button', { name: 'Submit for review' })).toBeDisabled();
    finish();
    await screen.findByRole('button', { name: 'Save as draft' });
  });

  it('returns to the relevant section when review requirements are missing', async () => {
    const submit = vi.fn(async (_payload: PropertyFormPayload) => undefined);
    render(<PropertyForm localDraftScope="test-profile" allowSubmitForReview onSubmit={submit} />);
    await screen.findByRole('textbox', { name: 'Title' });
    fireEvent.click(screen.getByRole('button', { name: /6. Review/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }));
    await screen.findByRole('textbox', { name: 'Title' });
    expect(submit).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Title' })).toBeVisible();
  });

  it('keeps local drafts scoped to the selected profile', async () => {
    const submit = vi.fn(async (_payload: PropertyFormPayload) => undefined);
    const view = render(<PropertyForm localDraftScope="test-profile" onSubmit={submit} />);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Title' }), { target: { value: 'Private draft' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    view.unmount();
    expect(readPropertyWizardDraft('another-profile')).toBeNull();
    expect(readPropertyWizardDraft('test-profile')?.values.title).toBe('Private draft');
  });

  it('clears local progress and resets the form without saving to the server', async () => {
    const submit = vi.fn<(payload: PropertyFormPayload) => Promise<undefined>>(async () => undefined);
    render(<PropertyForm localDraftScope="test-profile" onSubmit={submit} />);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Title' }), { target: { value: 'Unfinished listing' } });
    await waitFor(() => expect(readPropertyWizardDraft('test-profile')?.values.title).toBe('Unfinished listing'));
    fireEvent.click(screen.getByRole('button', { name: 'Clear local progress' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Unfinished listing');
    fireEvent.click(screen.getByRole('button', { name: 'Clear local progress' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear local progress' }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue(''));
    expect(readPropertyWizardDraft('test-profile')).toBeNull();
    expect(submit).not.toHaveBeenCalled();
  });

});
