import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import PortalShell from '../../components/phase2/PortalShell';
import NotificationDetailsDialog from '../../components/notifications/NotificationDetailsDialog';
import { useAuth } from '../../contexts/AuthContext';
import { useRealtime } from '../../contexts/RealtimeContext';
import { notificationService, type NotificationDelivery } from '../../services/notificationService';
import type { NotificationCategory, NotificationPreferencePatch, NotificationPreferenceValues, PreferenceKey, RealtiqNotification } from '../../types';
import { notificationDeliveryLabel } from '../../utils/notificationDelivery';
import { isDisplayableNotification, safeNotificationRoute } from '../../utils/notificationVisibility';

const editable: Array<{ key: PreferenceKey; label: string; description: string; icon: string }> = [
  { key: 'messages', label: 'Messages', description: 'New conversations, replies and status changes', icon: 'forum' },
  { key: 'inquiries', label: 'Inquiries', description: 'Updates about property inquiries', icon: 'contact_support' },
  { key: 'viewings', label: 'Viewings', description: 'Viewing requests and appointments', icon: 'calendar_month' },
  { key: 'offers', label: 'Offers', description: 'Offers and sale discussions', icon: 'handshake' },
  { key: 'savedSearches', label: 'Saved searches', description: 'New listings matching your saved criteria', icon: 'manage_search' },
  { key: 'listingChanges', label: 'Listing changes', description: 'Price, availability and property updates', icon: 'home_work' },
  { key: 'escrow', label: 'Escrow', description: 'Updates about held funds', icon: 'account_balance' },
  { key: 'documents', label: 'Documents', description: 'Document requests and responses', icon: 'description' },
  { key: 'jobs', label: 'Partner jobs', description: 'Service job activity', icon: 'work' },
  { key: 'mandates', label: 'Mandates', description: 'Mandate activity', icon: 'assignment' },
  { key: 'promotions', label: 'Promotions', description: 'Promotion updates', icon: 'campaign' },
  { key: 'posts', label: 'Posts', description: 'Community post updates', icon: 'article' },
  { key: 'followedUpdates', label: 'Followed updates', description: 'Updates from profiles you follow', icon: 'notifications_active' },
  { key: 'follows', label: 'Follows', description: 'Follow activity', icon: 'person_add' },
  { key: 'newFollowers', label: 'New followers', description: 'People following your profile', icon: 'group_add' },
  { key: 'postInteractions', label: 'Post interactions', description: 'Responses to your posts', icon: 'forum' },
  { key: 'reportOutcomes', label: 'Report outcomes', description: 'Updates about reports you submitted', icon: 'fact_check' },
  { key: 'marketplace', label: 'Marketplace', description: 'Important marketplace activity', icon: 'storefront' },
  { key: 'comparisonUpdates', label: 'Compare updates', description: 'Updates about listings you compare', icon: 'compare_arrows' },
];
const preferenceChannels = [
  { key: 'inApp', label: 'In app' },
  { key: 'email', label: 'Email' },
  { key: 'sms', label: 'SMS' },
  { key: 'whatsapp', label: 'WhatsApp' },
  { key: 'push', label: 'Push' },
] as const;
const categoryMeta: Record<NotificationCategory, { label: string; icon: string; tone: string }> = {
  messages: { label: 'Messages', icon: 'forum', tone: 'bg-blue-50 text-blue-700' },
  saved_searches: { label: 'Saved search', icon: 'manage_search', tone: 'bg-violet-50 text-violet-700' },
  listing_changes: { label: 'Listing update', icon: 'home_work', tone: 'bg-amber-50 text-amber-700' },
  inquiries: { label: 'Inquiry', icon: 'contact_support', tone: 'bg-cyan-50 text-cyan-700' },
  marketplace: { label: 'Marketplace', icon: 'storefront', tone: 'bg-emerald-50 text-emerald-700' },
  followed_updates: { label: 'Followed updates', icon: 'notifications_active', tone: 'bg-indigo-50 text-indigo-700' },
  security: { label: 'Security', icon: 'shield', tone: 'bg-red-50 text-red-700' },
  payments: { label: 'Payment', icon: 'payments', tone: 'bg-teal-50 text-teal-700' },
  legal: { label: 'Legal', icon: 'gavel', tone: 'bg-slate-100 text-slate-700' },
};
const NotificationsContent = () => {
  const realtime = useRealtime();
  const refreshNotifications = realtime.refreshNotifications;
  const navigate = useNavigate();
  const [prefs, setPrefs] = useState<NotificationPreferenceValues | null>(null);
  const [savedPrefs, setSavedPrefs] = useState<NotificationPreferenceValues | null>(null);
  const [mandatory, setMandatory] = useState<string[]>([]);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [category, setCategory] = useState<NotificationCategory | 'all'>('all');
  const [saving, setSaving] = useState(false);
  const [preferencesLoading, setPreferencesLoading] = useState(true);
  const [markingAll, setMarkingAll] = useState(false);
  const [error, setError] = useState('');
  const [deliveryFor, setDeliveryFor] = useState<string | null>(null);
  const [deliveries, setDeliveries] = useState<NotificationDelivery[] | null>(null);
  const [deliveryLoading, setDeliveryLoading] = useState(false);
  const [deliveryError, setDeliveryError] = useState('');
  const [detailNotification, setDetailNotification] = useState<RealtiqNotification | null>(null);
  const deliveryRequestRef = useRef(0);
  const loadPreferences = useCallback(async () => {
    setPreferencesLoading(true);
    setError('');
    try {
      const data = await notificationService.getPreferences();
      setPrefs(data.preferences.categories);
      setSavedPrefs(data.preferences.categories);
      setMandatory(data.mandatoryCategories);
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : 'Unable to load notification preferences.');
    } finally {
      setPreferencesLoading(false);
    }
  }, []);
  useEffect(() => { void loadPreferences(); }, [loadPreferences]);
  const filterKey = `${filter}:${category}`;
  const previousFilterKey = useRef(filterKey);
  useEffect(() => {
    if (previousFilterKey.current === filterKey) return;
    previousFilterKey.current = filterKey;
    void refreshNotifications({
      ...(filter === 'unread' ? { read: false } : {}),
      ...(category === 'all' ? {} : { category }),
    });
  }, [filter, category, filterKey, refreshNotifications]);
  const visibleNotifications = useMemo(
    () => realtime.notifications.filter(isDisplayableNotification),
    [realtime.notifications],
  );
  const markAllRead = async () => {
    if (markingAll || !realtime.notificationUnread) return;
    setMarkingAll(true);
    try { await notificationService.readAll(); await realtime.refreshNotifications(); toast.success('All notifications marked as read.'); }
    catch (nextError) { setError(nextError instanceof Error ? nextError.message : 'Unable to mark notifications as read.'); }
    finally { setMarkingAll(false); }
  };
  const savePreferences = async () => {
    if (!prefs || !savedPrefs || saving) return;
    const changes: NotificationPreferencePatch = {};
    for (const { key } of editable) {
      const current = prefs[key];
      const saved = savedPrefs[key];
      if (!current || !saved) continue;
      for (const { key: channel } of preferenceChannels) {
        if (typeof current[channel] === 'boolean' && current[channel] !== saved[channel]) {
          changes[key] ??= {};
          changes[key]![channel] = current[channel];
        }
      }
    }
    if (!Object.keys(changes).length) { toast.info('No preference changes to save.'); return; }
    setSaving(true);
    setError('');
    try {
      const data = await notificationService.updatePreferences(changes);
      setPrefs(data.preferences.categories);
      setSavedPrefs(data.preferences.categories);
      setMandatory(data.mandatoryCategories);
      toast.success('Preferences saved.');
    } catch (nextError) { setError(nextError instanceof Error ? nextError.message : 'Unable to save notification preferences.'); }
    finally { setSaving(false); }
  };
  const loadDeliveries = async (id: string, force = false) => {
    const request = ++deliveryRequestRef.current;
    if (deliveryFor === id && !force) { setDeliveryFor(null); setDeliveries(null); return; }
    setDeliveryFor(id);
    setDeliveries(null);
    setDeliveryError('');
    setDeliveryLoading(true);
    try { const result = await notificationService.deliveries(id); if (request === deliveryRequestRef.current) setDeliveries(result); }
    catch (raw) { if (request === deliveryRequestRef.current) setDeliveryError(raw instanceof Error ? raw.message : 'Unable to load delivery status.'); }
    finally { if (request === deliveryRequestRef.current) setDeliveryLoading(false); }
  };
  const openNotification = (item: RealtiqNotification) => {
    const route = safeNotificationRoute(item);
    if (route) navigate(route);
    else setDetailNotification(item);
    if (!item.readAt) {
      void notificationService.markRead(item.id)
        .then(() => realtime.refreshNotifications())
        .catch(() => toast.error('Could not mark this notification as read.'));
    }
  };

  const renderDelivery = (id: string) => deliveryFor === id ? <div className='mt-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-700'>
    {deliveryLoading ? <p role='status'>Checking delivery…</p> : deliveryError ? <p role='alert'>{deliveryError} <button type='button' className='font-semibold underline' onClick={() => void loadDeliveries(id, true)}>Try again</button></p> : deliveries?.length ? <ul className='space-y-2'>{deliveries.map((delivery) => <li key={delivery.id}><strong className='capitalize'>{delivery.channel === 'inApp' ? 'In app' : delivery.channel}:</strong> {notificationDeliveryLabel(delivery)}{delivery.receiptAt ? ` · ${new Date(delivery.receiptAt).toLocaleString()}` : ''}</li>)}</ul> : <p>No delivery updates are available yet.</p>}
  </div> : null;

  return <PortalShell>
    <main className='mx-auto max-w-6xl p-4 md:p-8'>
      <header className='mb-7 overflow-hidden rounded-2xl bg-primary px-5 py-6 text-white shadow-[0_18px_45px_rgba(23,61,50,0.2)] sm:px-7'>
        <div className='flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between'>
          <div><p className='mb-1 text-xs font-bold uppercase tracking-[0.18em] text-emerald-200'>Activity centre</p><h1 className='text-3xl font-black tracking-tight'>Notifications</h1><p className='mt-1 max-w-xl text-sm text-emerald-50/80'>Updates about messages, properties, inquiries, payments and account activity.</p></div>
          <div className='flex items-center gap-3'><div className='rounded-xl bg-white/10 px-4 py-3 text-center ring-1 ring-white/15'><span className='block text-2xl font-black'>{realtime.notificationUnread}</span><span className='text-[11px] font-bold uppercase tracking-wider text-emerald-100'>Unread</span></div><button className='h-11 rounded-xl bg-white px-4 text-sm font-bold text-primary shadow-sm transition hover:bg-emerald-50 disabled:opacity-50' disabled={!realtime.notificationUnread || markingAll} onClick={() => void markAllRead()}>{markingAll ? 'Marking…' : 'Mark all read'}</button></div>
        </div>
      </header>

      {error && <div role='alert' className='mb-5 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800'><span className='material-symbols-outlined text-lg'>error</span><span className='flex-1'>{error}</span><button aria-label='Dismiss error' onClick={() => setError('')}>×</button></div>}

      <div className='grid gap-7 lg:grid-cols-[minmax(0,1fr)_360px]'>
        <section aria-labelledby='notification-list-title'>
          <div className='mb-4 flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-end'><div><h2 id='notification-list-title' className='text-xl font-black text-slate-950'>Recent activity</h2><p className='text-sm text-slate-500'>Your latest account updates</p></div><div className='flex flex-wrap items-center gap-2'><label className='sr-only' htmlFor='notification-category'>Filter by category</label><select id='notification-category' className='h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold' value={category} onChange={(event) => setCategory(event.target.value as NotificationCategory | 'all')}><option value='all'>All categories</option>{Object.entries(categoryMeta).map(([value, meta]) => <option key={value} value={value}>{meta.label}</option>)}</select><div className='inline-flex rounded-xl bg-slate-100 p-1' aria-label='Notification filters'>{(['all','unread'] as const).map((value) => <button key={value} className={`rounded-lg px-3 py-1.5 text-sm font-bold capitalize transition ${filter === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`} aria-pressed={filter === value} onClick={() => setFilter(value)}>{value}</button>)}</div></div></div>
          {realtime.notificationError ? <p role='alert' className='mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-800'>{realtime.notificationError} <button className='ml-2 font-bold underline' onClick={() => void realtime.refreshNotifications()}>Retry</button></p> : null}
          {realtime.notificationsLoading && !visibleNotifications.length ? <p role='status' className='mb-3 text-sm text-slate-500'>Loading notifications…</p> : null}
          <div className='space-y-3' aria-label='Notification centre'>
            {visibleNotifications.length === 0 && !realtime.notificationsLoading && !realtime.notificationError ? <div className='grid min-h-64 place-items-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center'><div><span className='material-symbols-outlined mb-3 text-5xl text-slate-300'>{filter === 'unread' ? 'done_all' : 'notifications_none'}</span><h3 className='font-bold text-slate-800'>{filter === 'unread' ? 'You are all caught up' : 'No notifications yet'}</h3><p className='mt-1 text-sm text-slate-500'>{filter === 'unread' ? 'There are no unread notifications in this category.' : 'New account activity will appear here.'}</p></div></div> : visibleNotifications.map((item) => {
              const meta = categoryMeta[item.category] ?? { label: 'Verification', icon: 'verified_user', tone: 'text-indigo-700 bg-indigo-50' };
              return <article key={item.id} onClick={(event) => {
                if (!(event.target as HTMLElement).closest('button, a, [role="alert"]')) openNotification(item);
              }} className={`group relative cursor-pointer overflow-hidden rounded-2xl border bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${item.readAt ? 'border-slate-200' : 'border-emerald-200'}`}>
                {!item.readAt && <span className='absolute left-0 top-0 h-full w-1 bg-emerald-600' />}
                <div className='flex gap-4'><span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${meta.tone}`}><span className='material-symbols-outlined' aria-hidden='true'>{meta.icon}</span></span><button className='min-w-0 flex-1 text-left' onClick={() => void openNotification(item)}><span className='flex flex-wrap items-center gap-2'><span className='font-extrabold text-slate-950'>{item.title}</span>{!item.readAt && <span className='rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-emerald-700'>New</span>}</span><span className='mt-1 block text-sm leading-6 text-slate-600'>{item.body}</span><span className='mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-400'><span className='font-semibold text-slate-500'>{meta.label}</span><span>·</span><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time>{<><span>·</span><span className='font-bold text-primary'>View details</span></>}</span></button><button className='grid h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-400 opacity-100 transition hover:bg-slate-100 hover:text-red-700 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100' aria-label={`Archive ${item.title}`} onClick={() => void notificationService.archive(item.id).then(realtime.refreshNotifications).catch((nextError: Error) => setError(nextError.message))}><span className='material-symbols-outlined text-xl'>archive</span></button></div>
                <button type='button' className='mt-3 text-xs font-semibold text-primary underline' aria-expanded={deliveryFor === item.id} onClick={() => void loadDeliveries(item.id)}>{deliveryFor === item.id ? 'Hide delivery status' : 'Check delivery status'}</button>
                {renderDelivery(item.id)}
              </article>;
            })}
          </div>
          {realtime.notificationPagination && realtime.notificationPagination.page < realtime.notificationPagination.pages ? <button type='button' className='mt-4 h-10 rounded-lg border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700 disabled:opacity-50' disabled={realtime.notificationsLoadingMore} onClick={() => void realtime.loadMoreNotifications()}>{realtime.notificationsLoadingMore ? 'Loading…' : 'Load more notifications'}</button> : null}
        </section>

        <aside className='h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:sticky lg:top-6'>
          <div className='mb-5'><span className='grid h-10 w-10 place-items-center rounded-xl bg-slate-100 text-slate-700'><span className='material-symbols-outlined'>tune</span></span><h2 className='mt-3 text-xl font-black text-slate-950'>Delivery preferences</h2><p className='mt-1 text-sm leading-6 text-slate-500'>Choose where optional updates reach you.</p></div>
          {prefs ? <form onSubmit={(event) => { event.preventDefault(); void savePreferences(); }}>
            <div className='max-h-[55vh] divide-y divide-slate-100 overflow-y-auto pr-1'>{editable.filter(({ key }) => Boolean(prefs[key]) && !mandatory.includes(key)).map(({ key, label, description, icon }) => <details key={key} className='py-3 first:pt-0'><summary className='flex cursor-pointer items-center gap-2 font-bold text-slate-800'><span className='material-symbols-outlined text-lg text-slate-500'>{icon}</span>{label}</summary><p className='mb-3 mt-1 text-xs leading-5 text-slate-500'>{description}</p><fieldset><legend className='sr-only'>{label} delivery methods</legend><div className='flex flex-wrap gap-x-4 gap-y-2'>{preferenceChannels.map(({ key: channel, label: channelLabel }) => <label key={channel} className='flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-600'><input className='h-4 w-4 accent-primary' aria-label={`${label} ${channelLabel}`} type='checkbox' checked={Boolean(prefs[key]?.[channel])} onChange={(event) => setPrefs({ ...prefs, [key]: { ...prefs[key]!, [channel]: event.target.checked } })} />{channelLabel}</label>)}</div></fieldset></details>)}</div>
            <button className='mt-2 h-11 w-full rounded-xl bg-primary font-bold text-white shadow-sm transition hover:brightness-110 disabled:opacity-50' disabled={saving}>{saving ? 'Saving…' : 'Save preferences'}</button>
          </form> : preferencesLoading ? <div role='status' className='space-y-3' aria-label='Loading notification preferences'>{[1,2,3].map((item) => <div key={item} className='h-20 animate-pulse rounded-xl bg-slate-100' />)}</div> : <div role='alert' className='rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800'>Preferences could not be loaded. <button type='button' className='ml-1 font-bold underline' onClick={() => void loadPreferences()}>Retry</button></div>}
          <div className='mt-5 rounded-xl border border-amber-200 bg-amber-50 p-3'><div className='flex gap-2'><span className='material-symbols-outlined text-lg text-amber-700'>verified_user</span><div><p className='text-sm font-bold text-amber-900'>Delivery settings</p><p className='mt-1 text-xs leading-5 text-amber-800'>Security, payment and legal notices cannot be disabled. SMS, WhatsApp, push and email updates are sent only when the service is available and your contact details are current.</p>{mandatory.length > 0 && <p className='mt-1 text-[11px] font-semibold uppercase tracking-wide text-amber-700'>{mandatory.join(' · ')}</p>}</div></div></div>
        </aside>
      </div>
      {detailNotification ? <NotificationDetailsDialog notification={detailNotification} onClose={() => setDetailNotification(null)}>
        <button type="button" className="text-sm font-bold text-primary underline" aria-expanded={deliveryFor === detailNotification.id} onClick={() => void loadDeliveries(detailNotification.id)}>
          {deliveryFor === detailNotification.id ? 'Hide delivery status' : 'Check delivery status'}
        </button>
        {renderDelivery(detailNotification.id)}
      </NotificationDetailsDialog> : null}
    </main>
  </PortalShell>;
};

export default function Notifications() {
  const { activeProfile } = useAuth();
  return <NotificationsContent key={activeProfile?.id ?? 'none'} />;
}
