import { useState, type KeyboardEvent, type ReactNode } from 'react';
import type { AdminPolicyField } from '../../services/adminPolicyRegistry';
import { createPolicyFieldDraft, POLICY_NULL_SENTINEL, POLICY_VALUE_SENTINEL } from '../../services/adminPolicyForm';

interface AdminPolicyValueEditorProps {
  fields: readonly AdminPolicyField[];
  value: Record<string, unknown>;
  onChange: (path: Array<string | number>, value: unknown) => void;
  disabled?: boolean;
  enumOptions?: Record<string, readonly { value: string; label: string; disabled?: boolean }[]>;
  fieldOptions?: Record<string, readonly { value: string; label: string; disabled?: boolean }[]>;
  fieldOptionMessages?: Record<string, string>;
  disabledFieldOptions?: readonly string[];
}

const inputClass = 'mt-1 w-full rounded-lg border border-outline-variant/30 bg-white px-3 py-2 text-sm';

const readAtPath = (root: unknown, path: Array<string | number>): unknown => path.reduce<unknown>((current, part) => {
  if (Array.isArray(current) && typeof part === 'number') return current[part];
  if (typeof current === 'object' && current !== null && typeof part === 'string') return (current as Record<string, unknown>)[part];
  return undefined;
}, root);

const currencyForMoneyField = (root: unknown, path: Array<string | number>, fixedCurrency?: 'NGN' | 'USD') => {
  if (fixedCurrency) return fixedCurrency;
  for (let index = path.length - 1; index >= 0; index -= 1) {
    const scope = readAtPath(root, path.slice(0, index));
    if (typeof scope === 'object' && scope !== null && !Array.isArray(scope)) {
      const currency = (scope as Record<string, unknown>).currency;
      if (currency === 'NGN' || currency === 'USD') return currency;
    }
  }
  return undefined;
};

const moneyCurrencyName = (currency: string) => currency === 'NGN' ? 'Naira (₦)' : currency === 'USD' ? 'US dollars ($)' : currency;

const humanize = (value: string) => value
  .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
  .replace(/[_-]+/g, ' ')
  .replace(/^./, (first) => first.toUpperCase());

const dateInputValue = (value: string) => value.match(/^(\d{4}-\d{2}-\d{2})(?:$|T)/)?.[1] ?? '';
const dateInputDateTime = (value: string) => value ? `${value}T00:00:00.000Z` : '';
const dateTimeLocalInputValue = (value: string) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const dateTimeLocalInputDateTime = (value: string) => {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
};

interface SearchableSelectProps {
  value: string;
  options: readonly { value: string; label: string; disabled?: boolean }[];
  label: string;
  disabled: boolean;
  describedBy?: string;
  message?: string;
  onChange: (value: string) => void;
}

