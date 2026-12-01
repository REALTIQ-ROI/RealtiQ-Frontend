import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminROIAssumptions from './ROIAssumptions';
import { marketFields, roiService } from '../../../services/roiService';
import { ApiRequestError } from '../../../lib/axios';
import { roiAssumptionsFixture } from '../../../test/roiFixtures';
import { assumptionLabels } from '../../../components/roi/roiAssumptions';

vi.mock('../../../components/layout/AdminLayout', () => ({ default: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('../../../services/roiService', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../services/roiService')>(),
  roiService: { getAssumptions: vi.fn(), createAssumptions: vi.fn() },
}));

const openPage = async () => {
  render(<AdminROIAssumptions />);
  await screen.findByRole('button', { name: 'Save Assumptions' });
};
const input = (field: typeof marketFields[number]) => screen.getByLabelText(`Editable ${assumptionLabels[field]}`);

describe('Admin ROI market assumptions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(roiService.getAssumptions).mockResolvedValue(roiAssumptionsFixture());
  });
  afterEach(cleanup);

  it('loads null active values as blank without saving or inventing market defaults', async () => {
    await openPage();
    for (const field of marketFields) expect(input(field)).toHaveValue(null);
    expect(screen.getByLabelText('Default Alpha')).toHaveValue(15);
    expect(screen.getByLabelText('Default Beta')).toHaveValue(0.25);
    expect(screen.getAllByText(/Source did not provide a reporting period/)).toHaveLength(6);
    expect(screen.getAllByText('Reason: ROI_MARKET_SOURCE_UNAVAILABLE')).toHaveLength(6);
    expect(screen.queryByRole('button', { name: 'Use current source value' })).not.toBeInTheDocument();
    expect(roiService.createAssumptions).not.toHaveBeenCalled();
  });

  it('renders provider, reporting period, freshness, precise units and safe links beside overrides', async () => {
    const data = roiAssumptionsFixture();
    data.assumptions.inflation = 8.12345;
    data.sourcesByField.inflation = 'admin_configured';
    Object.assign(data.marketValues.inflation, {
      label: 'World Bank annual CPI fallback', provider: 'world_bank', status: 'available', value: 9.1234567,
      effectiveAt: '2025', fetchedAt: '2026-11-30T12:00:00.000Z', reasonCode: null,
    });
    Object.assign(data.marketValues.usdNgn, { status: 'available', value: 1234.56789 });
    Object.assign(data.marketValues.mmf, { status: 'stale', value: 11.987654, sourceNote: 'Fund-specific Zenith yield, not a market-wide average.', sourceUrl: 'javascript:alert(1)' });
    vi.mocked(roiService.getAssumptions).mockResolvedValue(data);
    await openPage();
    const inflation = within(screen.getByRole('region', { name: 'Nigeria inflation' }));
    expect(inflation.getByText('8.12345%')).toBeInTheDocument();
    expect(inflation.getByText('Current source value: 9.1234567%')).toBeInTheDocument();
    expect(inflation.getByText('World Bank annual CPI fallback')).toBeInTheDocument();
    expect(inflation.getByText('Provider: world bank')).toBeInTheDocument();
    expect(inflation.getByText('2025')).toHaveAttribute('dateTime', '2025');
    expect(inflation.getByText('2026-11-30T12:00:00.000Z')).toBeInTheDocument();
    expect(inflation.getByRole('link', { name: 'View source' })).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText('Current source value: 1234.56789 NGN per USD')).toBeInTheDocument();
    const stale = within(screen.getByRole('region', { name: 'Zenith Money Market Fund yield' }));
    expect(stale.getByText('Stale — last known value')).toBeInTheDocument();
    expect(stale.getByText('Last known value: 11.987654%')).toBeInTheDocument();
    expect(stale.getByText('Fund-specific Zenith yield, not a market-wide average.')).toBeInTheDocument();
    expect(stale.queryByRole('button')).not.toBeInTheDocument();
    expect(stale.queryByRole('link')).not.toBeInTheDocument();
    fireEvent.click(inflation.getByRole('button', { name: 'Use current source value' }));
    expect(input('inflation')).toHaveValue(9.1234567);
    expect(inflation.getByText('8.12345%')).toBeInTheDocument();
    expect(roiService.createAssumptions).not.toHaveBeenCalled();
  });

  it('omits blank inputs and replaces both form and comparison data with the save DTO', async () => {
    const saved = roiAssumptionsFixture();
    saved.assumptions.inflation = 7.654321;
    saved.marketValues.inflation.label = 'New server comparison';
    saved.marketDataRefreshedAt = '2026-12-01T03:00:00.000Z';
    vi.mocked(roiService.createAssumptions).mockResolvedValue(saved);
    await openPage();
    fireEvent.change(input('inflation'), { target: { value: '6.54321' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Assumptions' }));
    await screen.findByText(/ROI assumptions saved/);
    expect(roiService.createAssumptions).toHaveBeenCalledWith({ inflation: 6.54321, defaultAlpha: 15, defaultBeta: 0.25 });
    expect(input('inflation')).toHaveValue(7.654321);
    expect(screen.getByText('New server comparison')).toBeInTheDocument();
    expect(screen.getByText('2026-12-01T03:00:00.000Z')).toBeInTheDocument();
    expect(roiService.getAssumptions).toHaveBeenCalledTimes(1);
  });

  it.each([
    [422, 'INPUT_ROI_ASSUMPTIONS_INVALID', { invalidFields: ['usdNgn'] }, 'Enter a rate greater than zero.'],
    [503, 'FEATURE_ROI_MARKET_DATA_UNAVAILABLE', { unavailableInputs: ['usdNgn'] }, 'No available market source. Enter an explicit numeric value.'],
  ] as const)('shows %s field errors without losing the draft or confirming a save', async (status, code, details, message) => {
    vi.mocked(roiService.createAssumptions).mockRejectedValue(new ApiRequestError('Cannot save.', { status, code, ...details, invalidFields: 'invalidFields' in details ? [...details.invalidFields] : undefined, unavailableInputs: 'unavailableInputs' in details ? [...details.unavailableInputs] : undefined }));
    await openPage();
    fireEvent.change(input('inflation'), { target: { value: '6.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Assumptions' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('USD/NGN');
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(input('inflation')).toHaveValue(6.5);
    expect(screen.queryByText(/ROI assumptions saved/)).not.toBeInTheDocument();
  });

  it('keeps the prior response and its time during refresh and after a refresh error', async () => {
    await openPage();
    let reject!: (error: Error) => void;
    vi.mocked(roiService.getAssumptions).mockReturnValue(new Promise((_, fail) => { reject = fail; }));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh data' }));
    expect(screen.getByText(/Refreshing; showing the previous response/)).toHaveTextContent('2026-12-01T00:00:00.000Z');
    expect(input('inflation')).toBeDisabled();
    await act(async () => reject(new Error('Refresh failed.')));
    expect(screen.getByRole('alert')).toHaveTextContent('Refresh failed.');
    expect(input('inflation')).toHaveValue(null);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh data' })).toBeEnabled());
  });
});
