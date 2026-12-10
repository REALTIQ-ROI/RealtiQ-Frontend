import { describe, expect, it } from 'vitest';
import { notificationDeliveryLabel } from './notificationDelivery';
import type { NotificationDelivery } from '../services/notificationService';

const delivery = (state: NotificationDelivery['state'], receiptStatus: NotificationDelivery['receiptStatus'] = null): NotificationDelivery => ({
  id: 'delivery-1', channel: 'whatsapp', state, attempts: 1, dueAt: '2026-12-10T12:00:00.000Z', receiptStatus,
});

describe('notification delivery labels', () => {
  it('distinguishes service acceptance from confirmed delivery', () => {
    expect(notificationDeliveryLabel(delivery('sent', 'sent'))).toBe('Accepted by messaging service');
    expect(notificationDeliveryLabel(delivery('sent', 'delivered'))).toBe('Delivered');
  });
  it('keeps unknown and failed outcomes distinct', () => {
    expect(notificationDeliveryLabel(delivery('outcome_unknown'))).toBe('Checking delivery');
    expect(notificationDeliveryLabel(delivery('failed', 'failed'))).toBe('Delivery failed');
  });
});
