import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { PayoutBank } from '../../types/payoutBank';

interface Props {
  banks: PayoutBank[];
  value: string;
  onChange: (code: string) => void;
  disabled?: boolean;
  className?: string;
}

const PayoutBankSelector = ({ banks, value, onChange, disabled, className = '' }: Props) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const labelId = useId();
  const listId = useId();
  const selected = banks.find((bank) => bank.code === value);
  const matches = banks.filter((bank) => bank.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const isOpen = open && !disabled;

  useEffect(() => {
    if (isOpen) searchRef.current?.focus();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnFocusOutside = (event: FocusEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOnFocusOutside);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOnFocusOutside);
    };
  }, [isOpen]);

  const show = () => {
    if (disabled || !banks.length) return;
    setQuery('');
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };
  const select = (bank: PayoutBank) => {
    onChange(bank.code);
    close();
  };
  const focusOption = (index: number) => {
    const options = rootRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]');
    options?.[Math.max(0, Math.min(index, options.length - 1))]?.focus();
  };
  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') { event.preventDefault(); close(); }
    if (event.key === 'ArrowDown') { event.preventDefault(); focusOption(0); }
    if (event.key === 'Enter' && matches.length) { event.preventDefault(); select(matches[0]); }
  };
  const onOptionKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === 'Escape') { event.preventDefault(); close(); }
    if (event.key === 'ArrowDown') { event.preventDefault(); focusOption(index + 1); }
    if (event.key === 'ArrowUp') { event.preventDefault(); if (index === 0) searchRef.current?.focus(); else focusOption(index - 1); }
    if (event.key === 'Home') { event.preventDefault(); focusOption(0); }
    if (event.key === 'End') { event.preventDefault(); focusOption(matches.length - 1); }
  };

  return <div ref={rootRef} className={`relative min-w-0 text-sm ${className}`}>
    <span id={labelId} className="block font-semibold">Choose your bank</span>
    <button
      ref={triggerRef}
      type="button"
      role="combobox"
      aria-labelledby={labelId}
      aria-haspopup="listbox"
      aria-controls={listId}
      aria-expanded={isOpen}
      disabled={disabled || !banks.length}
      onClick={() => isOpen ? close() : show()}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); show(); }
      }}
      className="mt-2 flex w-full items-center justify-between gap-3 rounded-lg border border-outline-variant/40 bg-surface px-3 py-3 text-left font-normal text-on-surface shadow-sm transition-colors hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
    >
      <span className={`truncate ${selected ? '' : 'text-secondary'}`}>{selected?.name ?? 'Select your bank'}</span>
      <span className="material-symbols-outlined shrink-0 text-lg text-secondary" aria-hidden="true">expand_more</span>
    </button>
    {isOpen ? <div className="absolute inset-x-0 top-full z-30 mt-2 overflow-hidden rounded-xl border border-outline-variant/30 bg-surface shadow-xl">
      <div className="border-b border-outline-variant/20 p-2">
        <label className="sr-only" htmlFor={`${listId}-search`}>Search banks</label>
        <div className="flex items-center gap-2 rounded-lg bg-surface-container-low px-3">
          <span className="material-symbols-outlined text-lg text-secondary" aria-hidden="true">search</span>
          <input ref={searchRef} id={`${listId}-search`} type="search" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={onSearchKeyDown} placeholder="Search banks" autoComplete="off" className="w-full min-w-0 bg-transparent py-3 font-normal text-on-surface outline-none placeholder:text-secondary" />
        </div>
      </div>
      <div id={listId} role="listbox" aria-labelledby={labelId} className="max-h-56 overflow-y-auto p-1">
        {matches.length ? matches.map((bank, index) => <button key={bank.code} type="button" role="option" aria-selected={bank.code === value} onClick={() => select(bank)} onKeyDown={(event) => onOptionKeyDown(event, index)} className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left font-normal text-on-surface hover:bg-surface-container-low focus-visible:bg-surface-container-low focus-visible:outline-none">
          <span className="truncate">{bank.name}</span>
          {bank.code === value ? <span className="material-symbols-outlined text-lg text-primary" aria-hidden="true">check</span> : null}
        </button>) : <p className="px-3 py-4 text-sm text-secondary">No matching banks. Try another name.</p>}
      </div>
    </div> : null}
  </div>;
};

export default PayoutBankSelector;
