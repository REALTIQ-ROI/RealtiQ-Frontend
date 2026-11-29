import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../lib/axios';
import { dataRetentionSuggestionService } from './dataRetentionSuggestionService';

vi.mock('../lib/axios', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

describe('data-retention suggestion API contract', () => {
  beforeEach(() => vi.clearAllMocks());

  it('loads queue pages with the opaque cursor and private no-store headers', async () => {
    const response = { suggestions: [], nextCursor: 'opaque-cursor' };
    vi.mocked(api.get).mockResolvedValueOnce({ data: response } as never);

    await expect(dataRetentionSuggestionService.list({ limit: 25, before: 'opaque-cursor' })).resolves.toEqual(response);
    expect(api.get).toHaveBeenCalledWith('/admin/data-retention-suggestions', {
      params: { limit: 25, before: 'opaque-cursor' },
      headers: { 'Cache-Control': 'no-store', Pragma: 'no-cache' },
    });
  });

  it('loads paginated detail without putting record data in the URL', async () => {
    const response = { suggestion: {}, records: [], nextCursor: null };
    vi.mocked(api.get).mockResolvedValueOnce({ data: response } as never);

    await expect(dataRetentionSuggestionService.detail('suggestion/id', { limit: 100, before: 'record-cursor' })).resolves.toEqual(response);
    expect(api.get).toHaveBeenCalledWith('/admin/data-retention-suggestions/suggestion%2Fid', {
      params: { limit: 100, before: 'record-cursor' },
      headers: { 'Cache-Control': 'no-store', Pragma: 'no-cache' },
    });
  });

  it('submits the exact versioned decision with the one-use step-up challenge', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ data: { state: 'queued' } } as never);
    const body = { expectedVersion: 4, decision: 'delete' as const };

    await dataRetentionSuggestionService.decide('suggestion-1', body, 'challenge-1');

    expect(api.post).toHaveBeenCalledWith('/admin/data-retention-suggestions/suggestion-1/decision', body, {
      headers: { 'X-Step-Up-Challenge': 'challenge-1', 'Cache-Control': 'no-store' },
    });
  });
});
