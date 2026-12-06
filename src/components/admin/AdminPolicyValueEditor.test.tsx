import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import AdminPolicyValueEditor from './AdminPolicyValueEditor';
import { createPolicyDraft, serializePolicyDraft, updatePolicyDraftAtPath } from '../../services/adminPolicyForm';
import { getAdminPolicyMetadata } from '../../services/adminPolicyRegistry';

const metadata = getAdminPolicyMetadata('profile_billing_catalogue');
const currentValue = {
  currency: 'NGN',
  plans: [{
    key: 'starter', label: 'Starter', profileType: 'developer',
    terms: [{ period: 'monthly', amountMinor: 125000 }, { period: 'annual', amountMinor: 1200000 }],
    entitlements: { activeProjects: 1, activeListings: 2, units: 4, includedSeats: 1, promotionCreditsMinor: 50000 },
  }],
  additionalSeat: { label: 'Additional seat', terms: [{ period: 'monthly', amountMinor: 25000 }, { period: 'annual', amountMinor: 240000 }] },
  renewalMethods: ['saved_card'],
};

const EditorHarness = () => {
  const [value, setValue] = useState(() => createPolicyDraft(metadata.fields, currentValue));
  const serialized = serializePolicyDraft('profile_billing_catalogue', metadata.fields, value);
  return <>
    <AdminPolicyValueEditor fields={metadata.fields} value={value} onChange={(path, next) => {
      setValue((current) => updatePolicyDraftAtPath(current, path, next) as Record<string, unknown>);
    }} />
    <output data-testid="serialized-policy">{JSON.stringify(serialized.value)}</output>
  </>;
};

describe('AdminPolicyValueEditor currency inputs', () => {
  it('shows saved price in naira and submits the edited amount as minor units', () => {
    render(<EditorHarness />);
    const price = screen.getAllByRole('textbox', { name: /price in naira/i })[0];
    expect(price).toHaveValue('1250');

    fireEvent.change(price, { target: { value: '1350' } });
    expect(screen.getByTestId('serialized-policy')).toHaveTextContent('"amountMinor":135000');
  });

  it('renders financial policy effective dates as local date-time inputs and stores UTC timestamps', () => {
    const field = getAdminPolicyMetadata('financial_execution_controls').fields.find((item) => item.key === 'effectiveFrom')!;
    const onChange = vi.fn();
    render(<AdminPolicyValueEditor fields={[field]} value={{ effectiveFrom: '2026-12-06T10:00:00.000Z' }} onChange={onChange} />);

    const input = screen.getByLabelText('Effective from');
    expect(input).toHaveAttribute('type', 'datetime-local');
    fireEvent.change(input, { target: { value: '2026-12-06T15:30' } });
    expect(onChange).toHaveBeenCalledWith(['effectiveFrom'], new Date('2026-12-06T15:30').toISOString());
    expect(getAdminPolicyMetadata('title_verification_state_bands').fields.find((item) => item.key === 'effectiveFrom')?.inputType).toBe('datetime-local');
  });

  it('lets an administrator search by state name while storing the selected exact gazetteer ID', async () => {
    const statesField = getAdminPolicyMetadata('title_verification_state_bands').fields.find((item) => item.key === 'states')!;
    const stateField = statesField.item!.fields!.find((item) => item.key === 'stateId')!;
    const onChange = vi.fn();
    const stateId = '0123456789abcdef01234567';
    render(<AdminPolicyValueEditor
      fields={[stateField]}
      value={{ stateId: '' }}
      onChange={onChange}
      fieldOptions={{ stateId: [{ value: stateId, label: 'Example test state' }] }}
    />);

    const selector = screen.getByRole('combobox', { name: 'State name' });
    expect(selector).toHaveAttribute('type', 'search');
    expect(selector).toHaveAttribute('aria-autocomplete', 'list');
    await userEvent.type(selector, 'example');
    await userEvent.click(screen.getByRole('option', { name: 'Example test state' }));
    expect(onChange).toHaveBeenLastCalledWith(['stateId'], stateId);
    expect(screen.getByRole('combobox', { name: 'State name' })).toHaveValue('Example test state');
    expect(screen.queryByDisplayValue(stateId)).not.toBeInTheDocument();
  });

  it('disables the state selector when no approved choices are supplied', () => {
    const statesField = getAdminPolicyMetadata('title_verification_state_bands').fields.find((item) => item.key === 'states')!;
    const stateField = statesField.item!.fields!.find((item) => item.key === 'stateId')!;
    render(<AdminPolicyValueEditor fields={[stateField]} value={{ stateId: '' }} onChange={vi.fn()} fieldOptions={{ stateId: [] }} />);

    expect(screen.getByRole('combobox', { name: 'State name' })).toBeDisabled();
    expect(screen.getByPlaceholderText('Approved state choices are unavailable')).toBeInTheDocument();
  });
});
