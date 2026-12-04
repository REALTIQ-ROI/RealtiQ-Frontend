import { useSearchParams } from 'react-router-dom';
import PublicLayout from '../../components/layout/PublicLayout';
import PageNotice from '../../components/ui/PageNotice';
import { paymentService } from '../../services/paymentService';

const Checkout = () => {
  const [searchParams] = useSearchParams();
  const propertyId = searchParams.get('propertyId') ?? paymentService.getPendingPaymentPropertyId();

  return (
    <PublicLayout>
      <PageNotice
        title={propertyId ? 'Outright checkout unavailable' : 'Checkout'}
        description={propertyId
          ? 'We could not start payment for this property. Your selection has been kept. Please try again or contact support.'
          : 'Select a property before starting checkout.'}
        actionLabel={propertyId ? 'Open Property' : 'Browse Properties'}
        actionTo={propertyId ? `/properties/${encodeURIComponent(propertyId)}` : '/properties'}
      />
    </PublicLayout>
  );
};

export default Checkout;
