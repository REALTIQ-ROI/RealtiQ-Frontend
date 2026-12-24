export type ProjectPin = { latitude: number; longitude: number };

/** Read both historical UI coordinates and the canonical API representation. */
export const readProjectPin = (value: unknown): ProjectPin | null => {
  if (!value || typeof value !== 'object') return null;
  const pin = value as Record<string, unknown>;
  const latitude = pin.latitude ?? pin.lat;
  const longitude = pin.longitude ?? pin.lng;
  if (typeof latitude !== 'number' || typeof longitude !== 'number' ||
      !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
};
