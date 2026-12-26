type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const isField = (el: unknown): el is Field =>
  el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement;

const n = (v: string) => (v !== '' && Number.isFinite(Number(v)) ? Number(v).toLocaleString('ar-EG') : v);

function messageFor(el: Field): string {
  const v = el.validity;
  const input = el as HTMLInputElement;
  if (el.dataset.message) return el.dataset.message;
  if (v.valueMissing) return el instanceof HTMLSelectElement ? 'اختار من القائمة' : input.type === 'checkbox' ? 'علّم هنا الأول' : 'املا الخانة دي';
  if (v.typeMismatch) return input.type === 'email' ? 'الإيميل ناقص. لازم يبقى فيه علامة @ وبعدها اسم الموقع' : 'اكتب الرابط صح';
  if (v.tooShort) return `اكتب ${n(String(input.minLength))} حروف على الأقل`;
  if (v.tooLong) return `أقصى عدد حروف هو ${n(String(input.maxLength))}`;
  if (v.rangeUnderflow) return `أقل رقم مسموح هو ${n(input.min)}`;
  if (v.rangeOverflow) return `أكبر رقم مسموح هو ${n(input.max)}`;
  if (v.stepMismatch) return 'الرقم فيه كسور أكتر من المسموح';
  if (v.badInput) return 'اكتب رقم صحيح';
  return 'راجع الخانة دي';
}

/** The browser's own bubbles ("Please fill out this field") come in the phone's language: these replace them with Arabic ones. */
export function arabicFormMessages() {
  document.addEventListener(
    'invalid',
    (e) => {
      if (!isField(e.target)) return;
      e.target.setCustomValidity('');
      e.target.setCustomValidity(messageFor(e.target));
    },
    true,
  );
  // A message that was set keeps the field invalid, so it is taken off when the field changes and before each new check.
  document.addEventListener('input', (e) => isField(e.target) && e.target.setCustomValidity(''), true);
  document.addEventListener(
    'click',
    (e) => {
      const form = e.target instanceof Element ? e.target.closest('button')?.form : null;
      for (const el of form?.elements ?? []) if (isField(el)) el.setCustomValidity('');
    },
    true,
  );
}
