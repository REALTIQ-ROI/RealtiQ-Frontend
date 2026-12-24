import AdminLayout from '../../../components/layout/AdminLayout';
import { Link } from 'react-router-dom';
import MediaPreview from '../../../components/property/MediaPreview';
import ErrorState from '../../../components/ui/ErrorState';
import { useAsync } from '../../../hooks/useAsync';
import { useProperties } from '../../../contexts/PropertiesContext';
// import { inquiryService } from '../../../services/inquiryService';
import { adminService } from '../../../services/adminService';
import type { AdminStats, Property } from '../../../types';
import { useAuth } from '../../../contexts/AuthContext';
import { hasAdminCapability, hasAnyAdminCapability } from '../../../services/adminAccessService';
import { effectiveCanonicalValue, formatCanonicalArea } from '../../../utils/propertyVocabulary';

// const barHeights = [30, 45, 40, 65, 50, 35, 60, 85, 45, 55, 70, 40, 30, 50, 95, 45, 60, 35, 75, 55];

const emptyStats: AdminStats = {
  totalUsers: 0,
  totalProperties: 0,
  activeListings: 0,
  soldProperties: 0,
  totalInquiries: 0,
  totalRevenue: 0,
};

const formatNGN = (value: number) =>
  new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(value);

const StatCard = ({ title, value, icon, to, canNavigate = true }: { title: string; value: string | number; icon: string; to: string; canNavigate?: boolean }) => {
  const content = <>
    <div className="flex items-start justify-between">
      <div className="w-12 h-12 rounded-full bg-secondary-container flex items-center justify-center text-on-secondary-fixed">
        <span className="material-symbols-outlined text-2xl">{icon}</span>
      </div>
    </div>
    <div className="mt-4">
      <p className="text-secondary text-sm font-medium">{title}</p>
      <h3 className="text-3xl font-extrabold tracking-tight mt-1 font-headline">{value}</h3>
    </div>
  </>;
  return canNavigate
    ? <Link to={to} aria-label={`Open ${title}`} className="block rounded-xl bg-surface-container-lowest p-6 transition-all hover:-translate-y-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">{content}</Link>
    : <div className="rounded-xl bg-surface-container-lowest p-6">{content}</div>;
};

const OptionalStatCard = ({
  title,
  value,
  icon,
  to,
  currency = false,
  canNavigate = true,
}: {
  title: string;
  value: unknown;
  icon: string;
  to: string;
  currency?: boolean;
  canNavigate?: boolean;
}) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return <StatCard title={title} value={currency ? formatNGN(value) : value.toLocaleString()} icon={icon} to={to} canNavigate={canNavigate} />;
};

const StatSkeleton = () => (
  <div className="bg-surface-container-lowest p-6 rounded-xl animate-pulse">
    <div className="w-12 h-12 rounded-full bg-surface-container-high mb-4" />
    <div className="h-4 w-28 bg-surface-container-high rounded mb-3" />
    <div className="h-8 w-20 bg-surface-container-high rounded" />
  </div>
);

const PropertyCard = ({ property }: { property: Property }) => {
  const image = property.media?.[0];
  return (
    <Link to={`/dashboard/admin/property-details/${encodeURIComponent(property._id)}`} aria-label={`Open property ${property.title}`} className="group block overflow-hidden rounded-xl bg-surface-container-lowest focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
      <div className="relative h-48 bg-surface-container-high">
        <MediaPreview
          media={image}
          alt={property.title}
          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110"
        />
        <div className="absolute top-4 left-4">
          <span className="bg-white/90 backdrop-blur px-3 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-widest text-on-surface">
            {property.featured ? 'Featured' : property.status}
          </span>
        </div>
      </div>
      <div className="p-6">
        <div className="flex justify-between items-start">
          <div>
            <h4 className="font-bold text-lg tracking-tight">{property.title}</h4>
            <p className="text-secondary text-xs flex items-center gap-1">
              <span className="material-symbols-outlined text-xs">location_on</span>
              {property.location}
            </p>
          </div>
          <p className="font-extrabold text-primary">
            ₦{property.price.toLocaleString()}
          </p>
        </div>
        <div className="mt-6 pt-6 border-t border-slate-50 flex justify-between text-secondary text-xs">
          <span className="flex items-center gap-1">
            <span className="material-symbols-outlined text-sm">bed</span> {property.bedrooms} Beds
          </span>
          <span className="flex items-center gap-1">
            <span className="material-symbols-outlined text-sm">bathtub</span> {property.bathrooms} Baths
          </span>
          <span className="flex items-center gap-1">
            <span className="material-symbols-outlined text-sm">square_foot</span>{' '}
            {formatCanonicalArea(effectiveCanonicalValue(property, 'internalFloorArea'))}
          </span>
        </div>
      </div>
    </Link>
  );
};

