import type { AllocationStatus, CartCheckoutStatus, CartItemType } from '../types';

export const formatNgn = (value: number) =>
  Number.isFinite(value) ? new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(value) : 'Not available';

export const cartItemTypeLabel = (type: CartItemType) => {
  const labels: Record<CartItemType, string> = {
    title_document_view: 'Title document view',
    proxy_inspection_escrow: 'Proxy inspection',
    property_market_analytics: 'Property market report',
    paid_virtual_tour: 'Paid virtual tour',
  };
  return labels[type];
};

export const checkoutStatusLabel = (status: CartCheckoutStatus | AllocationStatus | string) => ({
  pending: 'Waiting for payment', payment_initialized: 'Payment started', partially_paid: 'Part-paid', reconciliation_required: 'Payment status being checked',
  paid: 'Paid', allocation_processing: 'Services being activated', completed: 'Complete', partially_failed: 'Some services need attention',
  failed: 'Not completed', expired: 'Expired', refunded: 'Refunded', partially_refunded: 'Partly refunded', allocated: 'Active', processing: 'In progress',
}[status] ?? 'Status unavailable');

export const checkoutStatusClasses = (status: CartCheckoutStatus | AllocationStatus | string) => {
  if (['completed', 'allocated', 'paid'].includes(status)) return 'bg-emerald-100 text-emerald-700';
  if (['partially_failed', 'failed', 'partially_paid', 'reconciliation_required'].includes(status)) return 'bg-amber-100 text-amber-800';
  if (['refunded', 'partially_refunded'].includes(status)) return 'bg-slate-100 text-slate-700';
  return 'bg-blue-100 text-blue-700';
};
