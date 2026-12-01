import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownRight, BadgeCheck, CalendarDays, Fingerprint, Mail, ShieldCheck, UserRound, Video } from 'lucide-react';
import AccountSecuritySettings from '../../../components/profile/AccountSecuritySettings';
import AdminLayout from '../../../components/layout/AdminLayout';
import AdminVirtualTourSettings from '../../../components/virtualTour/AdminVirtualTourSettings';
import { useAuth } from '../../../contexts/AuthContext';
import { hasAdminCapability } from '../../../services/adminAccessService';
import './AdminSettings.css';

const formatDate = (date?: string) => date && !Number.isNaN(Date.parse(date))
  ? new Date(date).toLocaleDateString('en-NG', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Not available';

const AdminSettings = () => {
  const { user, adminAccess } = useAuth();
  const account = user;
  const canManageTours = hasAdminCapability(adminAccess, 'virtual_tours.manage');
  const initials = account?.name?.trim().split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase() || 'A';
  const hasAccount = Boolean(account);
  const sections = useMemo(() => [
    ...(hasAccount ? [
      { id: 'settings-account', label: 'Account overview', description: 'Your account at a glance', icon: UserRound },
      { id: 'settings-security', label: 'Identity & security', description: 'Details, sessions and privacy', icon: ShieldCheck },
      { id: 'authenticator-enrollment', label: 'Authenticator', description: 'An extra layer of protection', icon: Fingerprint },
    ] : []),
    ...(canManageTours ? [{ id: 'settings-tours', label: 'Virtual tours', description: 'Platform and provider controls', icon: Video }] : []),
  ], [hasAccount, canManageTours]);
  const [activeSection, setActiveSection] = useState('');
  const contentRef = useRef<HTMLDivElement>(null);
  const currentSection = sections.some((section) => section.id === activeSection) ? activeSection : sections[0]?.id;

  useEffect(() => {
    let frame = 0;
    const updateActiveSection = () => {
      frame = 0;
      const targets = sections.flatMap(({ id }) => {
        const element = document.getElementById(id);
        return element ? [{ id, top: element.getBoundingClientRect().top }] : [];
      });
      // Follow section starts, including Authenticator nested inside Security.
      // Allow room for the fixed admin header and the anchor scroll margin.
      let current = targets[0]?.id ?? '';
      for (const target of targets) {
        if (target.top <= 112) current = target.id;
      }
      const pageHeight = document.documentElement.scrollHeight;
      if (window.scrollY > 0 && pageHeight > window.innerHeight &&
          window.scrollY + window.innerHeight >= pageHeight - 2) {
        current = targets[targets.length - 1]?.id ?? current;
      }
      setActiveSection(current);
    };
    const scheduleUpdate = () => {
      if (!frame) frame = window.requestAnimationFrame(updateActiveSection);
    };
    updateActiveSection();
    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate);
    window.addEventListener('hashchange', scheduleUpdate);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleUpdate) : null;
    if (contentRef.current) observer?.observe(contentRef.current);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      window.removeEventListener('hashchange', scheduleUpdate);
      observer?.disconnect();
    };
  }, [sections]);

  return (
    <AdminLayout>
      <section aria-label="Account settings" className="admin-settings mx-auto min-w-0 max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8 lg:py-10">
        <header className="mb-7 flex flex-wrap items-end justify-between gap-4 sm:mb-9">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-secondary">Admin console / Your account</p>
            <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-primary sm:text-4xl">Settings</h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-secondary">Manage your account, secure your sign-in, and keep your workspace running smoothly.</p>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full border border-outline-variant/30 bg-white px-3 py-2 text-xs font-semibold text-secondary"><ShieldCheck className="h-4 w-4" aria-hidden="true" />Account preferences</span>
        </header>
        <div className={`grid min-w-0 items-start gap-6 lg:gap-8 ${sections.length ? 'lg:grid-cols-[230px_minmax(0,1fr)]' : ''}`}>
          {sections.length > 0 ? <aside className="min-w-0 lg:sticky lg:top-24">
            <nav aria-label="Settings sections" className="admin-settings-nav flex gap-2 overflow-x-auto rounded-2xl border border-outline-variant/20 bg-white p-2 lg:flex-col lg:overflow-visible">
              {sections.map(({ id, label, description, icon: Icon }) => <a key={id} href={`#${id}`} aria-current={currentSection === id ? 'location' : undefined} className="group flex shrink-0 items-center gap-3 rounded-xl px-3 py-3 text-secondary transition-colors hover:bg-surface-container-low hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-container-low group-hover:bg-primary/10"><Icon className="h-[18px] w-[18px]" aria-hidden="true" /></span>
                <span><span className="block whitespace-nowrap text-sm font-bold text-on-surface">{label}</span><span className="mt-0.5 hidden text-[11px] leading-4 lg:block">{description}</span></span>
              </a>)}
            </nav>
            <p className="mt-4 hidden px-3 text-xs leading-5 text-secondary lg:block">Sensitive changes use account verification to help keep your workspace secure.</p>
          </aside> : null}
          <div ref={contentRef} className="min-w-0 space-y-6">
            {account ? <>
              <section id="settings-account" aria-labelledby="account-overview-heading" className="scroll-mt-24 overflow-hidden rounded-3xl border border-outline-variant/20 bg-white shadow-sm">
                <div className="relative bg-primary-container px-5 py-7 text-on-primary sm:px-7 sm:py-8">
                  <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true"><div className="absolute -right-12 -top-24 h-64 w-64 rounded-full border border-white/10" /><div className="absolute -right-4 -top-16 h-48 w-48 rounded-full border border-white/10" /></div>
                  <div className="relative flex flex-wrap items-center gap-4">
                    <div aria-hidden="true" className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-white/20 bg-white/10 text-xl font-bold">{initials}</div>
                    <div className="min-w-0 flex-1 basis-40"><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-on-primary/70">Account overview</p><h2 id="account-overview-heading" className="mt-1 break-words text-2xl font-bold tracking-tight">{account.name || 'Your account'}</h2><p className="mt-1 break-all text-sm text-on-primary/80">{account.email || 'Email unavailable'}</p></div>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold"><BadgeCheck className="h-4 w-4" aria-hidden="true" />{account.isVerified ? 'Verified account' : 'Account unverified'}</span>
                  </div>
                </div>
                <dl className="grid gap-6 px-5 py-6 sm:grid-cols-2 sm:px-7">
                  {[
                    { label: 'Email address', value: account.email || 'Not available', icon: Mail },
                    { label: 'Account role', value: account.role || 'Not available', icon: UserRound },
                    { label: 'Member since', value: formatDate(account.createdAt), icon: CalendarDays },
                    { label: 'Last account update', value: formatDate(account.updatedAt), icon: CalendarDays },
                  ].map(({ label, value, icon: Icon }) => <div key={label} className="flex min-w-0 gap-3"><Icon className="mt-0.5 h-4 w-4 shrink-0 text-secondary" aria-hidden="true" /><div className="min-w-0"><dt className="text-xs text-secondary">{label}</dt><dd className={`mt-1 break-words text-sm font-semibold text-on-surface ${label === 'Account role' ? 'capitalize' : ''}`}>{value}</dd></div></div>)}
                </dl>
                <div className="border-t border-outline-variant/15 bg-surface-container-low/40 px-5 py-4 sm:px-7"><a href="#settings-security" className="inline-flex items-center gap-2 rounded text-xs font-bold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary">Manage account details<ArrowDownRight className="h-4 w-4" aria-hidden="true" /></a></div>
              </section>
              <div id="settings-security" className="admin-settings-security min-w-0 scroll-mt-24"><AccountSecuritySettings user={account} /></div>
            </> : <section role="status" className="rounded-2xl border border-outline-variant/20 bg-white p-6 text-sm text-secondary">Account details are not available in the current session.</section>}
            {canManageTours ? <div id="settings-tours" className="admin-settings-tours min-w-0 scroll-mt-24"><AdminVirtualTourSettings /></div> : null}
          </div>
        </div>
      </section>
    </AdminLayout>
  );
};

export default AdminSettings;
