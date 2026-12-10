import { useEffect, useRef, type ReactNode } from 'react';
import ModalPortal from '../ui/ModalPortal';

const SettingsDialog = ({ title, description, onClose, children }: {
  title: string;
  description: string;
  onClose: () => void;
  children: ReactNode;
}) => {
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.querySelectorAll('[aria-modal="true"]').length !== 1) return;
      if (event.key === 'Escape') onCloseRef.current();
      if (event.key === 'Tab') {
        const controls = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])') ?? []);
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
      previousFocus?.focus();
    };
  }, []);

  return <ModalPortal>
    <div className="fixed inset-0 z-[1800] flex items-center justify-center bg-black/50 p-3 backdrop-blur-[2px] sm:p-6" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && document.querySelectorAll('[aria-modal="true"]').length === 1) onClose();
    }}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="account-settings-dialog-title" aria-describedby="account-settings-dialog-description" className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-surface shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-outline-variant/20 px-5 py-4 sm:px-7">
          <div>
            <h2 id="account-settings-dialog-title" className="text-xl font-bold text-primary">{title}</h2>
            <p id="account-settings-dialog-description" className="mt-1 text-sm text-secondary">{description}</p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close settings" className="rounded-lg p-2 text-secondary transition-colors hover:bg-surface-container-low hover:text-primary focus:outline-none focus:ring-2 focus:ring-primary">
            <span className="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </header>
        <div className="min-h-0 overflow-y-auto p-3 sm:p-6">{children}</div>
      </section>
    </div>
  </ModalPortal>;
};

export default SettingsDialog;
