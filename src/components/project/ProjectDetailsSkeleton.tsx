import { SkeletonBlock } from '../property/PropertyDetailsSkeleton';

const ProjectDetailsSkeleton = () => (
  <section aria-busy="true" aria-label="Loading project details" className="space-y-8">
    <span className="sr-only" role="status">Loading project details…</span>
    <div aria-hidden="true" className="space-y-8">
      <div className="space-y-3">
        <SkeletonBlock className="h-4 w-36" />
        <SkeletonBlock className="h-6 w-24 rounded-full" />
        <SkeletonBlock className="h-11 w-2/3 md:h-14" />
        <SkeletonBlock className="h-5 w-1/3" />
        <SkeletonBlock className="h-4 w-4/5" />
        <button type="button" disabled tabIndex={-1} className="property-skeleton-block h-12 w-44 rounded-lg" />
      </div>
      <div className="grid h-[300px] grid-cols-12 gap-3 sm:h-[440px] lg:h-[560px]">
        <SkeletonBlock className="col-span-12 rounded-xl lg:col-span-8" />
        <div className="hidden grid-cols-2 gap-3 lg:col-span-4 lg:grid">
          {Array.from({ length: 4 }, (_, index) => <SkeletonBlock key={index} className="rounded-xl" />)}
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="space-y-3 rounded-xl border border-outline-variant/20 p-5">
            <SkeletonBlock className="h-4 w-24" /><SkeletonBlock className="h-7 w-32" />
          </div>
        ))}
      </div>
      <div className="space-y-3">
        <SkeletonBlock className="h-7 w-40" />
        <SkeletonBlock className="h-4 w-full" />
        <SkeletonBlock className="h-4 w-4/5" />
      </div>
    </div>
  </section>
);

export default ProjectDetailsSkeleton;
