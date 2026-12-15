import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import PayoutBankSelector from './PayoutBankSelector';

it('shows bank names, preserves the provider code, and filters by name', async () => {
  const onChange = vi.fn();
  render(<PayoutBankSelector banks={[{ code: '011', name: 'First Bank' }, { code: '058', name: 'Guaranty Trust Bank' }]} value="" onChange={onChange} />);
  expect(screen.queryByRole('searchbox', { name: 'Search banks' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('combobox', { name: 'Choose your bank' }));
  expect(screen.getByRole('option', { name: 'Guaranty Trust Bank' })).toBeInTheDocument();
  await userEvent.type(screen.getByRole('searchbox', { name: 'Search banks' }), 'guaranty');
  expect(screen.queryByRole('option', { name: 'First Bank' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('option', { name: 'Guaranty Trust Bank' }));
  expect(onChange).toHaveBeenCalledWith('058');
  expect(screen.queryByRole('searchbox', { name: 'Search banks' })).not.toBeInTheDocument();
});

it('keeps search inside the open dropdown and supports keyboard selection', async () => {
  const onChange = vi.fn();
  render(<PayoutBankSelector banks={[{ code: '011', name: 'First Bank' }, { code: '058', name: 'Guaranty Trust Bank' }]} value="" onChange={onChange} />);
  const picker = screen.getByRole('combobox', { name: 'Choose your bank' });
  picker.focus();
  await userEvent.keyboard('{ArrowDown}');
  expect(screen.getByRole('searchbox', { name: 'Search banks' })).toHaveFocus();
  await userEvent.keyboard('first{Enter}');
  expect(onChange).toHaveBeenCalledWith('011');
  expect(picker).toHaveFocus();
  await userEvent.click(picker);
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('searchbox', { name: 'Search banks' })).not.toBeInTheDocument();
});