const AdminDashboard = () => {
  const { properties } = useProperties();
  const { adminAccess, activeProfile } = useAuth();
  const canReadAnalytics = hasAdminCapability(adminAccess, 'analytics.read');
  const canReadListings = hasAdminCapability(adminAccess, 'listings.read');
  const canReadAccounts = hasAdminCapability(adminAccess, 'accounts.read');
  const canReadInquiries = hasAdminCapability(adminAccess, 'support.read');
  const canReadFinance = hasAdminCapability(adminAccess, 'finance.read');
  const { data: statsData, loading: statsLoading, error: statsError, execute: refreshStats } = useAsync(
    () => adminService.fetchAdminStats(),
    canReadAnalytics,
    `${activeProfile?.id ?? ''}:${canReadAnalytics}`,
  );
  const stats = statsData ?? emptyStats;

  const displayProperties = properties.filter((property) => property.featured).slice(0, 3);

  return (
    <AdminLayout>
      <div className="pt-8 pb-12 px-8 max-w-7xl mx-auto space-y-12">
        {/* Header */}
        <section className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <span className="text-secondary tracking-[0.1rem] uppercase font-bold text-[10px]">Overview</span>
            <h2 className="text-4xl font-extrabold tracking-tighter text-on-surface mt-1 font-headline">
              Admin Dashboard
            </h2>
          </div>
          <div className="flex items-center gap-3">
            {canReadAnalytics ? <button
              className="bg-primary text-on-primary px-6 py-2 rounded-lg font-bold flex items-center gap-2 hover:opacity-90 transition-all"
              onClick={() => void refreshStats()}
              type="button"
            >
              <span className="material-symbols-outlined text-lg">refresh</span>
              <span>Refresh Stats</span>
            </button> : null}
          </div>
        </section>

        {/* Metrics Grid */}
        {!canReadAnalytics ? <section role="status" className="rounded-xl bg-surface-container-lowest p-6 text-sm text-secondary">Your dashboard is ready. Department-scoped operational pages are listed in the side navigation.</section> : statsError ? (
          <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/20">
            <ErrorState message="Unable to load dashboard stats" onRetry={() => void refreshStats()} />
          </div>
        ) : (
          <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
            {statsLoading ? (
              Array.from({ length: 6 }, (_, index) => <StatSkeleton key={index} />)
            ) : (
              <>
                <StatCard title="Total Users" value={stats.totalUsers.toLocaleString()} icon="group" to="/dashboard/admin/manage-users" canNavigate={canReadAccounts} />
                <StatCard title="Total Properties" value={stats.totalProperties.toLocaleString()} icon="home_work" to="/dashboard/admin/manage-properties" canNavigate={canReadListings} />
                <StatCard title="Buyer-visible listings" value={typeof stats.buyerVisibleListings === 'number' && Number.isFinite(stats.buyerVisibleListings) ? stats.buyerVisibleListings.toLocaleString() : 'Unavailable'} icon="real_estate_agent" to="/properties?status=all&includeUnderOffer=true&includeSold=true&includeUnpriced=true&withPhotosOnly=false" />
                <StatCard title="Sold Properties" value={stats.soldProperties.toLocaleString()} icon="verified" to="/dashboard/admin/manage-properties" canNavigate={canReadListings} />
                <StatCard title="Total Inquiries" value={stats.totalInquiries.toLocaleString()} icon="mail" to="/dashboard/admin/manage-inquiries" canNavigate={canReadInquiries} />
                <StatCard title="Total Revenue" value={formatNGN(stats.totalRevenue)} icon="payments" to="/dashboard/admin/wallet" canNavigate={canReadFinance} />
                <OptionalStatCard title="Inspection Partners" value={stats.totalProxyInspectors} icon="engineering" to="/admin/proxy-inspectors" canNavigate={hasAnyAdminCapability(adminAccess, ['network.read', 'search.proxy_inspector.read'])} />
                <OptionalStatCard title="Pending Inspection Partner Approvals" value={stats.pendingProxyInspectorApprovals} icon="pending_actions" to="/admin/proxy-inspectors" canNavigate={hasAnyAdminCapability(adminAccess, ['network.read', 'search.proxy_inspector.read'])} />
                <OptionalStatCard title="Approved Inspection Partners" value={stats.approvedProxyInspectors} icon="verified" to="/admin/proxy-inspectors" canNavigate={hasAnyAdminCapability(adminAccess, ['network.read', 'search.proxy_inspector.read'])} />
                <OptionalStatCard title="Suspended Inspection Partners" value={stats.suspendedProxyInspectors} icon="person_off" to="/admin/proxy-inspectors" canNavigate={hasAnyAdminCapability(adminAccess, ['network.read', 'search.proxy_inspector.read'])} />
                <OptionalStatCard title="Inspection Partner Requests" value={stats.totalProxyInspectionRequests} icon="fact_check" to="/admin/proxy-inspections" canNavigate={hasAdminCapability(adminAccess, 'network.read')} />
                <OptionalStatCard title="Active Inspection Partner Jobs" value={stats.activeProxyInspectionJobs} icon="construction" to="/admin/proxy-inspections" canNavigate={hasAdminCapability(adminAccess, 'network.read')} />
                <OptionalStatCard title="Completed Inspection Partner Jobs" value={stats.completedProxyInspectionJobs} icon="task_alt" to="/admin/proxy-inspections" canNavigate={hasAdminCapability(adminAccess, 'network.read')} />
                <OptionalStatCard title="Disputed Inspection Partner Jobs" value={stats.disputedProxyInspectionJobs} icon="gavel" to="/admin/proxy-inspections" canNavigate={hasAdminCapability(adminAccess, 'network.read')} />
                <OptionalStatCard title="Inspection Partner Gross Volume" value={stats.proxyInspectionGrossVolume} icon="account_balance" to="/admin/proxy-inspections" currency canNavigate={hasAdminCapability(adminAccess, 'network.read')} />
                <OptionalStatCard title="Inspection Partner Network Revenue" value={stats.proxyInspectionRevenue} icon="paid" to="/dashboard/admin/wallet" currency canNavigate={canReadFinance} />
                <OptionalStatCard title="Inspection Partner Payout Total" value={stats.proxyInspectorPayoutTotal} icon="payments" to="/dashboard/admin/wallet" currency canNavigate={canReadFinance} />
              </>
            )}
          </section>
        )}

        {/* Featured Properties */}
        {canReadListings ? <section className="space-y-6 pb-12">
          <div className="flex items-center justify-between">
            <h3 className="text-2xl font-extrabold tracking-tight font-headline">Featured Listings in Loaded Catalogue</h3>
          </div>

          {displayProperties.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {displayProperties.map((property) => (
                <PropertyCard key={property._id} property={property} />
              ))}
            </div>
          ) : (
            <p className="text-secondary text-sm">No featured properties in the loaded catalogue.</p>
          )}
        </section> : null}
      </div>
    </AdminLayout>
  );
};

export default AdminDashboard;
