import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ROICalculator from './ROICalculator';
import { roiService } from '../../services/roiService';
import { ApiRequestError } from '../../lib/axios';
import { roiAssumptionsFixture } from '../../test/roiFixtures';
import type { Property } from '../../types';

vi.mock('../../services/roiService', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../services/roiService')>(),
  roiService: { getAssumptions: vi.fn(), calculate: vi.fn(), savePropertyScenario: vi.fn() },
}));
vi.mock('./ROIResultsCard', () => ({ default: () => null }));
vi.mock('./BenchmarkCard', () => ({ default: () => null }));

const openCalculator = async (property?: Property) => {
  render(<MemoryRouter><ROICalculator property={property} /></MemoryRouter>);
  await screen.findAllByText('Unavailable');
};
const calculate = () => {
  fireEvent.change(screen.getByLabelText('Property Cost'), { target: { value: '1000000' } });
  fireEvent.change(screen.getByLabelText('Start Month'), { target: { value: '2026-05' } });
  fireEvent.change(screen.getByLabelText('End Month'), { target: { value: '2029-05' } });
  fireEvent.click(screen.getByRole('button', { name: 'Calculate ROI' }));
};

describe('ROI calculator market resolution', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(roiService.getAssumptions).mockResolvedValue(roiAssumptionsFixture());
    vi.mocked(roiService.calculate).mockResolvedValue({ finalProfit: 42 } as never);
    vi.mocked(roiService.savePropertyScenario).mockResolvedValue({ _id: 'scenario' } as never);
  });
  afterEach(cleanup);

  it('keeps null assumptions and cleared overrides blank and delegates resolution to the backend', async () => {
    await openCalculator();
    expect(screen.getByLabelText('Current USD/NGN')).toHaveValue(null);
    expect(screen.getByLabelText('Entry USD/NGN')).toHaveValue(null);
    fireEvent.change(screen.getByLabelText('Inflation'), { target: { value: '7.123456' } });
    fireEvent.change(screen.getByLabelText('Inflation'), { target: { value: '' } });
    calculate();
    await waitFor(() => expect(roiService.calculate).toHaveBeenCalledTimes(1));
    const submitted = JSON.parse(JSON.stringify(vi.mocked(roiService.calculate).mock.calls[0][0]));
    expect(submitted).toEqual({ cost: 1000000, startDate: '2026-05', endDate: '2029-05', targetUsd: 0 });
  });

  it('shows unavailable fields and a route to assumptions without retrying with fake values', async () => {
    vi.mocked(roiService.calculate).mockRejectedValue(new ApiRequestError('Market inputs unavailable.', { status: 503, code: 'FEATURE_ROI_MARKET_DATA_UNAVAILABLE', unavailableInputs: ['usdNgn', 'inflation'] }));
    await openCalculator();
    calculate();
    expect(await screen.findByRole('alert')).toHaveTextContent('USD/NGN, Nigeria inflation');
    expect(screen.getByRole('link', { name: 'review ROI assumptions' })).toHaveAttribute('href', '/dashboard/admin/roi-assumptions');
    expect(screen.getByLabelText('Current USD/NGN')).toHaveValue(null);
    expect(roiService.calculate).toHaveBeenCalledTimes(1);
  });

  it('preserves the property target suggestion using a real server rate without populating overrides', async () => {
    const data = roiAssumptionsFixture();
    data.assumptions.usdNgn = 1250;
    vi.mocked(roiService.getAssumptions).mockResolvedValue(data);
    await openCalculator({ _id: 'prop1', publicReference: 'RTQ-PROP-1', title: 'Property', price: 1000000 } as Property);
    expect(screen.getByLabelText('Target USD')).toHaveValue(800);
    expect(screen.getByLabelText('Current USD/NGN')).toHaveValue(null);
    expect(screen.getByLabelText('Entry USD/NGN')).toHaveValue(null);
  });

  it('renders calculation 422 errors against the returned fields', async () => {
    vi.mocked(roiService.calculate).mockRejectedValue(new ApiRequestError('Invalid rate.', { status: 422, code: 'INPUT_ROI_ASSUMPTIONS_INVALID', invalidFields: ['usdNgn'] }));
    await openCalculator();
    calculate();
    expect(await screen.findByRole('alert')).toHaveTextContent('USD/NGN');
    expect(screen.getByText('Enter a rate greater than zero.')).toBeInTheDocument();
  });

  it('sends explicit overrides to both calculation and property scenario save', async () => {
    const property = { _id: 'prop1', publicReference: 'RTQ-PROP-1', title: 'Property', price: 1000000 } as Property;
    await openCalculator(property);
    fireEvent.change(screen.getByLabelText('Current USD/NGN'), { target: { value: '1234.56789' } });
    fireEvent.change(screen.getByLabelText('Inflation'), { target: { value: '7.123456' } });
    calculate();
    await waitFor(() => expect(roiService.calculate).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'Save ROI Scenario' }));
    await waitFor(() => expect(roiService.savePropertyScenario).toHaveBeenCalled());
    expect(roiService.savePropertyScenario).toHaveBeenCalledWith('RTQ-PROP-1', { source: 'property_detail', inputs: vi.mocked(roiService.calculate).mock.calls[0][0] });
    expect(vi.mocked(roiService.calculate).mock.calls[0][0]).toMatchObject({ usdNgn: 1234.56789, inflation: 7.123456 });
  });

  it('shows scenario market-source failures without confirming a save', async () => {
    vi.mocked(roiService.savePropertyScenario).mockRejectedValue(new ApiRequestError('Source unavailable.', { status: 503, code: 'FEATURE_ROI_MARKET_DATA_UNAVAILABLE', unavailableInputs: ['mpr'] }));
    await openCalculator({ _id: 'prop1', publicReference: 'RTQ-PROP-1', title: 'Property', price: 1000000 } as Property);
    fireEvent.click(screen.getByRole('button', { name: 'Save ROI Scenario' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('CBN Monetary Policy Rate');
    expect(roiService.savePropertyScenario).toHaveBeenCalledTimes(1);
  });
});
