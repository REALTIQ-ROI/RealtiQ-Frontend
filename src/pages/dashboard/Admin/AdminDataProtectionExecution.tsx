import AdminLayout from '../../../components/layout/AdminLayout';
import DataProtectionReviewQueue from '../../../components/admin/DataProtectionReviewQueue';
import { useAuth } from '../../../contexts/AuthContext';

const AdminDataProtectionExecution = () => {
  const { activeProfile } = useAuth();
  return <AdminLayout><main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-8 sm:py-9">
    <header className="flex flex-wrap items-start gap-4 border-b border-outline-variant/20 pb-6">
      <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary"><span className="material-symbols-outlined">privacy_tip</span></span>
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-primary">Compliance &amp; Data Protection</p>
        <h1 className="mt-1 font-headline text-3xl font-bold tracking-tight text-on-surface sm:text-4xl">Privacy requests</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-secondary">Review incoming requests, follow their progress, and take the actions available to your staff profile.</p>
      </div>
    </header>
    <DataProtectionReviewQueue key={activeProfile?.id ?? 'none'} />
  </main></AdminLayout>;
};

export default AdminDataProtectionExecution;