const SearchableSelect = ({ value, options, label, disabled, describedBy, message, onChange }: SearchableSelectProps) => {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const selected = options.find((option) => option.value === value);
  const filtered = options.filter((option) => option.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const listboxId = `choices-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const choose = (option: SearchableSelectProps['options'][number]) => {
    if (option.disabled) return;
    onChange(option.value);
    setQuery('');
    setOpen(false);
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((current) => Math.min(current + 1, Math.max(filtered.length - 1, 0)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((current) => Math.max(0, current - 1));
    } else if (event.key === 'Enter' && open && filtered[activeIndex]) {
      event.preventDefault();
      choose(filtered[activeIndex]);
    } else if (event.key === 'Escape') {
      setOpen(false);
      setQuery('');
    }
  };

  return <div className="relative">
    <input
      className={inputClass}
      type="search"
      role="combobox"
      aria-label={label}
      aria-autocomplete="list"
      aria-expanded={open && filtered.length > 0}
      aria-controls={listboxId}
      aria-describedby={describedBy}
      autoComplete="off"
      disabled={disabled}
      placeholder={options.length ? 'Search by name' : 'Approved state choices are unavailable'}
      value={open ? query : selected?.label ?? (value ? 'Saved state is no longer in the approved list' : '')}
      onFocus={() => { if (options.length) { setQuery(''); setOpen(true); } }}
      onBlur={(event) => { if (!event.currentTarget.parentElement?.contains(event.relatedTarget as Node | null)) setOpen(false); }}
      onChange={(event) => {
        const nextQuery = event.target.value;
        setQuery(nextQuery);
        setOpen(true);
        setActiveIndex(0);
        const exact = options.find((option) => option.label.toLocaleLowerCase() === nextQuery.trim().toLocaleLowerCase());
        onChange(exact?.value ?? '');
      }}
      onKeyDown={handleKeyDown}
    />
    {open && filtered.length > 0 ? <ul id={listboxId} role="listbox" aria-label={`${label} choices`} className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-outline-variant/30 bg-white p-1 shadow-lg">
      {filtered.map((option, index) => <li key={option.value} role="presentation">
        <button
          type="button"
          role="option"
          aria-selected={option.value === value}
          disabled={option.disabled}
          className={`w-full rounded px-3 py-2 text-left text-sm hover:bg-surface-container-low disabled:opacity-50 ${index === activeIndex ? 'bg-surface-container-low' : ''}`}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => choose(option)}
        >{option.label}</button>
      </li>)}
    </ul> : null}
    {message ? <span className="mt-1 block text-xs font-normal text-secondary">{message}</span> : null}
  </div>;
};

const AdminPolicyValueEditor = ({ fields, value, onChange, disabled = false, enumOptions = {}, fieldOptions = {}, fieldOptionMessages = {}, disabledFieldOptions = [] }: AdminPolicyValueEditorProps) => {
  const renderField = (field: AdminPolicyField, path: Array<string | number>, rootLabel: string): ReactNode => {
    const draft = readAtPath(value, path);
    const arrayItem = field.key === '_item';
    const fieldLabel = field.required === false ? `${field.label} (optional)` : field.label;
    const label = arrayItem && field.type !== 'object' ? 'Value' : arrayItem ? rootLabel || field.label : fieldLabel;
    const accessibleLabel = arrayItem ? rootLabel || label : rootLabel ? `${rootLabel} ${label}` : label;
    const helpId = `${path.map(String).join('-').replace(/[^a-z0-9-]/gi, '-')}-help`;
    const help = field.help;
    const common = { disabled, 'aria-describedby': help ? helpId : undefined };
    const optionsForField = fieldOptions[path.join('.')] ?? fieldOptions[field.key];

    if (field.inputType === 'hidden') return null;

    if (field.inputType === 'searchable-select') {
      const selected = typeof draft === 'string' ? draft : '';
      return <label key={path.join('.')} className="block text-sm font-semibold">
        {label}
        <SearchableSelect
          value={selected}
          options={optionsForField ?? []}
          label={accessibleLabel}
          disabled={disabled || disabledFieldOptions.includes(field.key) || !optionsForField?.length}
          describedBy={help ? helpId : undefined}
          message={fieldOptionMessages[path.join('.')] ?? fieldOptionMessages[field.key]}
          onChange={(next) => onChange(path, next)}
        />
        {help ? <span id={helpId} className="mt-1 block text-xs font-normal text-secondary">{help}</span> : null}
      </label>;
    }

    if (field.type === 'object') {
      return <fieldset key={path.join('.')} className="space-y-3 rounded-lg border border-outline-variant/20 p-3">
        <legend className="px-1 text-sm font-semibold">{label}</legend>
        {(field.fields ?? []).filter((child) => {
          if (!child.visibleWhen) return true;
          const siblingValue = readAtPath(value, [...path, child.visibleWhen.field]);
          if (child.visibleWhen.oneOf) return child.visibleWhen.oneOf.includes(String(siblingValue ?? ''));
          return String(siblingValue ?? '') === child.visibleWhen.equals;
        }).map((child) => renderField(child, [...path, child.key], arrayItem ? label : rootLabel ? `${rootLabel} ${label}` : label))}
        {help ? <p id={helpId} className="text-xs font-normal text-secondary">{help}</p> : null}
      </fieldset>;
    }

    if (field.type === 'array') {
      const entries = Array.isArray(draft) ? draft : [];
      const countValue = field.lengthFrom ? value[field.lengthFrom] : undefined;
      const count = field.lengthFrom && typeof countValue === 'string' && countValue.trim() !== ''
        ? Number(countValue)
        : field.lengthFrom && typeof value[field.lengthFrom] === 'number'
          ? value[field.lengthFrom] as number
          : null;
      return <fieldset key={path.join('.')} className="space-y-3 rounded-lg border border-outline-variant/20 p-3">
        <legend className="px-1 text-sm font-semibold">{field.label}{field.minItems ? ` (${field.minItems}–${field.maxItems ?? 'many'})` : ''}</legend>
        {help ? <p id={helpId} className="text-xs text-secondary">{help}</p> : null}
        {field.lengthFrom ? <p className="text-xs text-secondary">Enter {Number.isInteger(count) ? `exactly ${count}` : 'the number of'} item{count === 1 ? '' : 's'} to match {humanize(field.lengthFrom)}.</p> : null}
        {!entries.length ? <p className="text-sm text-secondary">No entries added.</p> : null}
        {entries.map((_, index) => {
          const itemPath = [...path, index];
          const item = field.item;
          if (!item) return null;
          const itemLabel = `${field.label} item ${index + 1}`;
          return <div key={`${path.join('.')}-${index}`} className="relative rounded-lg bg-surface-container-low p-3">
            {item.type === 'object'
              ? renderField(item, itemPath, itemLabel)
              : renderField(item, itemPath, itemLabel)}
            {!field.lengthFrom ? <button
              className="mt-2 rounded-md px-2 py-1 text-sm font-semibold text-red-700 underline disabled:opacity-50"
              type="button"
              disabled={disabled || entries.length <= (field.minItems ?? 0)}
              aria-label={`Remove ${itemLabel}`}
              onClick={() => onChange(path, entries.filter((_, itemIndex) => itemIndex !== index))}
            >Remove</button> : null}
          </div>;
        })}
        {!field.lengthFrom ? <button
          className="rounded-md px-2 py-1 text-sm font-semibold text-primary underline disabled:opacity-50"
          type="button"
          disabled={disabled || entries.length >= (field.maxItems ?? Number.MAX_SAFE_INTEGER)}
          aria-label={`Add ${field.label} item`}
          onClick={() => {
            onChange(path, [...entries, createPolicyFieldDraft(field.item!)]);
          }}
        >Add {field.label.toLowerCase()} item</button> : null}
      </fieldset>;
    }

    if (field.type === 'boolean' || field.type === 'enum') {
      const options = field.type === 'boolean' ? [
        { value: 'true', label: 'Enabled' }, { value: 'false', label: 'Disabled' },
      ] : enumOptions[path.join('.')] ?? enumOptions[field.key] ?? (field.options ?? []).map((option) => ({ value: option, label: option.replace(/[_-]+/g, ' ') }));
      const selected = typeof draft === 'boolean' ? String(draft) : typeof draft === 'string' ? draft : '';
      return <label key={path.join('.')} className="block text-sm font-semibold">
        {label}
        <select
          {...common}
          className={inputClass}
          aria-label={accessibleLabel}
          required={field.required !== false}
          value={selected}
          onChange={(event) => onChange(path, event.target.value)}
        >
          <option value="">Select a value</option>
          {options.map((option) => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
        </select>
        {help ? <span id={helpId} className="mt-1 block text-xs font-normal text-secondary">{help}</span> : null}
      </label>;
    }

    const dynamicOptions = optionsForField;
    if (dynamicOptions) {
      const selected = typeof draft === 'string' ? draft : '';
      const optionsDisabled = disabled || disabledFieldOptions.includes(field.key) || dynamicOptions.length === 0;
      return <label key={path.join('.')} className="block text-sm font-semibold">
        {label}
        <select
          {...common}
          className={inputClass}
          aria-label={accessibleLabel}
          required={field.required !== false}
          disabled={optionsDisabled}
          value={selected}
          onChange={(event) => onChange(path, event.target.value)}
        >
          <option value="">{dynamicOptions.length ? 'Choose a value' : 'No choices available'}</option>
          {dynamicOptions.map((option) => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
        </select>
        {fieldOptionMessages[path.join('.')] ?? fieldOptionMessages[field.key] ? <span className="mt-1 block text-xs font-normal text-secondary">{fieldOptionMessages[path.join('.')] ?? fieldOptionMessages[field.key]}</span> : null}
        {help ? <span id={helpId} className="mt-1 block text-xs font-normal text-secondary">{help}</span> : null}
      </label>;
    }

    if (field.money && (field.type === 'number' || field.type === 'nullable')) {
      const currency = currencyForMoneyField(value, path, field.money.fixedCurrency);
      const wholeNaira = field.money.wholeNaira === true && currency === 'NGN';
      const precisionHint = wholeNaira ? 'Enter a whole amount in naira.' : 'You can enter up to two decimal places.';
      const moneyHelp = currency
        ? `${moneyCurrencyName(currency)}. ${precisionHint}${help ? ` ${help}` : ''}`
        : `Choose the currency above before entering this amount.${help ? ` ${help}` : ''}`;
      const moneyHelpId = `${helpId}-money`;
      const amountLabel = currency ? `${label} (${currency})` : label;
      const valueText = draft === POLICY_VALUE_SENTINEL ? '' : typeof draft === 'string' || typeof draft === 'number' ? String(draft) : '';
      const moneyInput = <input
        {...common}
        className={inputClass}
        aria-label={currency ? `${accessibleLabel} in ${moneyCurrencyName(currency)}` : accessibleLabel}
        aria-describedby={moneyHelpId}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        placeholder={wholeNaira ? '0' : '0.00'}
        disabled={disabled || !currency}
        required={field.required !== false}
        value={valueText}
        onChange={(event) => onChange(path, event.target.value)}
      />;
      return <div key={path.join('.')}>
        {field.type === 'nullable' ? <>
          <label className="block text-sm font-semibold">{amountLabel}
            <select
              {...common}
              className={inputClass}
              aria-label={`${accessibleLabel} null selection`}
              value={draft === POLICY_NULL_SENTINEL || draft === null ? 'null' : draft === POLICY_VALUE_SENTINEL || typeof draft === 'string' && draft ? 'value' : ''}
              onChange={(event) => onChange(path, event.target.value === 'null' ? POLICY_NULL_SENTINEL : event.target.value === 'value' ? POLICY_VALUE_SENTINEL : '')}
            >
              <option value="">Choose a value</option>
              <option value="null">None</option>
              <option value="value">Enter an amount</option>
            </select>
          </label>
          {draft === POLICY_VALUE_SENTINEL || typeof draft === 'string' && draft !== '' || typeof draft === 'number'
            ? <label className="mt-2 block text-sm font-semibold">{amountLabel}{moneyInput}</label>
            : null}
        </> : <label className="block text-sm font-semibold">{amountLabel}{moneyInput}</label>}
        <p id={moneyHelpId} className="mt-1 text-xs font-normal text-secondary">{moneyHelp}</p>
      </div>;
    }

    if (field.type === 'nullable') {
      const selected = draft === POLICY_NULL_SENTINEL || draft === null ? 'null' : draft === POLICY_VALUE_SENTINEL || typeof draft === 'string' && draft ? 'value' : '';
      const valuePath = path;
      return <div key={path.join('.')}>
        <label className="block text-sm font-semibold">{label}
          <select
            {...common}
            className={inputClass}
            aria-label={`${accessibleLabel} null selection`}
            value={selected}
            onChange={(event) => onChange(valuePath, event.target.value === 'null' ? POLICY_NULL_SENTINEL : event.target.value === 'value' ? POLICY_VALUE_SENTINEL : '')}
          >
            <option value="">Choose a value</option>
            <option value="null">Null</option>
            <option value="value">Set a value</option>
          </select>
        </label>
        {selected === 'value' || draft === POLICY_VALUE_SENTINEL ? <label className="mt-2 block text-sm font-semibold">{label}
          <input
            {...common}
            className={inputClass}
            aria-label={accessibleLabel}
            type={field.nullableType === 'number' ? 'number' : 'text'}
            min={field.min}
            max={field.max}
            step={field.nullableType === 'number' ? 'any' : undefined}
            minLength={field.nullableType === 'string' ? field.minLength : undefined}
            maxLength={field.nullableType === 'string' ? field.maxLength : undefined}
            pattern={field.pattern}
            required={field.required !== false}
            value={typeof draft === 'string' && draft !== POLICY_NULL_SENTINEL && draft !== POLICY_VALUE_SENTINEL ? draft : ''}
            onChange={(event) => onChange(valuePath, event.target.value)}
          />
        </label> : null}
        {help ? <p id={helpId} className="mt-1 text-xs text-secondary">{help}</p> : null}
      </div>;
    }

    const isNumber = field.type === 'number';
    const valueText = typeof draft === 'string' || typeof draft === 'number' ? String(draft) : '';
    const dynamicMax = field.itemMaxFrom && typeof value[field.itemMaxFrom] === 'string'
      ? Number(value[field.itemMaxFrom])
      : field.itemMaxFrom && typeof value[field.itemMaxFrom] === 'number'
        ? value[field.itemMaxFrom] as number
        : undefined;
    const max = dynamicMax === undefined || Number.isNaN(dynamicMax) ? field.max : Math.min(field.max ?? dynamicMax, dynamicMax);
    const longText = !isNumber && field.inputType !== 'date' && ((field.maxLength ?? 0) > 200 || /disclosure|reference|description/i.test(field.key));
    return <label key={path.join('.')} className="block text-sm font-semibold">
      {label}
      {longText ? <textarea
        {...common}
        className={inputClass}
        aria-label={accessibleLabel}
        required={field.required !== false}
        minLength={field.minLength}
        maxLength={field.maxLength}
        rows={4}
        value={valueText}
        onChange={(event) => onChange(path, event.target.value)}
      /> : <input
        {...common}
        className={inputClass}
        aria-label={accessibleLabel}
        type={field.inputType ?? (isNumber ? 'number' : 'text')}
        required={field.required !== false}
        min={isNumber ? field.min : undefined}
        max={isNumber ? max : undefined}
        minLength={!isNumber && !field.inputType ? field.minLength : undefined}
        maxLength={!isNumber && !field.inputType ? field.maxLength : undefined}
        pattern={!isNumber && !field.inputType ? field.pattern : undefined}
        step={field.inputType === 'datetime-local' ? 60 : isNumber && !field.integer ? 'any' : isNumber ? '1' : undefined}
        value={field.inputType === 'date' ? dateInputValue(valueText) : field.inputType === 'datetime-local' ? dateTimeLocalInputValue(valueText) : valueText}
        onChange={(event) => onChange(path, field.inputType === 'date'
          ? dateInputDateTime(event.target.value)
          : field.inputType === 'datetime-local'
            ? dateTimeLocalInputDateTime(event.target.value)
            : event.target.value)}
      />}
      {help ? <span id={helpId} className="mt-1 block text-xs font-normal text-secondary">{help}</span> : null}
      {isNumber && field.min !== undefined && max !== undefined ? <span className="mt-1 block text-xs font-normal text-secondary">Allowed: {field.min} to {max}{field.integer ? ', whole number' : ''}.</span> : null}
    </label>;
  };

  return <div className="space-y-4">
    {fields.map((field) => renderField(field, [field.key], ''))}
  </div>;
};

export default AdminPolicyValueEditor;
