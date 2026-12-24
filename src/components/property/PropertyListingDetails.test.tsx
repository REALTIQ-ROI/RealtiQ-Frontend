import { describe, expect, it } from 'vitest';
import { propertyDetailSections } from './PropertyListingDetails';
import { parseCanonicalInput, type CanonicalFieldDefinition } from '../../utils/canonicalFieldRegistry';

const keys = (context: Partial<Parameters<typeof propertyDetailSections>[0]> = {}) =>
  propertyDetailSections({ category: '', propertyType: '', stage: '', completedBeforeHandover: false, bedrooms: '', ...context })
    .flatMap((section) => section.fields.map((field) => field.key));

describe('property listing details', () => {
  it('shows terrace, shared-building and bedroom details only in the relevant context', () => {
    expect(keys()).not.toContain('terraceFloors');
    expect(keys()).not.toContain('allBedroomsEnSuite');
    expect(keys({ propertyType: 'terraced_house', bedrooms: '2' })).toEqual(expect.arrayContaining(['terraceFloors', 'allBedroomsEnSuite']));
    expect(keys({ category: 'flats_apartments' })).toContain('wholeBuildingFootprint');
  });

  it('shows delivery details for active construction or unfinished properties being completed', () => {
    expect(keys({ stage: 'off_plan' })).toContain('constructionMilestone');
    expect(keys({ stage: 'Semi-finished (Advanced Shell / Lock-up)' })).toContain('completedBeforeHandover');
    expect(keys({ stage: 'Uncompleted building' })).not.toContain('projectedHandoverMonth');
    expect(keys({ stage: 'Uncompleted building', completedBeforeHandover: true })).toContain('projectedHandoverMonth');
    expect(keys({ stage: 'Newly built', completedBeforeHandover: true })).not.toContain('constructionStart');
    expect(keys({ hasArchitecturalStyle: true })).not.toContain('architecturalStyleOther');
  });

  it('preserves explicit no-charge and not-started values', () => {
    const field = (dataType: string, kind: CanonicalFieldDefinition['kind']): CanonicalFieldDefinition => ({ key: 'test', label: 'Test', entities: ['property'], inherits: false, dataType, kind });
    expect(parseCanonicalInput(field('money_or_none', 'decimal'), 'none')).toEqual({ ok: true, value: 'none' });
    expect(parseCanonicalInput(field('money_or_none', 'decimal'), '1.5').ok).toBe(false);
    expect(parseCanonicalInput(field('month_or_not_started', 'json'), 'Not started')).toEqual({ ok: true, value: 'Not started' });
    expect(parseCanonicalInput(field('month_or_not_started', 'json'), '2027-11')).toEqual({ ok: true, value: '2027-11' });
    expect(parseCanonicalInput(field('month_or_not_started', 'json'), '2027-13').ok).toBe(false);
  });
});
