import { useEffect, useState } from 'react';
import AccountSecuritySettings from '../../../components/profile/AccountSecuritySettings';
import SettingsDialog from '../../../components/profile/SettingsDialog';
import AdminLayout from '../../../components/layout/AdminLayout';
import AdminVirtualTourSettings from '../../../components/virtualTour/AdminVirtualTourSettings';
import Button from '../../../components/ui/Button';
import { useAuth } from '../../../contexts/AuthContext';
import { hasAdminCapability } from '../../../services/adminAccessService';
import './AdminSettings.css';

type DialogName = 'security' | 'tours';
const formatDate = (date?: string) => date && !Number.isNaN(Date.parse(date))
  ? new Date(date).toLocaleDateString('en-NG', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Not available';

const AdminSettings = () => {
  const { user, adminAccess } = useAuth();
  const canManageTours = hasAdminCapability(adminAccess, 'virtual_tours.manage');
  const [dialog, setDialog] = useState<DialogName | null>(
    window.location.hash === '#authenticator-enrollment' ? 'security' : null,
  );

  useEffect(() => {
    const openAuthenticator = () => {
      if (window.location.hash === '#authenticator-enrollment') setDialog('security');
    };
    window.addEventListener('hashchange', openAuthenticator);
    return () => window.removeEventListener('hashchange', openAuthenticator);
  }, []);
  useEffect(() => {
    if (dialog !== 'security' || window.location.hash !== '#authenticator-enrollment') return;
    const frame = requestAnimationFrame(() => document.getElementById('authenticator-enrollment')?.scrollIntoView({ block: 'center' }));
    return () => cancelAnimationFrame(frame);
  }, [dialog]);

  return <AdminLayout>
    <main aria-label="Account settings" className="admin-settings mx-auto max-w-5xl space-y-7 px-4 py-6 sm:px-7 sm:py-9">
      <header>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-secondary">Admin console / Your account</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-primary sm:text-4xl">Settings</h1>
        <p className="mt-2 text-sm text-secondary">Review your account and manage security and authorized workspace controls.</p>
      </header>

      {user ? <section aria-labelledby="admin-account-heading" className="overflow-hidden rounded-2xl border border-outline-variant/20 bg-surface-container-lowest">
        <div className="flex flex-wrap items-start justify-between gap-5 px-5 py-6 sm:px-7">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-widest text-secondary">Your account</p>
            <h2 id="admin-account-heading" className="mt-2 break-words text-2xl font-bold text-primary">{user.name || 'Admin account'}</h2>
            <p className="mt-2 break-all text-sm text-secondary">{user.email || 'No email address'}</p>
          </div>
          <span className="rounded-full border border-outline-variant/30 px-3 py-1.5 text-xs font-bold text-primary">{user.isVerified ? 'Verified account' : 'Account not verified'}</span>
        </div>
        <dl className="grid gap-x-8 gap-y-4 border-t border-outline-variant/20 px-5 py-5 text-sm sm:grid-cols-3 sm:px-7">
          <div><dt className="text-secondary">Account role</dt><dd className="mt-1 font-semibold capitalize">{user.role || 'Not available'}</dd></div>
          <div><dt className="text-secondary">Member since</dt><dd className="mt-1 font-semibold">{formatDate(user.createdAt)}</dd></div>
          <div><dt className="text-secondary">Last updated</dt><dd className="mt-1 font-semibold">{formatDate(user.updatedAt)}</dd></div>
        </dl>
      </section> : <p role="status" className="text-sm text-secondary">Account details are not available in this session.</p>}

      <section aria-labelledby="admin-settings-actions" className="overflow-hidden rounded-2xl border border-outline-variant/20 bg-surface-container-lowest">
        <div className="px-5 py-5 sm:px-7"><h2 id="admin-settings-actions" className="text-xl font-bold text-primary">Manage your settings</h2><p className="mt-1 text-sm text-secondary">Choose what you want to update.</p></div>
        {user ? <div className="flex flex-col gap-4 border-t border-outline-variant/20 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-7">
          <div className="flex items-start gap-4"><span className="material-symbols-outlined rounded-xl bg-surface-container-low p-2.5 text-primary" aria-hidden="true">shield_person</span><div><h3 className="font-bold">Account and security</h3><p className="mt-1 text-sm text-secondary">Details, signed-in devices, authenticator and profile visibility.</p></div></div>
          <Button type="button" variant="secondary" className="sm:shrink-0" onClick={() => setDialog('security')}>Manage security</Button>
        </div> : null}
        {canManageTours ? <div className="flex flex-col gap-4 border-t border-outline-variant/20 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-7">
          <div className="flex items-start gap-4"><span className="material-symbols-outlined rounded-xl bg-surface-container-low p-2.5 text-primary" aria-hidden="true">videocam</span><div><h3 className="font-bold">Virtual tours</h3><p className="mt-1 text-sm text-secondary">Manage available tour settings for the platform.</p></div></div>
          <Button type="button" variant="secondary" className="sm:shrink-0" onClick={() => setDialog('tours')}>Manage tours</Button>
        </div> : null}
      </section>
    </main>

    {dialog === 'security' && user ? <SettingsDialog title="Account and security" description="Manage your details, sign-in and profile visibility." onClose={() => setDialog(null)}>
      <div className="admin-settings-security"><AccountSecuritySettings user={user} /></div>
    </SettingsDialog> : null}
    {dialog === 'tours' && canManageTours ? <SettingsDialog title="Virtual tours" description="Review and manage tour settings available to your staff profile." onClose={() => setDialog(null)}>
      <div className="admin-settings-tours"><AdminVirtualTourSettings /></div>
    </SettingsDialog> : null}
  </AdminLayout>;
};

export default AdminSettings;
