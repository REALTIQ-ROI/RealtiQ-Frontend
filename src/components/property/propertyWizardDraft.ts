import { z } from 'zod';

export const PROPERTY_WIZARD_STEPS = 6;
const storageKey = (scope: string) => 'realtiq:property-wizard:v1:' + encodeURIComponent(scope);
const envelope = z.object({
  values: z.record(z.string(), z.unknown()),
  step: z.number().int().min(0).max(PROPERTY_WIZARD_STEPS - 1),
  privateFiles: z.boolean(),
});

export function readPropertyWizardDraft(scope: string) {
  try {
    const raw = localStorage.getItem(storageKey(scope));
    if (!raw) return null;
    const result = envelope.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch { return null; }
}

export function writePropertyWizardDraft(scope: string, draft: { values: Record<string, unknown>; step: number; privateFiles: boolean }) {
  try { localStorage.setItem(storageKey(scope), JSON.stringify(draft)); return true; }
  catch { return false; }
}

export function clearPropertyWizardDraft(scope: string) {
  try { localStorage.removeItem(storageKey(scope)); } catch { /* Storage may be unavailable. */ }
}
