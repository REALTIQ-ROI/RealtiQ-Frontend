import { SkeletonBlock } from './PropertyDetailsSkeleton';

const OwnerPropertyDetailsSkeleton = () => (
  <section aria-busy="true" aria-label="Loading private property details" className="space-y-8">
    <span className="sr-only" role="status">Loading private property details…</span>
    <div aria-hidden="true" className="space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="space-y-3">
          <SkeletonBlock className="h-6 w-32 rounded-full" />
          <SkeletonBlock className="h-11 w-64 max-w-full" />
          <SkeletonBlock className="h-5 w-48 max-w-full" />
        </div>
        <div className="flex flex-wrap gap-3">
          {Array.from({ length: 3 }, (_, index) => <button key={index} type="button" disabled tabIndex={-1} className="property-skeleton-block h-12 w-32 rounded-lg" />)}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-4">
        {Array.from({ length: 3 }, (_, index) => (
          <div key={index} className={`space-y-4 rounded-xl border border-outline-variant/20 p-6 ${index === 0 ? 'md:col-span-2' : ''}`}>
            <SkeletonBlock className="h-4 w-24" />
            <SkeletonBlock className="h-10 w-20" />
            <SkeletonBlock className="h-3 w-32" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-12">
        <div className="space-y-6 lg:col-span-8">
          <SkeletonBlock className="aspect-[16/9] w-full rounded-xl" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {Array.from({ length: 3 }, (_, index) => <SkeletonBlock key={index} className="h-28 rounded-xl" />)}
          </div>
          <SkeletonBlock className="h-6 w-40" />
          <SkeletonBlock className="h-4 w-full" />
          <SkeletonBlock className="h-4 w-3/4" />
        </div>
        <div className="space-y-4 lg:col-span-4">
          <SkeletonBlock className="h-7 w-36" />
          <SkeletonBlock className="h-32 w-full rounded-xl" />
          <SkeletonBlock className="h-32 w-full rounded-xl" />
        </div>
      </div>
    </div>
  </section>
);

export default OwnerPropertyDetailsSkeleton;
