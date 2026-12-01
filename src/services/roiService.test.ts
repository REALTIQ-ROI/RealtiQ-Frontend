import { afterEach, describe, expect, it, vi } from 'vitest';
import api from '../lib/axios';
import { roiService } from './roiService';
import { roiAssumptionsFixture } from '../test/roiFixtures';

const inputs = { cost: 25000000, startDate: '2026-05', endDate: '2029-05', targetUsd: 30000 };

describe('ROI service contract', () => {
  afterEach(() => vi.restoreAllMocks());
  it('returns the full public assumptions DTO, preserving nulls and requesting revalidation', async () => {
    const data = roiAssumptionsFixture();
    const get = vi.spyOn(api, 'get').mockResolvedValue({ data });
    expect(await roiService.getAssumptions()).toEqual(data);
    expect(get).toHaveBeenCalledWith('/roi/assumptions', { skipAuth: true, signal: undefined, headers: { 'Cache-Control': 'no-cache' } });
  });
  it('leaves omitted calculation inputs omitted and calculates without authentication', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { results: { finalProfit: 42 } } });
    expect(await roiService.calculate(inputs)).toEqual({ finalProfit: 42 });
    expect(post).toHaveBeenCalledWith('/roi/calculate', { inputs }, { skipAuth: true });
    expect(JSON.stringify(post.mock.calls[0][1])).not.toMatch(/inflation|usdNgn|entryUsdNgn/);
  });
  it('retains authenticated admin and scenario request handling and scenario unwrapping', async () => {
    const data = roiAssumptionsFixture();
    const post = vi.spyOn(api, 'post').mockResolvedValueOnce({ data, status: 201 }).mockResolvedValueOnce({ data: { scenario: { _id: 'saved' } }, status: 201 });
    expect(await roiService.createAssumptions({ inflation: 12.34567 })).toEqual(data);
    expect(post).toHaveBeenNthCalledWith(1, '/admin/roi/assumptions', { inflation: 12.34567 });
    expect(await roiService.savePropertyScenario('RTQ-PROP-1', { source: 'property_detail', inputs })).toEqual({ _id: 'saved' });
    expect(post).toHaveBeenNthCalledWith(2, '/properties/RTQ-PROP-1/roi/scenarios', { source: 'property_detail', inputs });
  });
  it('does not confirm an admin save for a non-201 response', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({ data: roiAssumptionsFixture(), status: 200 });
    await expect(roiService.createAssumptions({})).rejects.toThrow('did not confirm');
  });
  it('preserves scenario history response formats', async () => {
    vi.spyOn(api, 'get').mockResolvedValueOnce({ data: { scenarios: [{ _id: 'property-scenario' }] } }).mockResolvedValueOnce({ data: { data: [{ _id: 'my-scenario' }] } });
    expect(await roiService.getPropertyScenarios('RTQ-PROP-1')).toEqual([{ _id: 'property-scenario' }]);
    expect(await roiService.getMyScenarios()).toEqual([{ _id: 'my-scenario' }]);
  });
});
