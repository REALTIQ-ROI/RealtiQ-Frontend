import './property-details-skeleton.css';

export const SkeletonBlock = ({ className = '' }: { className?: string }) =>
  <div className={`property-skeleton-block rounded-md ${className}`} />;

const PropertyDetailsSkeleton = () => (
  <section
    className="mx-auto max-w-7xl space-y-8 px-4 sm:space-y-10 sm:px-6 lg:px-8"
    aria-busy="true"
    aria-label="Loading property details"
  >
    <span className="sr-only" role="status">Loading property details…</span>
    <div aria-hidden="true" className="space-y-4">
      <SkeletonBlock className="mt-5 h-4 w-40" />
      <SkeletonBlock className="h-[280px] w-full rounded-xl sm:h-[400px] md:h-[560px]" />
      <div className="flex gap-2 overflow-hidden">
        {Array.from({ length: 6 }, (_, index) => <SkeletonBlock key={index} className="h-14 w-20 shrink-0 rounded-lg" />)}
      </div>
    </div>
    <div aria-hidden="true" className="grid min-w-0 grid-cols-1 gap-8 lg:grid-cols-3 lg:gap-12">
      <div className="min-w-0 space-y-10 lg:col-span-2">
        <div className="space-y-4">
          <div className="flex gap-2"><SkeletonBlock className="h-6 w-24 rounded-full" /><SkeletonBlock className="h-6 w-20 rounded-full" /></div>
          <SkeletonBlock className="h-10 w-4/5 md:h-14" />
          <SkeletonBlock className="h-5 w-1/2" />
          <div className="flex flex-wrap gap-3">
            {Array.from({ length: 3 }, (_, index) => <SkeletonBlock key={index} className="h-12 w-24 rounded-lg" />)}
          </div>
          <div className="flex flex-wrap gap-3">
            {Array.from({ length: 3 }, (_, index) => <button key={index} type="button" disabled tabIndex={-1} className="property-skeleton-block h-10 w-28 rounded-lg" />)}
          </div>
        </div>
        {Array.from({ length: 2 }, (_, index) => (
          <div key={index} className="space-y-3">
            <SkeletonBlock className="mb-4 h-7 w-40" />
            <SkeletonBlock className="h-4 w-full" />
            <SkeletonBlock className="h-4 w-full" />
            <SkeletonBlock className="h-4 w-3/4" />
          </div>
        ))}
      </div>
      <div className="space-y-4 rounded-xl border border-outline-variant/20 p-5">
        <SkeletonBlock className="h-8 w-3/4" />
        <SkeletonBlock className="h-4 w-1/2" />
        {Array.from({ length: 3 }, (_, index) => <button key={index} type="button" disabled tabIndex={-1} className="property-skeleton-block h-12 w-full rounded-lg" />)}
      </div>
    </div>
  </section>
);

export default PropertyDetailsSkeleton;
