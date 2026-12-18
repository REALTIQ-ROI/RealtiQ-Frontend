import AdminLayout from '../../../components/layout/AdminLayout';
import AdminIdentityChecks from '../../../components/verification/AdminIdentityChecks';

export default function IdentityChecks() {
  return <AdminLayout><main className="mx-auto max-w-5xl space-y-5 p-4 md:p-8"><header><h1 className="text-2xl font-extrabold">Identity check support</h1><p className="mt-1 text-sm text-secondary">Check availability and investigate identity checks within your staff access.</p></header><AdminIdentityChecks /></main></AdminLayout>;
}
