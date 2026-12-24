import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import TitleLegalProvenanceForm, { localCheckTimeToUtc, parseLegalProvenancePolicy, validateLegalProvenance } from './TitleLegalProvenanceForm';

const policy = { revision: 2, sources: [{ key: 'registry', label: 'Official registry' }], checks: [{ key: 'match', label: 'Record match' }] };
describe('Legal title provenance', () => {
  it('requires a configured policy with unique options', () => {
    expect(parseLegalProvenancePolicy({ state: 'unconfigured', revision: 0, value: null })).toBeNull();
    expect(parseLegalProvenancePolicy({ state: 'configured', revision: 2, value: policy })).toEqual(policy);
    expect(parseLegalProvenancePolicy({ state: 'configured', revision: 2, value: { ...policy, checks: [...policy.checks, ...policy.checks] } })).toBeNull();
  });
  it('rejects unknown keys, duplicate checks, invalid and future dates and control characters', () => {
    expect(Object.keys(validateLegalProvenance(policy, 'other', ['match', 'match'], '2999-01-01T00:00', 'bad\nref').errors)).toEqual(['sourceKey', 'checkedKeys', 'checkedAt', 'sourceReference']);
    expect(validateLegalProvenance(policy, 'registry', ['match'], '2024-02-31T00:00', 'ref').errors.checkedAt).toBeTruthy();
  });
  it('accepts UTC timestamps with milliseconds and converts local times before validation', () => {
    const utc = '2024-01-02T03:04:05.123Z';
    expect(validateLegalProvenance(policy, 'registry', ['match'], utc, 'ref').value?.checkedAt).toBe(utc);
    expect(localCheckTimeToUtc('2024-01-02T03:04:05.123')).toBe(new Date(2024, 0, 2, 3, 4, 5, 123).toISOString());
    expect(localCheckTimeToUtc('2024-02-31T03:04')).toBe('');
    expect(validateLegalProvenance(policy, 'registry', ['match'], '2999-01-01T00:00Z', 'ref').errors.checkedAt).toMatch(/future/);
  });
  it('requires explicit checks and submits policy keys and UTC time', () => {
    const submit = vi.fn();
    render(<TitleLegalProvenanceForm policy={policy} serverErrors={{}} onSubmit={submit} onCancel={vi.fn()} busy={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm approval' }));
    expect(submit).not.toHaveBeenCalled();
    expect(screen.getByRole('combobox', { name: 'Legal source' })).toHaveFocus();
    expect(screen.getByRole('checkbox', { name: 'Record match' })).not.toBeChecked();
    fireEvent.change(screen.getByRole('combobox', { name: 'Legal source' }), { target: { value: 'registry' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Record match' }));
    fireEvent.change(screen.getByLabelText('Check date and time (local time)'), { target: { value: '2024-01-02T03:04' } });
    fireEvent.change(screen.getByLabelText('Private source reference'), { target: { value: 'Docket 123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm approval' }));
    expect(submit).toHaveBeenCalledWith({ sourceKey: 'registry', checkedKeys: ['match'], checkedAt: new Date(2024, 0, 2, 3, 4).toISOString(), sourceReference: 'Docket 123' }, '');
  });
});
