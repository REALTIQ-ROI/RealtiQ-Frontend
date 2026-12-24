import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { Property, TitleVerification } from '../../types';
import { TitleReviewNotice } from './OutstandingTitleReviews';

const property = { _id: 'property-1', titleVerification: { status: 'published' } } as Property;
const row = (status: TitleVerification['status'], verificationId: string) =>
  ({ verificationId, status, documentType: 'registered_survey' }) as TitleVerification;
const renderNotice = (rows: TitleVerification[] | null, canRead = true) => render(
  <MemoryRouter><TitleReviewNotice propertyId="property-1" property={property} rows={rows} canRead={canRead} /></MemoryRouter>,
);

describe('title review notice', () => {
  it('does not show an outstanding review for published or approved documents', () => {
    renderNotice([row('published', 'v1'), row('approved', 'v2')]);
    expect(screen.queryByText('Title documents awaiting legal review')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
  it('links only outstanding documents even when another is published', () => {
    renderNotice([row('published', 'v1'), row('under_review', 'v2')]);
    expect(screen.getByRole('link', { name: 'Review' })).toHaveAttribute('href', '/dashboard/admin/title-verifications?propertyId=property-1&verificationId=v2');
  });
  it('does not infer a pending review from missing inventory', () => {
    renderNotice(null);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
