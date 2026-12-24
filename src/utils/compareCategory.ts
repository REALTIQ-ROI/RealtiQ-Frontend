import type { Property } from '../types';
import type { CompareCategory } from '../services/compareService';
import { effectiveCanonicalValue } from './propertyVocabulary';

// Keep these groups aligned with the comparison service's canonical categories.
export function comparisonCategory(property: Property): CompareCategory | null {
  const value = effectiveCanonicalValue(property, 'category') ?? property.category;
  if (value === 'houses' || value === 'flats_apartments' || value === 'residential') return 'residential';
  if (value === 'commercial_buildings' || value === 'commercial') return 'commercial';
  return null;
}
