import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { CanonicalFieldDictionary } from '../../services/canonicalFieldService';
import PropertyFiltersPanel from './PropertyFiltersPanel';

const dictionary = {
  version: 3,
  categories: [],
  propertyTypes: [],
  fields: [
    { key: 'availability', kind: 'enum', dataType: 'enum', allowedValues: ['Available', 'Under Offer', 'Sold', 'Not released'] },
    { key: 'advertiserType', kind: 'enum', dataType: 'enum', allowedValues: ['Owner', 'Agency', 'Developer'] },
    { key: 'unitFeatures', kind: 'amenity_key_list', dataType: 'amenity_key_list', searchable: true, searchUse: 'public filter', visibility: 'public', allowedValues: ['pool', 'lift'] },
  ],
  catalogues: {
    availabilityValues: [
      { key: 'available', label: 'Available' },
      { key: 'under_offer', label: 'Under Offer' },
      { key: 'sold', label: 'Sold' },
      { key: 'not_released', label: 'Not released' },
    ],
    advertiserTypes: [
      { key: 'owner', label: 'Owner' },
      { key: 'agency', label: 'Agency' },
      { key: 'developer', label: 'Developer' },
    ],
    amenities: [
      { key: 'pool', label: 'Swimming Pool', group: 'Leisure', priority: true },
      { key: 'lift', label: 'Passenger Elevator / Lift', group: 'Interior', priority: false },
    ],
    amenityGroups: [{ label: 'Leisure', entries: [{ key: 'pool', label: 'Swimming Pool', priority: true }, { key: 'lift', label: 'Passenger Elevator / Lift', priority: false }] }],
  },
  configuration: {},
} as unknown as CanonicalFieldDictionary;

vi.mock('../../hooks/useCanonicalFieldDictionary', () => ({
  useCanonicalFieldDictionary: () => ({ dictionary, error: null, refresh: vi.fn() }),
}));

vi.mock('./LocationCascadeFields', () => ({ default: () => <div /> }));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
});

describe('PropertyFiltersPanel dictionary-backed vocabulary', () => {
  it.each(['properties', 'projects'] as const)('keeps only one quick filter open for %s', (entityLabel) => {
    render(<PropertyFiltersPanel entityLabel={entityLabel} onApply={vi.fn()} />);
    const price = screen.getByText('Price ▾').closest('details')!;
    const rooms = screen.getByText('Beds & Baths ▾').closest('details')!;

    fireEvent.click(screen.getByText('Price ▾'));
    expect(price).toHaveAttribute('open');
    fireEvent.click(screen.getByText('Beds & Baths ▾'));
    expect(rooms).toHaveAttribute('open');
    expect(price).not.toHaveAttribute('open');
  });

  it.each(['properties', 'projects'] as const)('searches %s from the existing bar without opening location choices', (entityLabel) => {
    const onApply = vi.fn();
    render(<PropertyFiltersPanel entityLabel={entityLabel} onApply={onApply} />);
    const input = screen.getByRole('searchbox', { name: `Search ${entityLabel}` });
    expect(input.closest('.catalogue-quick-search')).toBeInTheDocument();
    fireEvent.change(input, { target: { value: '  Lekki apartment  ' } });
    fireEvent.submit(input.closest('form')!);
    expect(onApply).toHaveBeenCalledWith({ search: 'Lekki apartment' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('discards draft changes when the drawer is closed', () => {
    const onApply = vi.fn();
    render(<PropertyFiltersPanel onApply={onApply} />);
    fireEvent.click(screen.getByRole('button', { name: /all filters/i }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Keywords' }), { target: { value: 'penthouse' } });
    fireEvent.click(screen.getByRole('button', { name: 'Close filters' }));
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /all filters/i }));
    expect(screen.getByRole('textbox', { name: 'Keywords' })).toHaveValue('');
  });

  it('stages Clear All until the user applies the drawer', () => {
    const onApply = vi.fn();
    render(<PropertyFiltersPanel initialFilters={{ search: 'Ikoyi' }} initialQuery={new URLSearchParams('search=Ikoyi')} onApply={onApply} />);
    fireEvent.click(screen.getByRole('button', { name: /all filters/i }));
    fireEvent.click(screen.getByRole('dialog').querySelector('header button')!);
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Keywords' })).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Show properties' }));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ search: undefined }), true);
  });

  it('sends the public reference under its canonical query key', () => {
    const onApply = vi.fn();
    render(<PropertyFiltersPanel onApply={onApply} />);
    fireEvent.click(screen.getByRole('button', { name: /all filters/i }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Listing reference' }), { target: { value: 'RTQ-PROP-123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show properties' }));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ reference: 'RTQ-PROP-123' }), false);
  });

  it('uses canonical availability and dictionary-backed advertiser values and excludes non-public availability', () => {
    const onApply = vi.fn();
    render(<PropertyFiltersPanel onApply={onApply} />);
    fireEvent.click(screen.getByRole('button', { name: /all filters/i }));

    fireEvent.click(screen.getByText('Provenance & status'));
    const availability = screen.getByRole('combobox', { name: 'Availability scope' });
    expect(Array.from((availability as HTMLSelectElement).options).map((option) => option.textContent)).toEqual([
      'Available only', 'Available and selected statuses', 'Under Offer only', 'Sold only',
    ]);
    expect(screen.queryByRole('option', { name: 'Not released' })).not.toBeInTheDocument();

    const advertiser = screen.getByRole('combobox', { name: 'Listed by' });
    expect(Array.from((advertiser as HTMLSelectElement).options).map((option) => option.textContent)).toEqual([
      'Any advertiser', 'Owner', 'Agency', 'Developer',
    ]);
  });

  it('submits the exact accepted dictionary values for selected filters', () => {
    const onApply = vi.fn();
    render(<PropertyFiltersPanel onApply={onApply} />);
    fireEvent.click(screen.getByRole('button', { name: /all filters/i }));
    fireEvent.click(screen.getByText('Provenance & status'));
    fireEvent.change(screen.getByRole('combobox', { name: 'Availability scope' }), { target: { value: 'under_offer' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Listed by' }), { target: { value: 'Agency' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show properties' }));

    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ status: 'under_offer', advertiserType: 'Agency' }), false);
  });

  it('renders grouped amenity filters from the dictionary and submits every selected feature', () => {
    const onApply = vi.fn();
    render(<PropertyFiltersPanel onApply={onApply} />);
    fireEvent.click(screen.getByRole('button', { name: /all filters/i }));
    fireEvent.click(screen.getByText('Features & amenities'));
    fireEvent.click(screen.getByRole('checkbox', { name: /Swimming Pool/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Passenger Elevator \/ Lift/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Show properties' }));

    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ unitFeatures: ['pool', 'lift'] }), false);
  });
});
