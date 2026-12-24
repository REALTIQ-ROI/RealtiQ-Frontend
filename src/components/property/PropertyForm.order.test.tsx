import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PropertyForm from './PropertyForm';
import { createCanonicalFieldDictionaryFixture } from '../../test/canonicalFieldDictionaryFixture';

vi.mock('../../hooks/useCanonicalFieldDictionary', () => ({
  useCanonicalFieldDictionary: () => ({ dictionary: createCanonicalFieldDictionaryFixture(), loading: false }),
}));
vi.mock('./LocationCascadeFields', () => ({ default: () => <fieldset><legend>Location directory</legend></fieldset> }));
vi.mock('./MediaUploader', () => ({ default: () => null }));
vi.mock('../title/TitleDocumentStaging', () => ({ TitleDocumentStaging: () => null }));
vi.mock('../../services/projectService', () => ({
  projectService: { listMyProjects: async () => ({ projects: [] }), listUnitTypes: async () => ({ unitTypes: [] }) },
}));

afterEach(cleanup);

const expectBefore = (parent: HTMLElement, child: HTMLElement) => {
  expect(parent.compareDocumentPosition(child) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
};

describe('property input order', () => {
  it.each(['create', 'edit'] as const)('places parent fields before dependent fields in %s mode', async (mode) => {
    render(<PropertyForm mode={mode} onSubmit={vi.fn()} />);
    const category = await screen.findByLabelText('Category');
    expectBefore(category, screen.getByLabelText('Property Type'));
    expectBefore(screen.getByLabelText('Currency'), screen.getByLabelText('Asking price'));
    expectBefore(screen.getByLabelText('Price on application'), screen.getByLabelText('Asking price'));
    expectBefore(screen.getByLabelText('Currency'), screen.getByLabelText(/Optional alternate asking price/));
    expectBefore(screen.getByLabelText('Gated estate'), screen.getByText('Location directory'));
    expectBefore(screen.getByLabelText('Listing type'), screen.getByLabelText('Project'));
  });
});
