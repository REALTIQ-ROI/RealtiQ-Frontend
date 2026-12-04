import { Link } from 'react-router-dom';

export const isVerificationPolicyPath = (value: unknown): value is string =>
  typeof value === 'string' && /^\/verification-policy\/[A-Za-z0-9_-]{1,80}$/.test(value);

const ListingVerificationPolicyLink = ({
  policyPath,
  policyReference,
}: {
  policyPath?: string | null;
  policyReference?: string | null;
}) => {
  if (!isVerificationPolicyPath(policyPath)) return null;

  return <p className="text-sm text-secondary">
    <Link className="font-semibold text-primary underline underline-offset-2" to={policyPath}>
      Listing Verification Policy{policyReference ? ` · ${policyReference}` : ''}
    </Link>
  </p>;
};

export default ListingVerificationPolicyLink;
