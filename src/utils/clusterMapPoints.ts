type MapPoint = { lat: number; lng: number };

/** Group nearby markers in screen space so clusters change with map zoom. */
export const clusterMapPoints = <T,>(items: T[], position: (item: T) => MapPoint, zoom: number) => {
  const scale = 256 * 2 ** Math.max(0, Math.min(22, zoom));
  const radius = 48;
  const cells = new Map<string, number[]>();
  const groups: Array<{ x: number; y: number; lat: number; lng: number; items: T[] }> = [];
  for (const item of items) {
    const { lat, lng } = position(item);
    const sin = Math.sin(Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI / 180);
    const x = (lng + 180) / 360 * scale;
    const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale;
    const cx = Math.floor(x / radius);
    const cy = Math.floor(y / radius);
    let match: number | undefined;
    let best = radius * radius;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const index of cells.get(`${cx + dx}:${cy + dy}`) ?? []) {
        const group = groups[index];
        const distance = (group.x - x) ** 2 + (group.y - y) ** 2;
        if (distance <= best) { best = distance; match = index; }
      }
    }
    if (match !== undefined) {
      const group = groups[match];
      const count = group.items.length;
      group.lat = (group.lat * count + lat) / (count + 1);
      group.lng = (group.lng * count + lng) / (count + 1);
      group.items.push(item);
    } else {
      const index = groups.length;
      groups.push({ x, y, lat, lng, items: [item] });
      const key = `${cx}:${cy}`;
      cells.set(key, [...(cells.get(key) ?? []), index]);
    }
  }
  return groups;
};
