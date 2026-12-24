import { describe, expect, it } from 'vitest';
import { formatTitleUploadLimit, validTitleUploadMaxBytes } from './titleUploadLimits';
import { validateTitleUploadFile } from './titleUploadStepUp';

describe('title upload limits', () => {
  it('uses the returned bytes for display and validation', () => {
    expect(formatTitleUploadLimit(10485760)).toBe('10 MiB');
    expect(formatTitleUploadLimit(2097152)).toBe('2 MiB');
    const file = new File(['12345'], 'title.pdf', { type: 'application/pdf' });
    expect(validateTitleUploadFile(file, { maxBytes: 4, allowedMimeTypes: ['application/pdf'] })).toMatch(/no larger/);
    expect(validateTitleUploadFile(file, { maxBytes: 5, allowedMimeTypes: ['application/pdf'] })).toBeNull();
    expect(validateTitleUploadFile(file, { maxBytes: 5, allowedMimeTypes: ['image/png'] })).toMatch(/supported/);
  });
  it.each([null, undefined, 0, '10', NaN, Infinity, -1, 1.5])('rejects invalid bytes %s', (value) => {
    expect(validTitleUploadMaxBytes(value)).toBe(false);
    expect(formatTitleUploadLimit(value)).toBeNull();
  });
});
