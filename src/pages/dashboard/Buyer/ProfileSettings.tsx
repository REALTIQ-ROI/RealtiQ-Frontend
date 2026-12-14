import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import BuyerPortalLayout from '../../../components/layout/BuyerPortalLayout';
import AccountSecuritySettings from '../../../components/profile/AccountSecuritySettings';
import DataProtectionRequests from '../../../components/profile/DataProtectionRequests';
import SettingsDialog from '../../../components/profile/SettingsDialog';
import Button from '../../../components/ui/Button';
import ErrorState from '../../../components/ui/ErrorState';
import LoadingState from '../../../components/ui/LoadingState';
import { useAuth } from '../../../contexts/AuthContext';
import { useAsync } from '../../../hooks/useAsync';

type DialogName = 'security' | 'privacy';
const formatDate = (date?: string) => date && !Number.isNaN(Date.parse(date))
  ? new Date(date).toLocaleDateString('en-NG', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Not available';
const formatLabel = (value?: string) => value ? value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) : 'None';

const ProfileSettings = () => {
  const { user, refreshUser } = useAuth();
  const location = useLocation();
  const { loading, error, execute } = useAsync(refreshUser, Boolean(user?._id));
  const [dialog, setDialog] = useState<DialogName | null>(location.hash === '#authenticator-enrollment' ? 'security' : location.hash === '#privacy' ? 'privacy' : null);
  const account = user;

  useEffect(() => {
    if (location.hash === '#authenticator-enrollment') setDialog('security');
    if (location.hash === '#privacy') setDialog('privacy');
  }, [location.hash]);
  useEffect(() => {
    if (dialog !== 'security' || location.hash !== '#authenticator-enrollment') return;
    const frame = requestAnimationFrame(() => document.getElementById('authenticator-enrollment')?.scrollIntoView({ block: 'center' }));
    return () => cancelAnimationFrame(frame);
  }, [dialog, location.hash]);

  return <BuyerPortalLayout
    pageEyebrow="Account Management"
    pageTitle="Profile Settings"
    pageSubtitle="Review your account and manage your security and information requests."
  >
    <div className="mx-auto max-w-5xl space-y-7">
      {loading ? <LoadingState label="Loading profile…" /> : error ? <ErrorState message={error} onRetry={() => void execute()} /> : <>
        <section aria-labelledby="buyer-account-heading" className="overflow-hidden rounded-2xl border border-outline-variant/20 bg-surface-container-lowest">
          <div className="flex flex-wrap items-start justify-between gap-5 px-5 py-6 sm:px-7">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-widest text-secondary">Your account</p>
              <h2 id="buyer-account-heading" className="mt-2 break-words text-2xl font-bold text-primary">{account?.name ?? 'Buyer account'}</h2>
              <p className="mt-2 break-all text-sm text-secondary">{account?.email ?? 'No email address'}</p>
              <p className="mt-1 text-sm text-secondary">{account?.phone || 'No phone number saved'}</p>
            </div>
            <span className="rounded-full border border-outline-variant/30 px-3 py-1.5 text-xs font-bold text-primary">{account?.emailVerified ? 'Email verified' : 'Email not verified'}</span>
          </div>
          <dl className="grid gap-x-8 gap-y-4 border-t border-outline-variant/20 px-5 py-5 text-sm sm:grid-cols-3 sm:px-7">
            <div><dt className="text-secondary">Phone</dt><dd className="mt-1 font-semibold">{account?.phoneVerified ? 'Verified' : 'Not verified'}</dd></div>
            <div><dt className="text-secondary">Trust badge</dt><dd className="mt-1 font-semibold">{formatLabel(account?.trustBadge)}</dd></div>
            <div><dt className="text-secondary">Account role</dt><dd className="mt-1 font-semibold">{formatLabel(account?.role)}</dd></div>
          </dl>
          <details className="border-t border-outline-variant/20 px-5 py-4 sm:px-7">
            <summary className="cursor-pointer font-semibold text-primary">More account details</summary>
            <dl className="mt-4 grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div><dt className="text-secondary">Average rating</dt><dd className="mt-1 font-semibold">{typeof account?.ratingAverage === 'number' ? account.ratingAverage.toFixed(1) : '0.0'}</dd></div>
              <div><dt className="text-secondary">Ratings received</dt><dd className="mt-1 font-semibold">{account?.ratingCount ?? 0}</dd></div>
              <div><dt className="text-secondary">Favourites</dt><dd className="mt-1 font-semibold">{account?.favourites?.length ?? 0}</dd></div>
              <div><dt className="text-secondary">Saved searches</dt><dd className="mt-1 font-semibold">{account?.savedSearches?.length ?? 0}</dd></div>
              <div><dt className="text-secondary">Recently viewed</dt><dd className="mt-1 font-semibold">{account?.recentlyViewed?.length ?? 0}</dd></div>
              <div><dt className="text-secondary">Account created</dt><dd className="mt-1 font-semibold">{formatDate(account?.createdAt)}</dd></div>
              <div><dt className="text-secondary">Last updated</dt><dd className="mt-1 font-semibold">{formatDate(account?.updatedAt)}</dd></div>
            </dl>
          </details>
        </section>

        <section aria-labelledby="buyer-settings-actions" className="overflow-hidden rounded-2xl border border-outline-variant/20 bg-surface-container-lowest">
          <div className="px-5 py-5 sm:px-7"><h2 id="buyer-settings-actions" className="text-xl font-bold text-primary">Manage your settings</h2><p className="mt-1 text-sm text-secondary">Choose what you want to update.</p></div>
          {([
            { key: 'security', icon: 'shield_person', title: 'Account and security', description: 'Name, phone verification, devices, authenticator and profile visibility.', action: 'Manage security' },
            { key: 'privacy', icon: 'privacy_tip', title: 'Your information', description: 'Request a copy, correction or deletion of eligible information.', action: 'View requests' },
          ] as const).map((item) => <div key={item.key} className="flex flex-col gap-4 border-t border-outline-variant/20 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-7">
            <div className="flex items-start gap-4"><span className="material-symbols-outlined rounded-xl bg-surface-container-low p-2.5 text-primary" aria-hidden="true">{item.icon}</span><div><h3 className="font-bold">{item.title}</h3><p className="mt-1 text-sm text-secondary">{item.description}</p></div></div>
            <Button type="button" variant="secondary" className="sm:shrink-0" onClick={() => setDialog(item.key)}>{item.action}</Button>
          </div>)}
        </section>
      </>}
    </div>

    {dialog && account ? <SettingsDialog title={dialog === 'security' ? 'Account and security' : 'Your information'} description={dialog === 'security' ? 'Manage your details, sign-in and profile visibility.' : 'Review and submit requests for your information.'} onClose={() => setDialog(null)}>
      {dialog === 'security' ? <AccountSecuritySettings user={account} /> : <DataProtectionRequests />}
    </SettingsDialog> : null}
  </BuyerPortalLayout>;
};

export default ProfileSettings;
