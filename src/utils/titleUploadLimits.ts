export const validTitleUploadMaxBytes = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

export const formatTitleUploadLimit = (value: unknown): string | null => {
  if (!validTitleUploadMaxBytes(value)) return null;
  const mib = Math.round(value / (1024 * 1024));
  return mib > 0 ? `${mib} MiB` : `${value.toLocaleString()} bytes`;
};

export const titleUploadMimeLabels = (types: unknown): string => {
  if (!Array.isArray(types)) return '';
  const labels: Record<string, string> = { 'application/pdf': 'PDF', 'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/webp': 'WebP' };
  return types.flatMap((type: unknown) => typeof type === 'string' && labels[type] ? [labels[type]] : []).join(', ');
};
