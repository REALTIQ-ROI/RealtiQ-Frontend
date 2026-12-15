import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../../contexts/AuthContext';
import { useAsync } from '../../hooks/useAsync';
import { escrowService } from '../../services/escrowService';
import type { Escrow } from '../../types/escrow';
import BuyerRefundAccountForm from './BuyerRefundAccountForm';
import SellerPayoutAccountSettings from './SellerPayoutAccountSettings';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../hooks/useAsync', () => ({ useAsync: vi.fn() }));
vi.mock('../../services/escrowService', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../services/escrowService')>();
  return { ...original, escrowService: { ...original.escrowService, saveRefundDetails: vi.fn(), savePayoutAccount: vi.fn() } };
});

const escrow: Escrow = {
  _id: 'e1',
  amount: 75_000_000,
  status: 'refund_pending',
  refundStatus: 'needs_account_details',
  createdAt: '2026-07-25T12:00:00.000Z',
  buyer: { _id: 'b1', name: 'Ada Buyer', email: 'ada@example.com', role: 'buyer' },
};

describe('escrow-owned account forms', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows refund details only to the escrow buyer profile', () => {
    vi.mocked(useAuth).mockReturnValue({ activeProfile: { id: 'buyer-profile', kind: 'buyer' } } as ReturnType<typeof useAuth>);
    const eligibleEscrow = { ...escrow, participants: { buyer: { profileId: 'buyer-profile' } } } as Escrow;
    render(<BuyerRefundAccountForm escrow={eligibleEscrow} onChanged={vi.fn()} />);
    expect(screen.getByLabelText('Account number')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Submit refund account' })).toBeInTheDocument();
  });

  it('loads bank names for seller payout setup and requires verification before saving', async () => {
    const execute = vi.fn().mockResolvedValue(null);
    vi.mocked(useAuth).mockReturnValue({ activeProfile: { id: 'seller-profile' } } as ReturnType<typeof useAuth>);
    vi.mocked(useAsync).mockImplementation((fn) => ({
      data: fn === escrowService.getPayoutBanks ? [{ code: '058', name: 'Guaranty Trust Bank' }] : { configured: false },
      loading: false, error: null, execute,
    }) as ReturnType<typeof useAsync>);
    render(<SellerPayoutAccountSettings />);
    expect(screen.getByRole('heading', { name: 'Enter bank details' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Review and save' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Account number'), '0123456789');
    await userEvent.click(screen.getByRole('combobox', { name: 'Choose your bank' }));
    await userEvent.click(screen.getByRole('option', { name: 'Guaranty Trust Bank' }));
    expect(screen.getByRole('combobox', { name: 'Choose your bank' })).toHaveTextContent('Guaranty Trust Bank');
    expect(screen.queryByLabelText('Bank code')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save payout account' })).not.toBeInTheDocument();
    expect(escrowService.savePayoutAccount).not.toHaveBeenCalled();
    expect(localStorage.getItem('accountNumber')).toBeNull();
  });
});
