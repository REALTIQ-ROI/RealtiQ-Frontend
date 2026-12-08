interface MapSearchToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  className: string;
}

const MapSearchToggle = ({ checked, onChange, className }: MapSearchToggleProps) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className={`absolute z-[1001] inline-flex min-h-11 items-center gap-3 rounded-lg bg-surface-container-lowest px-4 py-3 text-xs font-bold shadow focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${className}`}
  >
    <span
      aria-hidden="true"
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${checked ? 'bg-primary' : 'bg-outline-variant'}`}
    >
      <span className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-4' : 'translate-x-0'}`} />
    </span>
    <span>Search as I Move the Map</span>
  </button>
);

export default MapSearchToggle;
