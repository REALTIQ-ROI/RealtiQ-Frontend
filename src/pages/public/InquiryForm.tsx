import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import PublicLayout from '../../components/layout/PublicLayout';
import InquiryFormComponent from '../../components/forms/InquiryForm';
import InquiryPropertySelector, { type InquiryProperty } from '../../components/forms/InquiryPropertySelector';
import { inquiryService } from '../../services/inquiryService';
import { propertyService } from '../../services/propertyService';
import type { CreateInquiryPayload } from '../../types';
import { useAuth } from '../../contexts/AuthContext';

const InquiryForm = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const propertyId = searchParams.get('propertyId') ?? '';
  const { activeProfile } = useAuth();
  const [selected, setSelected] = useState<InquiryProperty | null>(null);
  const selectedRef = useRef<InquiryProperty | null>(null);
  const [resolving, setResolving] = useState(Boolean(propertyId));
  const [selectionError, setSelectionError] = useState('');
  const [choosing, setChoosing] = useState(false);

  useEffect(() => {
    if (propertyId && selectedRef.current?._id === propertyId) return;
    let current = true;
    selectedRef.current = null;
    setSelected(null); setSelectionError(''); setChoosing(false);
    if (!propertyId) { setResolving(false); return; }
    setResolving(true);
    void propertyService.getPublicProperty(propertyId).then((property) => {
      if (!current) return;
      selectedRef.current = property; setSelected(property);
    }).catch(() => {
      if (current) setSelectionError('The linked property could not be loaded. Please select a property below.');
    }).finally(() => { if (current) setResolving(false); });
    return () => { current = false; };
  }, [propertyId]);

  const selectProperty = (property: InquiryProperty) => {
    selectedRef.current = property;
    setSelected(property); setSelectionError('');
    const next = new URLSearchParams(searchParams);
    next.set('propertyId', property._id);
    setSearchParams(next, { replace: true });
  };

  const submitInquiry = async (payload: CreateInquiryPayload) => {
    await inquiryService.createInquiry(payload);
    toast.success('Inquiry submitted successfully');
    void navigate('/inquiry-success');
  };

  return <PublicLayout>
    <section className="mx-auto max-w-xl px-4 py-10 sm:px-8">
      <h1 className="mb-4 font-headline text-4xl font-extrabold">Property Inquiry</h1>
      <p className="mb-6 text-secondary">Select a property and send your inquiry to its listing contact.</p>
      <div className="space-y-6 rounded-xl border border-outline-variant/20 bg-surface-container-lowest p-4 sm:p-6">
        {selectionError ? <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{selectionError}</p> : null}
        {resolving ? <p role="status" className="text-sm text-secondary">Loading selected property…</p> :
          <InquiryPropertySelector key={selected?._id ?? 'unselected'} selected={selected} onSelect={selectProperty} onChoosingChange={setChoosing} />}
        <div className="border-t border-outline-variant/20 pt-5">
          <h2 className="mb-4 text-lg font-bold">Inquiry details</h2>
          <InquiryFormComponent propertyId={selected?._id} submitDisabled={choosing || resolving} onSubmitInquiry={submitInquiry} allowLeadUpdatesOptIn={activeProfile?.kind === 'buyer'} />
        </div>
      </div>
    </section>
  </PublicLayout>;
};

export default InquiryForm;
