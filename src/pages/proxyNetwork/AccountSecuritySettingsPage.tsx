import { useEffect, useState } from 'react';
import AccountSecuritySettings from '../../components/profile/AccountSecuritySettings';
import SettingsDialog from '../../components/profile/SettingsDialog';
import ProxyInspectorLayout from '../../components/layout/ProxyInspectorLayout';
import Button from '../../components/ui/Button';
import { useAuth } from '../../contexts/AuthContext';

const AccountSecuritySettingsPage = () => {
  const { user } = useAuth();
  const [open, setOpen] = useState(window.location.hash === '#authenticator-enrollment');
  useEffect(() => {
    const openAuthenticator = () => {
      if (window.location.hash === '#authenticator-enrollment') setOpen(true);
    };
    window.addEventListener('hashchange', openAuthenticator);
    return () => window.removeEventListener('hashchange', openAuthenticator);
  }, []);
  useEffect(() => {
    if (!open || window.location.hash !== '#authenticator-enrollment') return;
    const frame = requestAnimationFrame(() => document.getElementById('authenticator-enrollment')?.scrollIntoView({ block: 'center' }));
    return () => cancelAnimationFrame(frame);
  }, [open]);

  return <ProxyInspectorLayout title="Account security">
    {user ? <div className="mx-auto max-w-5xl space-y-7">
      <section aria-labelledby="partner-account-heading" className="overflow-hidden rounded-2xl border border-outline-variant/20 bg-surface-container-lowest">
        <div className="flex flex-wrap items-start justify-between gap-5 px-5 py-6 sm:px-7">
          <div className="min-w-0"><p className="text-xs font-bold uppercase tracking-widest text-secondary">Your account</p><h2 id="partner-account-heading" className="mt-2 break-words text-2xl font-bold text-primary">{user.name || 'Partner account'}</h2><p className="mt-2 break-all text-sm text-secondary">{user.email || 'No email address'}</p><p className="mt-1 text-sm text-secondary">{user.phone || 'No phone number saved'}</p></div>
          <span className="rounded-full border border-outline-variant/30 px-3 py-1.5 text-xs font-bold text-primary">{user.emailVerified ? 'Email verified' : 'Email not verified'}</span>
        </div>
        <dl className="grid gap-x-8 gap-y-4 border-t border-outline-variant/20 px-5 py-5 text-sm sm:grid-cols-2 sm:px-7">
          <div><dt className="text-secondary">Phone</dt><dd className="mt-1 font-semibold">{user.phoneVerified ? 'Verified' : 'Not verified'}</dd></div>
          <div><dt className="text-secondary">Account role</dt><dd className="mt-1 font-semibold capitalize">{user.role || 'Not available'}</dd></div>
        </dl>
      </section>
      <section aria-labelledby="partner-security-heading" className="flex flex-col gap-4 rounded-2xl border border-outline-variant/20 bg-surface-container-lowest px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-7">
        <div className="flex items-start gap-4"><span className="material-symbols-outlined rounded-xl bg-surface-container-low p-2.5 text-primary" aria-hidden="true">shield_person</span><div><h2 id="partner-security-heading" className="font-bold">Account and security</h2><p className="mt-1 text-sm text-secondary">Manage contact details, signed-in devices and your authenticator.</p></div></div>
        <Button type="button" variant="secondary" className="sm:shrink-0" onClick={() => setOpen(true)}>Manage security</Button>
      </section>
    </div> : <p role="alert" className="text-sm text-error">Your account is unavailable. Sign in again to manage account security.</p>}
    {open && user ? <SettingsDialog title="Account and security" description="Manage your details and sign-in." onClose={() => setOpen(false)}><AccountSecuritySettings user={user} /></SettingsDialog> : null}
  </ProxyInspectorLayout>;
};

export default AccountSecuritySettingsPage;
