import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../lib/axios';
import { escrowService } from './escrowService';

vi.mock('../lib/axios', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn() }, ApiRequestError: class extends Error {} }));
const mockedApi = vi.mocked(api);

describe('escrowService', () => {
  beforeEach(() => { sessionStorage.clear(); });
  it('loads provider banks and previews an account with a bound challenge', async () => {
    mockedApi.get.mockResolvedValueOnce({ data: { banks: [{ code: '058', name: 'Guaranty Trust Bank' }] } });
    mockedApi.post.mockResolvedValueOnce({ data: { bankCode: '058', bankName: 'Guaranty Trust Bank', accountName: 'Account Holder', maskedAccountNumber: '******6789' } });
    await expect(escrowService.getPayoutBanks()).resolves.toEqual([{ code: '058', name: 'Guaranty Trust Bank' }]);
    await escrowService.verifyPayoutAccount({ bankCode: '058', accountNumber: '0123456789' }, 'preview-challenge');
    expect(mockedApi.get).toHaveBeenCalledWith('/escrow/payout-account/banks', { headers: { 'Cache-Control': 'no-store' } });
    expect(mockedApi.post).toHaveBeenCalledWith('/escrow/payout-account/verify', { bankCode: '058', accountNumber: '0123456789' }, { headers: { 'X-Step-Up-Challenge': 'preview-challenge' } });
  });
  it('sends default-rule and custom-rule create payloads unchanged', async () => {
    mockedApi.post.mockResolvedValue({ data: { _id: 'e1' } });
    await escrowService.create({ propertyId: 'p1', amount: 50_000_000 });
    expect(mockedApi.post).toHaveBeenCalledWith('/escrow', { propertyId: 'p1', amount: 50_000_000 });
    const rules = [{ type: 'inspection_completed' as const, description: 'Inspect property', required: true, amount: 50_000_000, metadata: {} }];
    await escrowService.create({ propertyId: 'p1', amount: 50_000_000, rules });
    expect(mockedApi.post).toHaveBeenLastCalledWith('/escrow', { propertyId: 'p1', amount: 50_000_000, rules });
    expect(typeof rules[0].amount).toBe('number');
  });
  it('uses every mutation endpoint with the required body', async () => {
    mockedApi.patch.mockResolvedValue({ data: {} }); mockedApi.post.mockResolvedValue({ data: {} });
    await escrowService.satisfyRule('e1', 'r1', 'checked');
    await escrowService.requestRelease('e1', 'ready', 'request-challenge');
    await escrowService.approveRelease('e1', 'approved', 'approve-challenge');
    await escrowService.cancel('e1', 'duplicate', 'cancel-challenge');
    await escrowService.dispute('e1', { reason: 'title issue', evidence: [{ document: 'title' }] }, 'dispute-challenge');
    expect(mockedApi.patch).toHaveBeenCalledWith('/escrow/e1/rules/r1/satisfy', { note: 'checked' });
    expect(mockedApi.post).toHaveBeenCalledWith('/escrow/e1/request-release', { note: 'ready' }, { headers: { 'X-Step-Up-Challenge': 'request-challenge' } });
    expect(mockedApi.patch).toHaveBeenCalledWith('/escrow/e1/approve-release', { note: 'approved' }, { headers: { 'X-Step-Up-Challenge': 'approve-challenge' } });
    expect(mockedApi.patch).toHaveBeenCalledWith('/escrow/e1/cancel', { note: 'duplicate' }, { headers: { 'X-Step-Up-Challenge': 'cancel-challenge' } });
    expect(mockedApi.patch).toHaveBeenCalledWith('/escrow/e1/dispute', { reason: 'title issue', evidence: [{ document: 'title' }] }, { headers: { 'X-Step-Up-Challenge': 'dispute-challenge' } });
  });
  it('preserves milestone create and satisfaction response amounts', async () => {
    const created = {
      _id: 'e1',
      amount: 100_000_000,
      status: 'pending_payment',
      rules: [{ _id: 'r1', sequence: 1, type: 'inspection_completed', description: 'Inspect', required: true, amount: 100_000_000, satisfied: false }],
      milestoneSummary: { configured: true, totalAllocated: 100_000_000, satisfiedAmount: 0, remainingAmount: 100_000_000, milestoneCount: 1, satisfiedMilestoneCount: 0 },
    };
    mockedApi.post.mockResolvedValueOnce({ data: created });
    await expect(escrowService.create({
      propertyId: 'p1',
      amount: 100_000_000,
      rules: [{ type: 'inspection_completed', description: 'Inspect', required: true, amount: 100_000_000 }],
    })).resolves.toEqual(created);

    const satisfied = {
      escrow: { _id: 'e1', status: 'locked', amount: 100_000_000 },
      rule: { ...created.rules[0], satisfied: true },
      missingRules: [],
      milestoneSummary: { ...created.milestoneSummary, satisfiedAmount: 100_000_000, remainingAmount: 0, satisfiedMilestoneCount: 1 },
    };
    mockedApi.patch.mockResolvedValueOnce({ data: satisfied });
    await expect(escrowService.satisfyRule('e1', 'r1')).resolves.toEqual(satisfied);
  });
  it('persists only escrow checkout context when payment is initialized', async () => {
    mockedApi.post.mockResolvedValue({ data: { redirectUrl: 'https://pay.test', reference: 'ref1', paymentId: 'pay1', escrowId: 'e1' } });
    await escrowService.initializePayment('e1', 'challenge1', 'buyer-profile-1');
    expect(mockedApi.post).toHaveBeenCalledWith('/escrow/e1/initialize-payment', {}, { headers: { 'X-Step-Up-Challenge': 'challenge1' } });
    expect(escrowService.getPendingId('buyer-profile-1')).toBe('e1'); expect(escrowService.getPendingReference('buyer-profile-1')).toBe('ref1');
  });
  it('lists and gets role-authorized escrow resources', async () => {
    mockedApi.get.mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({ data: { _id: 'e1' } });
    await escrowService.list(); await escrowService.get('e1');
    expect(mockedApi.get).toHaveBeenNthCalledWith(1, '/escrow', { headers: { 'Cache-Control': 'no-store' } }); expect(mockedApi.get).toHaveBeenNthCalledWith(2, '/escrow/e1', { headers: { 'Cache-Control': 'no-store' } });
  });
  it('normalizes safe escrow projections that return id instead of _id', async () => {
    mockedApi.get.mockResolvedValueOnce({ data: [{ id: 'list-e1', amount: 100, status: 'locked' }] })
      .mockResolvedValueOnce({ data: { id: 'detail-e1', amount: 100, status: 'locked', rules: [] } });

    const [listed] = await escrowService.list();
    const detail = await escrowService.get('detail-e1');

    expect(listed._id).toBe('list-e1');
    expect(detail._id).toBe('detail-e1');
  });
  it('uses all refund endpoints and preserves account numbers as strings', async () => {
    mockedApi.get.mockResolvedValue({ data: { conversation: null, messages: [] } });
    mockedApi.post.mockResolvedValue({ data: {}, status: 202 }); mockedApi.patch.mockResolvedValue({ data: {} });
    await escrowService.requestRefundDetails('e1', ' Please send details ');
    await escrowService.getRefundChat('e1'); await escrowService.sendRefundMessage('e1', ' Hello ');
    await escrowService.saveRefundDetails('e1', { accountNumber: '0123456789', bankName: 'Bank', bankCode: '001' }, 'details-challenge');
    const result = await escrowService.processRefund('e1', 'refund-challenge');
    expect(mockedApi.post).toHaveBeenCalledWith('/escrow/e1/refund-chat/request-details', { message: 'Please send details' });
    expect(mockedApi.get).toHaveBeenCalledWith('/escrow/e1/refund-chat', { headers: { 'Cache-Control': 'no-store' } });
    expect(mockedApi.post).toHaveBeenCalledWith('/escrow/e1/refund-chat/messages', { message: 'Hello' });
    expect(mockedApi.post).toHaveBeenCalledWith('/escrow/e1/refund-account-details', { accountNumber: '0123456789', bankName: 'Bank', bankCode: '001' }, { headers: { 'X-Step-Up-Challenge': 'details-challenge' } });
    expect(mockedApi.post).toHaveBeenCalledWith('/admin/escrows/e1/process-refund', {}, { headers: { 'X-Step-Up-Challenge': 'refund-challenge' } }); expect(result.status).toBe(202);
  });
  it('maps admin dispute list, detail, and four-option resolution routes', async () => {
    mockedApi.get.mockResolvedValue({ data: { items: [], pagination: { page: 2, limit: 20, total: 0, pages: 0 } } });
    mockedApi.patch.mockResolvedValue({ data: { pending: true, reused: true, reconciliationRequired: true }, status: 202 });
    await escrowService.listAdminDisputes({ page: 2, limit: 20, status: 'open', search: 'lekki' });
    await escrowService.getAdminDispute('d1');
    const result = await escrowService.resolveAdminDispute('d1', { action: 'release_seller', reason: 'Milestones complete' }, 'decision-challenge');
    expect(mockedApi.get).toHaveBeenCalledWith('/admin/escrow-disputes', { params: { page: 2, limit: 20, status: 'open', search: 'lekki' }, headers: { 'Cache-Control': 'no-store' } });
    expect(mockedApi.get).toHaveBeenCalledWith('/admin/escrow-disputes/d1', { headers: { 'Cache-Control': 'no-store' } });
    expect(mockedApi.patch).toHaveBeenCalledWith('/admin/escrow-disputes/d1/resolve', { action: 'release_seller', reason: 'Milestones complete' }, { headers: { 'X-Step-Up-Challenge': 'decision-challenge' } });
    expect(result.status).toBe(202);
    expect(result.data).toEqual({ pending: true, reused: true, reconciliationRequired: true });
  });
  it('uses seller-owned payout account routes', async () => {
    mockedApi.get.mockResolvedValue({ data: { configured: false } });
    mockedApi.put.mockResolvedValue({ data: { configured: true, maskedAccountNumber: '******6789' } });
    await escrowService.getPayoutAccount();
    await escrowService.savePayoutAccount({ accountNumber: '0123456789', bankCode: '058', bankName: 'GTBank' }, 'payout-challenge');
    expect(mockedApi.get).toHaveBeenCalledWith('/escrow/payout-account', { headers: { 'Cache-Control': 'no-store' } });
    expect(mockedApi.put).toHaveBeenCalledWith('/escrow/payout-account', { accountNumber: '0123456789', bankCode: '058', bankName: 'GTBank' }, { headers: { 'X-Step-Up-Challenge': 'payout-challenge' } });
  });
});
