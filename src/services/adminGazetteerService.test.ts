import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../lib/axios';
import { adminGazetteerService, splitGazetteerEntries } from './adminGazetteerService';

vi.mock('../lib/axios', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

describe('admin gazetteer service', () => {
  beforeEach(() => vi.clearAllMocks());

  it('uses no-store reads for the active dataset and its state choices', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: {} });
    await adminGazetteerService.getStatus();
    await adminGazetteerService.getStates();
    await adminGazetteerService.getRevisions({ limit: 25, before: 'revision-cursor' });

    expect(api.get).toHaveBeenNthCalledWith(1, '/admin/gazetteer/status', { headers: { 'Cache-Control': 'no-store' } });
    expect(api.get).toHaveBeenNthCalledWith(2, '/admin/gazetteer/states', { headers: { 'Cache-Control': 'no-store' } });
    expect(api.get).toHaveBeenNthCalledWith(3, '/admin/gazetteer/revisions', {
      headers: { 'Cache-Control': 'no-store' }, params: { limit: 25, before: 'revision-cursor' },
    });
  });

  it('loads the complete Nigeria candidate privately and without caching it', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: {} });
    await adminGazetteerService.getNigeriaBaseline();
    expect(api.get).toHaveBeenCalledWith('/admin/gazetteer/nigeria-baseline', {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  });

  it('splits the 811 candidate rows into eight 100-row batches and one 11-row batch without reordering', () => {
    const entries = Array.from({ length: 811 }, (_, index) => ({
      externalId: `source-entry-${index}`,
      level: index < 37 ? 'state' as const : 'lga' as const,
      name: `Candidate ${index}`,
      parentExternalId: index < 37 ? null : 'realtiq:ng:state:test',
    }));
    const batches = splitGazetteerEntries(entries);
    expect(batches).toHaveLength(9);
    expect(batches.map((batch) => batch.length)).toEqual([100, 100, 100, 100, 100, 100, 100, 100, 11]);
    expect(batches.flat()).toEqual(entries);
  });

  it('sends the exact prepared source, full entries, and approval bodies with their one-use challenge headers', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: {} });
    const entries = [{ externalId: 'realtiq:ng:state:example', level: 'state' as const, name: 'Example', parentExternalId: null }];
    const prepareBody = {
      sourceKind: 'official_dataset', sourceReference: 'Approved source URL', reason: 'Prepare this candidate for review.',
      expectedRevision: 0, operationKey: 'nigeria-location-prepare-001',
    };
    const entriesBody = { operationKey: 'nigeria-location-entries-001', entries };
    const decisionBody = { decision: 'approved' as const, reason: 'Reviewed the complete Nigeria location dataset.' };

    await adminGazetteerService.prepareRevision(prepareBody, 'challenge-prepare');
    await adminGazetteerService.addEntries('gazetteer-revision', entriesBody, 'challenge-entries');
    await adminGazetteerService.decideRevision('gazetteer-revision', decisionBody, 'challenge-decision');

    expect(api.post).toHaveBeenNthCalledWith(1, '/admin/gazetteer/revisions', prepareBody, { headers: { 'X-Step-Up-Challenge': 'challenge-prepare' } });
    expect(api.post).toHaveBeenNthCalledWith(2, '/admin/gazetteer/revisions/gazetteer-revision/entries', entriesBody, { headers: { 'X-Step-Up-Challenge': 'challenge-entries' } });
    expect(api.post).toHaveBeenNthCalledWith(3, '/admin/gazetteer/revisions/gazetteer-revision/decision', decisionBody, { headers: { 'X-Step-Up-Challenge': 'challenge-decision' } });
  });
});
