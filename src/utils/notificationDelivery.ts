import type { NotificationDelivery } from '../services/notificationService';

export const notificationDeliveryLabel = (delivery: NotificationDelivery): string => {
  if (delivery.state === 'outcome_unknown') return 'Checking delivery';
  if (delivery.receiptStatus === 'delivered') return 'Delivered';
  if (delivery.receiptStatus === 'failed' || delivery.state === 'failed') return 'Delivery failed';
  if (delivery.state === 'activation_pending') return 'Waiting for this method to become available';
  if (delivery.state === 'disabled') return 'This method is unavailable';
  if (delivery.receiptStatus === 'sent' || delivery.state === 'sent') return 'Accepted by messaging service';
  if (delivery.state === 'retry') return 'Trying again';
  return 'Waiting to send';
};
