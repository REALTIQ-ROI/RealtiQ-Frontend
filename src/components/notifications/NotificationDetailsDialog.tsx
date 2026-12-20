import { useEffect, useRef, type ReactNode } from 'react';
import ModalPortal from '../ui/ModalPortal';
import type { RealtiqNotification } from '../../types';

export default function NotificationDetailsDialog({ notification, onClose, children }: {
  notification: RealtiqNotification; onClose: () => void; children?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement as HTMLElement | null;
    dialog?.showModal();
    return () => { dialog?.close(); previous?.focus(); };
  }, []);
  return <ModalPortal><dialog ref={ref} aria-labelledby="notification-detail-title"
    className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-outline-variant/20 bg-white p-0 text-on-surface shadow-2xl backdrop:bg-black/45"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header className="flex items-start justify-between gap-4 border-b border-outline-variant/20 bg-surface-container-low p-5">
      <div><p className="text-xs font-bold uppercase tracking-wider text-secondary">Notification</p>
        <h2 id="notification-detail-title" className="mt-1 text-xl font-bold">{notification.title}</h2></div>
      <button type="button" onClick={onClose} aria-label="Close notification details" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border bg-white"><span aria-hidden="true" className="material-symbols-outlined">close</span></button>
    </header>
    <div className="space-y-4 p-5">
      <p className="whitespace-pre-wrap text-sm leading-6">{notification.body}</p>
      <time className="block text-xs text-secondary" dateTime={notification.createdAt}>{new Date(notification.createdAt).toLocaleString()}</time>
      {children}
    </div>
  </dialog></ModalPortal>;
}
