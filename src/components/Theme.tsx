import { setTheme, useTheme, type ThemeChoice as Choices } from '../services/theme';
import { Choice } from './Choice';

/** One tap between dark and light. `label` adds the words beside the picture. */
export function ThemeButton({ label }: { label?: boolean }) {
  const dark = useTheme((s) => s.dark);
  const text = dark ? 'الوضع الفاتح' : 'الوضع الداكن';
  return (
    <button type="button" className={`theme-btn ${label ? 'link' : 'icon'}`} aria-label={label ? undefined : text} title={label ? undefined : text} onClick={() => setTheme(dark ? 'light' : 'dark')}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {dark ? (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
          </>
        ) : (
          <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />
        )}
      </svg>
      {label && text}
    </button>
  );
}

/** The full choice, with going back to whatever the phone uses. */
export function ThemeChoice() {
  const choice = useTheme((s) => s.choice);
  return (
    <Choice<Choices>
      label="شكل التطبيق"
      value={choice}
      onChange={setTheme}
      options={[
        { value: 'auto', label: 'زي الجهاز' },
        { value: 'light', label: 'فاتح' },
        { value: 'dark', label: 'داكن' },
      ]}
    />
  );
}
