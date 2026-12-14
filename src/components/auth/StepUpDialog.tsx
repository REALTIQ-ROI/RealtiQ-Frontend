import { useEffect, useState, type FormEvent } from 'react';
import type { BoundStepUpChallenge } from '../../hooks/useBoundStepUp';
import Button from '../ui/Button';
import ModalPortal from '../ui/ModalPortal';

interface StepUpDialogProps {
  challenge: BoundStepUpChallenge | null;
  busy: boolean;
  error: string | null;
  status?: { title: string; message: string } | null;
  retryAfterSeconds?: number;
  onCancel: () => void;
  onSubmit: (code: string) => Promise<boolean>;
}

const StepUpStatusDialog = ({ status }: { status: NonNullable<StepUpDialogProps['status']> }) => (
  <ModalPortal><div className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/50 p-4" role="presentation">
    <section role="dialog" aria-modal="true" aria-labelledby="step-up-status-title" aria-describedby="step-up-status-message" aria-live="polite" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
      <p className="text-xs font-bold uppercase tracking-widest text-secondary">Account security</p>
      <div className="mt-5 flex items-start gap-4">
        <span aria-hidden="true" className="material-symbols-outlined animate-spin text-3xl text-primary">progress_activity</span>
        <div>
          <h2 id="step-up-status-title" className="text-xl font-black">{status.title}</h2>
          <p id="step-up-status-message" className="mt-2 text-sm text-secondary">{status.message}</p>
        </div>
      </div>
    </section>
  </div></ModalPortal>
);

const StepUpChallengeForm = ({ challenge, busy, error, retryAfterSeconds = 0, onCancel, onSubmit }: StepUpDialogProps & { challenge: BoundStepUpChallenge }) => {
  const [code, setCode] = useState('');
  const [now, setNow] = useState(0);
  useEffect(() => {
    const initialTick = window.setTimeout(() => setNow(Date.now()), 0);
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { window.clearTimeout(initialTick); window.clearInterval(timer); };
  }, [challenge.challengeId]);

  const secondsLeft = now === 0 ? null : Math.max(0, Math.ceil((Date.parse(challenge.expiresAt) - now) / 1000));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const submittedCode = code;
    setCode('');
    await onSubmit(submittedCode);
  };

  return <ModalPortal><div className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/50 p-4" role="presentation">
    <section role="dialog" aria-modal="true" aria-labelledby="step-up-title" aria-describedby="step-up-description" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
      <p className="text-xs font-bold uppercase tracking-widest text-secondary">Account security</p>
      <h2 id="step-up-title" className="mt-2 text-2xl font-black">Confirm this action</h2>
      <p id="step-up-description" className="mt-2 text-sm text-secondary">{challenge.label}. Enter the current code from your authenticator app to continue. {secondsLeft === null ? 'Checking how long this confirmation remains available…' : `It expires in ${secondsLeft} seconds.`}</p>
      <form className="mt-5 space-y-3" onSubmit={(event) => void submit(event)}>
        <label className="block text-sm font-bold" htmlFor="step-up-code">6-digit code from your authenticator app</label>
        <input id="step-up-code" aria-label="6-digit code from your authenticator app" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} className="w-full rounded-lg border border-outline-variant/30 px-4 py-3 text-lg tracking-[0.3em] outline-none focus:ring-2 focus:ring-primary/20" placeholder="000000" />
        {error ? <p role="alert" className="text-sm text-error">{error}</p> : null}
        {retryAfterSeconds > 0 ? <p role="status" className="text-sm text-secondary">Wait {retryAfterSeconds} seconds before trying another code.</p> : null}
        {secondsLeft === 0 ? <p role="alert" className="text-sm text-error">This confirmation has expired. Close this window and start the action again.</p> : null}
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" disabled={busy} onClick={onCancel}>Cancel</Button>
          <Button type="submit" loading={busy} loadingLabel="Checking…" disabled={busy || retryAfterSeconds > 0 || code.length !== 6 || secondsLeft === null || secondsLeft === 0}>Confirm and continue</Button>
        </div>
      </form>
    </section>
  </div></ModalPortal>;
};

const StepUpDialog = (props: StepUpDialogProps) => props.challenge
  ? <StepUpChallengeForm key={props.challenge.challengeId} {...props} challenge={props.challenge} />
  : props.status ? <StepUpStatusDialog status={props.status} /> : null;

export default StepUpDialog;
