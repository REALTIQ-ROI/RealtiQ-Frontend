import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export default function FilterDrawer({ open, title = 'Filters', onClose, onClear, children, footer, className = '', closeLabel = 'Close filters' }: {
  open: boolean; title?: string; onClose: () => void; onClear?: () => void; children: ReactNode; footer?: ReactNode; className?: string; closeLabel?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open) return;
    const dialog = ref.current;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    dialog?.showModal();
    document.body.style.overflow = 'hidden';
    return () => { dialog?.close(); document.body.style.overflow = overflow; previous?.focus(); };
  }, [open]);
  if (!open) return null;
  return createPortal(<dialog ref={ref} className={`catalogue-drawer ${className}`} aria-label={title} onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === event.currentTarget) { const box = event.currentTarget.getBoundingClientRect(); if (event.clientX < box.left || event.clientX > box.right) onClose(); } }}>
    <header className="flex shrink-0 items-center justify-between gap-3 border-b border-outline-variant/20 p-5"><h2 className="text-lg font-black">{title}</h2><div className="flex items-center gap-3">{onClear ? <button type="button" onClick={onClear} className="text-sm font-bold underline">Clear All</button> : null}<button type="button" onClick={onClose} className="grid h-11 w-11 place-items-center rounded-lg hover:bg-surface-container-low" aria-label={closeLabel}><span className="material-symbols-outlined">close</span></button></div></header>
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
    {footer ? <footer className="shrink-0 border-t border-outline-variant/20 bg-surface-container-lowest p-4">{footer}</footer> : null}
  </dialog>, document.body);
}
