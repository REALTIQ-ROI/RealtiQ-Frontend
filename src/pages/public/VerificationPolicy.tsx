import { Link, useParams } from 'react-router-dom';
import PublicLayout from '../../components/layout/PublicLayout';

// listing-v1 is versioned public content. If the approved criteria change, add a new slug and matching page; do not silently revise this version or read unapproved Admin policy values here.
const listingV1 = 'listing-v1';

const VerificationPolicy = () => {
  const { slug } = useParams<{ slug: string }>();

  if (slug !== listingV1) {
    return <PublicLayout>
      <section className="mx-auto max-w-3xl px-4 py-12 sm:px-8" aria-labelledby="verification-policy-not-found">
        <div className="rounded-2xl border border-outline-variant/20 bg-white p-6 shadow-sm sm:p-10">
          <p className="text-xs font-bold uppercase tracking-widest text-secondary">Verification policy</p>
          <h1 id="verification-policy-not-found" className="mt-2 text-3xl font-black">Policy not found</h1>
          <p className="mt-3 text-sm leading-6 text-secondary">This verification policy version is not available.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link className="rounded-lg bg-primary px-4 py-3 text-sm font-bold text-on-primary" to="/properties">Browse properties</Link>
            <Link className="rounded-lg border border-outline-variant/30 px-4 py-3 text-sm font-bold text-primary" to="/">Return home</Link>
          </div>
        </div>
      </section>
    </PublicLayout>;
  }

  return <PublicLayout>
    <article className="mx-auto max-w-4xl px-4 py-10 sm:px-8 sm:py-14" aria-labelledby="listing-verification-policy-title">
      <header className="rounded-2xl border border-outline-variant/15 bg-white p-6 shadow-sm sm:p-10">
        <p className="text-xs font-bold uppercase tracking-widest text-secondary">REALTIQ · {listingV1}</p>
        <h1 id="listing-verification-policy-title" className="mt-2 text-3xl font-black text-primary sm:text-4xl">Listing Verification Policy</h1>
        <p className="mt-4 max-w-3xl text-base leading-7 text-on-surface-variant">REALTIQ reviews the evidence submitted for a listing verification decision. A verification badge reflects that review. It is not a guarantee of title, ownership, property condition, value, or future performance.</p>
      </header>

      <div className="mt-6 space-y-6">
        <section className="rounded-2xl border border-outline-variant/15 bg-white p-6 shadow-sm sm:p-8" aria-labelledby="completed-properties-heading">
          <h2 id="completed-properties-heading" className="text-xl font-extrabold">Completed properties</h2>
          <p className="mt-2 text-sm leading-6 text-secondary">Submit at least 5 dated on-site photos covering:</p>
          <ul className="mt-3 list-disc space-y-2 pl-6 text-sm leading-6 text-on-surface-variant">
            <li>Exterior</li>
            <li>Living area</li>
            <li>Kitchen</li>
            <li>Bedroom or main room</li>
          </ul>
        </section>

        <section className="rounded-2xl border border-outline-variant/15 bg-white p-6 shadow-sm sm:p-8" aria-labelledby="off-plan-properties-heading">
          <h2 id="off-plan-properties-heading" className="text-xl font-extrabold">Off-plan properties</h2>
          <ul className="mt-3 list-disc space-y-2 pl-6 text-sm leading-6 text-on-surface-variant">
            <li>At least 3 renders.</li>
            <li>At least 2 dated on-site progress photos.</li>
          </ul>
        </section>

        <section className="rounded-2xl border border-outline-variant/15 bg-white p-6 shadow-sm sm:p-8" aria-labelledby="commercial-properties-heading">
          <h2 id="commercial-properties-heading" className="text-xl font-extrabold">Commercial properties</h2>
          <p className="mt-2 text-sm leading-6 text-secondary">Depending on the listing type and status, a commercial review may also require evidence for:</p>
          <ul className="mt-3 list-disc space-y-2 pl-6 text-sm leading-6 text-on-surface-variant">
            <li>Commercial floor plans</li>
            <li>Approved building plan</li>
            <li>Parking capacity</li>
          </ul>
          <p className="mt-3 text-sm leading-6 text-secondary">Required evidence varies by listing type and status. Commercial requirements do not automatically apply to residential listings.</p>
        </section>

        <section className="rounded-2xl border border-outline-variant/15 bg-white p-6 shadow-sm sm:p-8" aria-labelledby="evidence-review-heading">
          <h2 id="evidence-review-heading" className="text-xl font-extrabold">Evidence review</h2>
          <p className="mt-2 text-sm leading-6 text-on-surface-variant">Reviewers assess submitted identity, authority to sell, address, and the property evidence applicable to the listing. Private evidence and reviewer notes are not displayed on this page.</p>
        </section>
      </div>

      <nav className="mt-8 flex flex-wrap gap-3" aria-label="Return to REALTIQ">
        <Link className="rounded-lg bg-primary px-4 py-3 text-sm font-bold text-on-primary" to="/properties">Browse properties</Link>
        <Link className="rounded-lg border border-outline-variant/30 px-4 py-3 text-sm font-bold text-primary" to="/">Return home</Link>
      </nav>
    </article>
  </PublicLayout>;
};

export default VerificationPolicy;
