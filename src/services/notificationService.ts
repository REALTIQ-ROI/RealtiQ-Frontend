import api from '../lib/axios';
import type { NotificationCategory, NotificationPreferences, NotificationPreferencePatch, Pagination, RealtiqNotification } from '../types';

export interface RecentPropertiesDigestPayload {
  daysBack: number;
  limit: number;
}

export interface RecentPropertiesDigestResponse {
  message: string;
  recipientCount: number;
  propertyCount: number;
  httpStatus: number;
}

export interface NotificationDelivery {
  id: string;
  channel: 'inApp' | 'email' | 'sms' | 'whatsapp' | 'push';
  state: 'pending' | 'claimed' | 'dispatching' | 'retry' | 'sent' | 'failed' | 'disabled' | 'activation_pending' | 'outcome_unknown';
  attempts: number;
  dueAt: string;
  acceptedAt?: string | null;
  errorCode?: string | null;
  receiptStatus?: 'sent' | 'delivered' | 'failed' | null;
  receiptAt?: string | null;
}

export const notificationService = {
  async list(params: { page?: number; limit?: number; category?: NotificationCategory; read?: boolean } = {}) { const { data } = await api.get<{ notifications: RealtiqNotification[]; pagination: Pagination }>('/notifications', { params }); return data; },
  async unreadCount() { const { data } = await api.get<{ unreadCount: number }>('/notifications/unread-count'); return data.unreadCount; },
  async markRead(id: string) { const { data } = await api.patch<{ notification: RealtiqNotification }>(`/notifications/${id}/read`); return data.notification; },
  async readAll() { const { data } = await api.patch<{ modifiedCount: number; readAt: string }>('/notifications/read-all'); return data; },
  async archive(id: string) { const { data } = await api.delete<{ notification: RealtiqNotification }>(`/notifications/${id}`); return data.notification; },
  async getPreferences() { const { data } = await api.get<{ preferences: NotificationPreferences; mandatoryCategories: string[] }>('/notifications/preferences', { headers: { 'Cache-Control': 'no-store' } }); return data; },
  async updatePreferences(values: NotificationPreferencePatch) { const { data } = await api.patch<{ preferences: NotificationPreferences; mandatoryCategories: string[] }>('/notifications/preferences', values); return data; },
  async deliveries(id: string) { const { data } = await api.get<{ deliveries: NotificationDelivery[] }>(`/notifications/${encodeURIComponent(id)}/deliveries`, { headers: { 'Cache-Control': 'no-store' } }); return data.deliveries; },
  async sendRecentPropertiesDigest(
    payload: RecentPropertiesDigestPayload,
  ): Promise<RecentPropertiesDigestResponse> {
    const { data, status } = await api.post<Omit<RecentPropertiesDigestResponse, 'httpStatus'>>(
      '/notifications/recent-properties/digest',
      payload,
    );
    return { ...data, httpStatus: status };
  },
};
