import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '../../lib/axios';
import type { ProtectedMediaItem, ProtectedMediaPage } from '../../services/protectedMediaService';
import ProtectedMediaSection from './ProtectedMediaSection';

const mocks = vi.hoisted(() => ({
  auth: { activeProfile: { id: 'seller-1', kind: 'owner', permissions: [] as string[] } as { id: string; kind: string; permissions: string[] } | null, token: 'session-1' as string | null, isLoading: false },
  list: vi.fn(),
  options: vi.fn(),
  requests: vi.fn(),
  cancel: vi.fn(),
}));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => mocks.auth }));
vi.mock('../../hooks/useBoundStepUp', () => ({
  useBoundStepUp: () => ({ cancel: mocks.cancel, challenge: null, busy: false, error: null }),
}));
vi.mock('../../hooks/useCanonicalFieldDictionary', () => ({ useCanonicalFieldDictionary: () => ({ dictionary: null }) }));
vi.mock('../auth/StepUpDialog', () => ({ default: () => null }));
vi.mock('../../services/protectedMediaService', () => ({
  protectedMediaService: { listItems: mocks.list, getAccessOptions: mocks.options, listAccessRequests: mocks.requests },
}));

const item = (id: string, state = 'owner'): ProtectedMediaItem => ({
  id, versionId: 'v1', resourceKind: 'property', resourceId: 'p1', mediaKind: 'propertyFloorPlans',
  title: `Plan ${id}`, capturedAt: '', source: 'seller_provided', mimeType: 'application/pdf',
  fileSizeBytes: 1000, accessLevel: 'Private', freeModels: [], state: 'available', version: 1,
  downloadsAllowed: false, chargeOnRequest: false, access: { state }, createdAt: '', updatedAt: '',
});
const options = {
  levels: [], freeModels: [], buyerPassDurationHours: null, grantDurationHours: null,
  prices: { paidItem: { state: 'unavailable' }, buyerPass: { state: 'unavailable' }, sellerSponsored: { state: 'unavailable' } },
  readiness: { policy: { state: 'unconfigured' } },
};
const page = (items: ProtectedMediaItem[], nextCursor: string | null = null): ProtectedMediaPage<ProtectedMediaItem> => ({ items, nextCursor });
const section = (resourceId = 'p1', sellerMode = true) =>
  <ProtectedMediaSection resourceKind="property" resourceId={resourceId} title="Listing" sellerMode={sellerMode} />;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.activeProfile = { id: 'seller-1', kind: 'owner', permissions: [] };
  mocks.auth.token = 'session-1';
  mocks.options.mockResolvedValue(options);
  mocks.requests.mockResolvedValue({ items: [], nextCursor: null });
});

describe('protected media inventory', () => {
  it('loads the owning profile inventory with an unconfigured policy and renders the returned access state', async () => {
    mocks.list.mockResolvedValue(page([item('one')]));
    render(section());
    expect(await screen.findByText('Plan one')).toBeInTheDocument();
    expect(mocks.list).toHaveBeenCalledWith('property', 'p1', { limit: 25 }, 'seller-1');
    expect(screen.getByText(/Access: Owner/)).toBeInTheDocument();
    expect(screen.getByText(/Access rules: Not set up/)).toBeInTheDocument();
  });

  it('renders staff access from the response', async () => {
    mocks.auth.activeProfile = { id: 'staff-1', kind: 'staff', permissions: [] };
    mocks.list.mockResolvedValue(page([item('staff', 'staff')]));
    render(section('p1', false));
    expect(await screen.findByText(/Access: Staff/)).toBeInTheDocument();
    expect(mocks.list).toHaveBeenCalledWith('property', 'p1', { limit: 25 }, 'staff-1');
  });

  it('shows policy unavailability with manual retry and no automatic retry or empty success', async () => {
    mocks.auth.activeProfile = null;
    mocks.auth.token = null;
    mocks.list.mockRejectedValueOnce(new ApiRequestError('', { status: 503, code: 'FEATURE_POLICY_UNCONFIGURED', requestId: 'req-1' }))
      .mockResolvedValueOnce(page([]));
    render(section('p1', false));
    expect(await screen.findByRole('alert')).toHaveTextContent('access rules are unavailable');
    expect(screen.getByRole('alert')).toHaveTextContent('req-1');
    expect(screen.queryByText(/No protected media is available/)).not.toBeInTheDocument();
    expect(mocks.list).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Retry inventory' }));
    expect(await screen.findByText(/No protected media is available/)).toBeInTheDocument();
    expect(mocks.list).toHaveBeenCalledTimes(2);
  });

  it('ignores late responses after profile and resource changes', async () => {
    let resolveOld!: (value: ProtectedMediaPage<ProtectedMediaItem>) => void;
    mocks.list.mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; }))
      .mockResolvedValueOnce(page([item('new')]));
    const view = render(section());
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(1));
    mocks.auth.activeProfile = { id: 'seller-2', kind: 'owner', permissions: [] };
    view.rerender(section('p2'));
    expect(await screen.findByText('Plan new')).toBeInTheDocument();
    resolveOld(page([item('old')], 'old-cursor'));
    await waitFor(() => expect(screen.queryByText('Plan old')).not.toBeInTheDocument());
    expect(mocks.list).toHaveBeenLastCalledWith('property', 'p2', { limit: 25 }, 'seller-2');
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('follows a cursor even when the page has no visible items', async () => {
    mocks.list.mockResolvedValueOnce(page([], 'opaque/cursor')).mockResolvedValueOnce(page([item('two')]));
    render(section());
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Plan two')).toBeInTheDocument();
    expect(mocks.list).toHaveBeenLastCalledWith('property', 'p1', { limit: 25, after: 'opaque/cursor' }, 'seller-1');
  });
});
