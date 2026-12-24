export interface PropertyAddressParts {
  gatedEstate?: boolean | string;
  streetAddress?: string;
  houseNumber?: string;
  unitOrFlatNumber?: string;
  estateAccessStreet?: string;
  estateInternalStreet?: string;
  estateHouseUnitNumber?: string;
}

export const formatCanonicalPropertyAddress = (parts: PropertyAddressParts): string => {
  const components = parts.gatedEstate === true || parts.gatedEstate === 'true'
    ? [parts.estateAccessStreet, parts.estateInternalStreet, parts.estateHouseUnitNumber]
    : [parts.streetAddress, parts.houseNumber, parts.unitOrFlatNumber];
  return components.map(value => value?.trim()).filter(Boolean).join(', ');
};

export const addressFromCanonicalFields = (fields?: Record<string, unknown> | null): string => {
  if (!fields) return '';
  const text = (key: string) => typeof fields[key] === 'string' ? fields[key] as string : undefined;
  return formatCanonicalPropertyAddress({
    gatedEstate: fields.gatedEstate === true,
    streetAddress: text('streetAddress'), houseNumber: text('houseNumber'), unitOrFlatNumber: text('unitOrFlatNumber'),
    estateAccessStreet: text('estateAccessStreet'), estateInternalStreet: text('estateInternalStreet'), estateHouseUnitNumber: text('estateHouseUnitNumber'),
  });
};
