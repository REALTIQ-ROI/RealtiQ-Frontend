type MapPoint = { lat: number; lng: number };

const EARTH_RADIUS_KM = 6371;
const radians = (degrees: number) => degrees * Math.PI / 180;

const distanceKm = (a: MapPoint, b: MapPoint) => {
  const lat = radians(b.lat - a.lat);
  const lng = radians(b.lng - a.lng);
  const h = Math.sin(lat / 2) ** 2 +
    Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(lng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
};

/** Frame a nearby group of up to five listings, with at least 10 km of context. */
export const portfolioMapBounds = (points: MapPoint[]) => {
  if (!points.length) return null;
  const sorted = [...points].sort((a, b) => a.lat - b.lat || a.lng - b.lng);
  let group = sorted;
  if (sorted.length > 5) {
    let bestDistance = Infinity;
    for (const anchor of sorted) {
      const nearby = sorted.map((point) => ({ point, distance: distanceKm(anchor, point) }))
        .sort((a, b) => a.distance - b.distance).slice(0, 5);
      const total = nearby.reduce((sum, entry) => sum + entry.distance, 0);
      if (total < bestDistance) {
        bestDistance = total;
        group = nearby.map((entry) => entry.point);
      }
    }
  }
  const center = group.reduce((sum, point) => ({
    lat: sum.lat + point.lat / group.length,
    lng: sum.lng + point.lng / group.length,
  }), { lat: 0, lng: 0 });
  const latRadius = 10 / EARTH_RADIUS_KM * 180 / Math.PI;
  const lngRadius = latRadius / Math.max(0.01, Math.cos(radians(center.lat)));
  return {
    west: Math.max(-180, Math.min(center.lng - lngRadius, ...group.map((point) => point.lng))),
    east: Math.min(180, Math.max(center.lng + lngRadius, ...group.map((point) => point.lng))),
    south: Math.max(-85, Math.min(center.lat - latRadius, ...group.map((point) => point.lat))),
    north: Math.min(85, Math.max(center.lat + latRadius, ...group.map((point) => point.lat))),
  };
};
