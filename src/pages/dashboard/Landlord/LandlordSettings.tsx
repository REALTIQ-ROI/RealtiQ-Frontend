import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import LandlordPortalLayout from '../../../components/layout/LandlordPortalLayout';
import AccountSecuritySettings from '../../../components/profile/AccountSecuritySettings';
import ErrorState from '../../../components/ui/ErrorState';
import LoadingState from '../../../components/ui/LoadingState';
import Button from '../../../components/ui/Button';
import SettingsDialog from '../../../components/profile/SettingsDialog';
import { useAuth } from '../../../contexts/AuthContext';
import { useAsync } from '../../../hooks/useAsync';
import SellerPayoutAccountSettings from '../../../components/escrow/SellerPayoutAccountSettings';
import DataProtectionRequests from '../../../components/profile/DataProtectionRequests';

type SettingsDialogName = 'security' | 'privacy' | 'payout';

const formatDate = (date?: string) =>
  date ? new Date(date).toLocaleDateString('en-NG', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Not available';

const formatLabel = (value?: string) =>
  value ? value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) : 'None';

const LandlordSettings = () => {
  const { user, refreshUser } = useAuth();
  const location = useLocation();
  const { loading, error, execute } = useAsync(refreshUser, Boolean(user?._id));
  const [activeDialog, setActiveDialog] = useState<SettingsDialogName | null>(
    location.hash === '#authenticator-enrollment' ? 'security' : null,
  );
  const account = user;

  useEffect(() => {
    if (location.hash === '#authenticator-enrollment') setActiveDialog('security');
  }, [location.hash]);

  useEffect(() => {
    if (activeDialog !== 'security' || location.hash !== '#authenticator-enrollment') return;
    const frame = requestAnimationFrame(() => document.getElementById('authenticator-enrollment')?.scrollIntoView({ block: 'center' }));
    return () => cancelAnimationFrame(frame);
  }, [activeDialog, location.hash]);

  const dialogDetails: Record<SettingsDialogName, { title: string; description: string }> = {
    security: { title: 'Account and security', description: 'Manage your details, phone verification, signed-in devices and profile visibility.' },
    privacy: { title: 'Your information', description: 'Request a copy, correction or deletion of eligible information.' },
    payout: { title: 'Escrow payout account', description: 'Manage the account used for eligible escrow payouts.' },
  };

  return <LandlordPortalLayout active="settings" title="Settings">
    <main className="mx-auto max-w-5xl space-y-7 px-4 py-6 sm:px-7 sm:py-9">
      <header>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-secondary">Account management</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-primary sm:text-4xl">Settings</h1>
        <p className="mt-2 text-sm text-secondary">Review your account, verification and the settings for your selected profile.</p>
      </header>

      {loading ? <LoadingState label="Loading settings…" /> : error ? <ErrorState message={error} onRetry={() => void execute()} /> : <>
        <section aria-labelledby="owner-account-heading" className="overflow-hidden rounded-2xl border border-outline-variant/20 bg-surface-container-lowest">
          <div className="flex flex-wrap items-start justify-between gap-5 px-5 py-6 sm:px-7">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-widest text-secondary">Your account</p>
              <h2 id="owner-account-heading" className="mt-2 break-words text-2xl font-bold text-primary">{account?.name ?? 'Owner account'}</h2>
              <p className="mt-2 break-all text-sm text-secondary">{account?.email ?? 'No email address'}</p>
              <p className="mt-1 text-sm text-secondary">{account?.phone || 'No phone number saved'}</p>
            </div>
            <span className="rounded-full border border-outline-variant/30 px-3 py-1.5 text-xs font-bold text-primary">
              {account?.ownerVerified ? 'Owner verified' : account?.kyc?.status === 'pending' ? 'Verification in review' : 'Owner verification needed'}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-outline-variant/20 bg-surface-container-low px-5 py-4 sm:px-7">
            <div>
              <h3 className="font-bold">Owner verification</h3>
              <p className="mt-1 text-sm text-secondary">{account?.ownerVerified ? 'Your verification is approved.' : account?.kyc?.status === 'pending' ? 'Your documents are being reviewed.' : 'Complete verification to unlock property uploads.'}</p>
            </div>
            <Link to="/dashboard/landlord/settings/verification" className="inline-flex items-center justify-center rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary hover:opacity-90">Open verification</Link>
          </div>
          <dl className="grid gap-x-8 gap-y-4 border-t border-outline-variant/20 px-5 py-5 text-sm sm:grid-cols-3 sm:px-7">
            <div><dt className="text-secondary">Email</dt><dd className="mt-1 font-semibold">{account?.emailVerified ? 'Verified' : 'Not verified'}</dd></div>
            <div><dt className="text-secondary">Phone</dt><dd className="mt-1 font-semibold">{account?.phoneVerified ? 'Verified' : 'Not verified'}</dd></div>
            <div><dt className="text-secondary">Identity review</dt><dd className="mt-1 font-semibold">{formatLabel(account?.kyc?.status)}</dd></div>
          </dl>
          <details className="border-t border-outline-variant/20 px-5 py-4 sm:px-7">
            <summary className="cursor-pointer font-semibold text-primary">More account details</summary>
            <dl className="mt-4 grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div><dt className="text-secondary">Account role</dt><dd className="mt-1 font-semibold">{formatLabel(account?.role)}</dd></div>
              <div><dt className="text-secondary">Trust badge</dt><dd className="mt-1 font-semibold">{formatLabel(account?.trustBadge)}</dd></div>
              <div><dt className="text-secondary">Verification reviewed</dt><dd className="mt-1 font-semibold">{formatDate(account?.kyc?.reviewedAt)}</dd></div>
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

        <section aria-labelledby="settings-actions-heading" className="overflow-hidden rounded-2xl border border-outline-variant/20 bg-surface-container-lowest">
          <div className="px-5 py-5 sm:px-7"><h2 id="settings-actions-heading" className="text-xl font-bold text-primary">Manage your settings</h2><p className="mt-1 text-sm text-secondary">Choose what you want to update.</p></div>
          {([
            { key: 'security', icon: 'shield_person', title: 'Account and security', description: 'Name, phone verification, devices, authenticator and profile visibility.', action: 'Manage security' },
            { key: 'privacy', icon: 'privacy_tip', title: 'Your information', description: 'Request a copy, correction or deletion of eligible information.', action: 'View requests' },
            { key: 'payout', icon: 'account_balance', title: 'Escrow payout account', description: 'Set up or update where eligible escrow funds are paid.', action: 'Manage payout account' },
          ] as const).map((item) => <div key={item.key} className="flex flex-col gap-4 border-t border-outline-variant/20 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-7">
            <div className="flex items-start gap-4">
              <span className="material-symbols-outlined rounded-xl bg-surface-container-low p-2.5 text-primary" aria-hidden="true">{item.icon}</span>
              <div><h3 className="font-bold">{item.title}</h3><p className="mt-1 text-sm text-secondary">{item.description}</p></div>
            </div>
            <Button type="button" variant="secondary" className="sm:shrink-0" onClick={() => setActiveDialog(item.key)}>{item.action}</Button>
          </div>)}
        </section>
      </>}
    </main>

    {activeDialog && account ? <SettingsDialog title={dialogDetails[activeDialog].title} description={dialogDetails[activeDialog].description} onClose={() => setActiveDialog(null)}>
      {activeDialog === 'security' ? <AccountSecuritySettings user={account} /> : activeDialog === 'privacy' ? <DataProtectionRequests /> : <SellerPayoutAccountSettings />}
    </SettingsDialog> : null}
  </LandlordPortalLayout>;
};

export default LandlordSettings;
