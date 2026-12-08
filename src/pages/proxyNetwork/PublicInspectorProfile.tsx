import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import PublicLayout from '../../components/layout/PublicLayout';
import ErrorState from '../../components/ui/ErrorState';
import LoadingState from '../../components/ui/LoadingState';
import { useAuth } from '../../contexts/AuthContext';
import { formatLabel, publicInspectorDisplayName, refId } from '../../features/proxyNetwork/config';
import { useProxyResource } from '../../features/proxyNetwork/useProxyResource';
import { proxyNetworkService } from '../../services/proxyNetworkService';

const PublicInspectorProfilePage = () => {
  const { profileId = '' } = useParams(); const location = useLocation(); const [params] = useSearchParams(); const { user } = useAuth();
  const directoryPath = `/partners?kind=inspection_partner${params.get('propertyId') ? `&propertyId=${encodeURIComponent(params.get('propertyId')!)}` : ''}`;
  const resource = useProxyResource((signal) => proxyNetworkService.getPublicInspector(profileId, signal), [profileId]);
  if (resource.loading) return <PublicLayout><LoadingState /></PublicLayout>;
  if (resource.status === 404) return <PublicLayout><div className="mx-auto max-w-xl px-6 py-24 text-center"><h1 className="text-3xl font-black">Inspection Partner not found</h1><p className="mt-3 text-secondary">This professional is not currently available in the public directory.</p><Link className="mt-6 inline-block font-bold underline" to={directoryPath}>Browse Inspection Partners</Link></div></PublicLayout>;
  if (resource.error || !resource.data) return <PublicLayout><ErrorState message={resource.error?.message || 'Unable to load inspector.'} onRetry={() => void resource.reload()} /></PublicLayout>;
  const profile = resource.data; const name = profile.name?.trim() || publicInspectorDisplayName(profile.user);
  const inspectorUserId = profile.bookingUserId || refId(profile.user) || (location.state as { inspectorUserId?: string } | null)?.inspectorUserId || '';
  const ratingAverage = typeof profile.ratingAverage === 'number' && Number.isFinite(profile.ratingAverage) ? profile.ratingAverage : null;
  const publicRatingCount = profile.qualifyingReviewCount ?? profile.ratingCount;
  const ratingCount = typeof publicRatingCount === 'number' && Number.isFinite(publicRatingCount) ? publicRatingCount : null;
  const completedJobs = typeof profile.completedJobs === 'number' && Number.isFinite(profile.completedJobs) ? profile.completedJobs : null;
  const propertyQuery = params.get('propertyId') ? `&propertyId=${encodeURIComponent(params.get('propertyId')!)}` : '';
  const hirePath = `/buyer/proxy-inspections/new?inspectorId=${encodeURIComponent(inspectorUserId)}${propertyQuery}`;
  return <PublicLayout><main className="mx-auto max-w-5xl px-4 py-12 sm:px-8">
    <Link to={directoryPath} className="text-sm font-bold">← Find a verified professional</Link>
    <section className="mt-6 rounded-2xl bg-white p-6 shadow-sm sm:p-10">
      <div className="flex flex-col gap-6 sm:flex-row">
        {profile.profileImageUrl || profile.profilePhoto?.url ? <img src={profile.profileImageUrl || profile.profilePhoto?.url} alt={`${name}'s profile`} className="h-32 w-32 rounded-2xl object-cover" /> : null}
        <div><p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Inspection Partner</p><h1 className="mt-2 text-4xl font-black">{name}</h1><p className="mt-2 text-lg text-secondary">{profile.professionalTitle || formatLabel(profile.professionalType)}</p><p className="mt-3">{ratingAverage === null ? 'Not rated' : `${ratingAverage.toFixed(1)} / 5`}{ratingCount === null ? '' : ` · ${ratingCount} reviews`} · {completedJobs === null ? 'Job count unavailable' : `${completedJobs} completed jobs`}</p></div>
      </div>
      <div className="mt-8 grid gap-8 md:grid-cols-[1fr_18rem]"><div><h2 className="text-xl font-bold">About</h2><p className="mt-3 whitespace-pre-wrap text-secondary">{profile.bio || 'No biography provided.'}</p><h2 className="mt-8 text-xl font-bold">Professional coverage</h2><p className="mt-3 text-secondary">{profile.yearsOfExperience ? `${profile.yearsOfExperience} years of experience · ` : ''}{[profile.location?.city, profile.location?.state, profile.location?.country].filter(Boolean).join(', ')}</p>{profile.specialties?.length ? <p className="mt-2 text-secondary">Specialties: {profile.specialties.join(', ')}</p> : null}{profile.serviceAreas?.length ? <p className="mt-2 text-secondary">Service areas: {profile.serviceAreas.join(', ')}</p> : null}</div>
      <aside className="rounded-xl bg-surface-container-low p-5"><h2 className="font-bold">Request an inspection</h2><p className="mt-2 text-sm text-secondary">Choose an approved, available property and specify the recorded evidence and report you need.</p>{user?.role === 'owner' || user?.role === 'admin' || user?.role === 'proxy_inspector' ? <p className="mt-4 text-sm font-semibold">Only a Buyer can hire an Inspection Partner.</p> : inspectorUserId ? <Link to={user?.role === 'buyer' ? hirePath : '/login'} state={user ? { inspectorName: name } : { redirectTo: hirePath, inspectorName: name }} className="mt-5 block rounded-lg bg-primary px-4 py-3 text-center text-sm font-bold text-on-primary">{user?.role === 'buyer' ? 'Request inspection' : 'Log in as Buyer to hire'}</Link> : <p className="mt-4 text-sm text-secondary" role="status">Inspection requests are unavailable for this profile right now.</p>}<p className="mt-4 text-xs text-secondary">Inspection Partners are independent third parties, not REALTIQ employees. This request covers recorded inspection evidence and an observational report.</p></aside></div>
    </section>
  </main></PublicLayout>;
};
export default PublicInspectorProfilePage;
