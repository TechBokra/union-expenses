import { useId, type ReactNode } from 'react';

export interface ChoiceOption<T extends string> {
  value: T;
  label: ReactNode;
  hint?: ReactNode;
}

/** Big tappable options in place of a dropdown: everything is visible and one tap picks it. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: ChoiceOption<T>[];
  onChange: (v: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      <div className="choice-row">
        {options.map((o) => (
          <label key={o.value} className={o.value === value ? 'on' : ''}>
            <input type="radio" name={name} checked={o.value === value} onChange={() => onChange(o.value)} />
            <span>{o.label}</span>
            {o.hint && <small>{o.hint}</small>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** File picker shown as a large button, with the chosen file's name. */
export function FilePick({
  label,
  accept,
  disabled,
  multiple,
  fileNames,
  onPick,
}: {
  label: string;
  accept?: string;
  disabled?: boolean;
  multiple?: boolean;
  fileNames: string[];
  onPick: (files: File[]) => void;
}) {
  return (
    <label className={`file-pick ${fileNames.length ? 'on' : ''}`}>
      <input
        type="file"
        accept={accept}
        disabled={disabled}
        multiple={multiple}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = ''; // so the same file can be picked again
          if (files.length) onPick(files);
        }}
      />
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M4 8h3l1.5-2.5h7L17 8h3v11H4z" />
        <circle cx="12" cy="13" r="3.5" />
      </svg>
      <span>{fileNames.length ? fileNames.join('، ') : label}</span>
    </label>
  );
}
