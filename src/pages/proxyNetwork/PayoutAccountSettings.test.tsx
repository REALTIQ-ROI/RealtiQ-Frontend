import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useProxyResource } from '../../features/proxyNetwork/useProxyResource';
import PayoutAccountSettings from './PayoutAccountSettings';

vi.mock('../../components/layout/ProxyInspectorLayout', () => ({
  default: ({ children, title }: { children: React.ReactNode; title: string }) => <main><h1>{title}</h1>{children}</main>,
}));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ activeProfile: { id: 'inspector-profile', kind: 'inspection_partner' } }) }));
vi.mock('../../hooks/useBoundStepUp', () => ({ useBoundStepUp: () => ({ challenge: null, busy: false, error: null, begin: vi.fn(), complete: vi.fn(), cancel: vi.fn(), getError: vi.fn() }) }));
vi.mock('../../features/proxyNetwork/useProxyResource', () => ({ useProxyResource: vi.fn() }));

describe('PayoutAccountSettings', () => {
  beforeEach(() => {
    vi.mocked(useProxyResource).mockImplementation((loader) => ({
      data: String(loader).includes('getPayoutBanks') ? [{ code: '058', name: 'Guaranty Trust Bank' }] : null,
      loading: false, refreshing: false, error: null, status: undefined, reload: vi.fn(),
    }) as ReturnType<typeof useProxyResource>);
  });

  it('shows provider bank names without asking the inspector to type a code', async () => {
    render(<PayoutAccountSettings />);
    expect(screen.queryByRole('searchbox', { name: 'Search banks' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/bank code/i)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: 'Choose your bank' }));
    await userEvent.click(screen.getByRole('option', { name: 'Guaranty Trust Bank' }));
    await userEvent.type(screen.getByLabelText('Account number'), '0123456789');
    expect(screen.getByLabelText('Account number')).toHaveValue('0123456789');
    expect(screen.getByRole('button', { name: 'Verify account' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Save payout account' })).toBeDisabled();
  });

  it('keeps verification unavailable until a bank and ten digits are entered', async () => {
    render(<PayoutAccountSettings />);
    const verify = screen.getByRole('button', { name: 'Verify account' });
    expect(verify).toBeDisabled();
    await userEvent.click(screen.getByRole('combobox', { name: 'Choose your bank' }));
    await userEvent.click(screen.getByRole('option', { name: 'Guaranty Trust Bank' }));
    await userEvent.type(screen.getByLabelText('Account number'), '12345');
    expect(verify).toBeDisabled();
  });
});
