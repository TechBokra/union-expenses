import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useInstall } from '../services/install';
import { Sheet } from './Sheet';

const STEPS = {
  ios: ['افتح الموقع في Safari.', 'دوس على زرار المشاركة (مربع وسهم لفوق).', 'اختار «إضافة إلى الشاشة الرئيسية» وبعدها «إضافة».'],
  android: [
    'افتح الموقع في كروم. لو فتحته من واتساب أو فيسبوك، اختار من القائمة «فتح في كروم».',
    'دوس على الثلاث نقط فوق.',
    'اختار «إضافة إلى الشاشة الرئيسية» أو «تثبيت التطبيق».',
  ],
};

/** Puts the app on the phone's home screen. Hidden when it is already there. */
export function InstallButton() {
  const { way, install } = useInstall();
  const [open, setOpen] = useState(false);
  if (way === 'none') return null;
  return (
    <>
      <button type="button" className="link" onClick={() => (way === 'prompt' ? install() : setOpen(true))}>
        ثبّت التطبيق على موبايلك
      </button>
      {open &&
        way !== 'prompt' &&
        createPortal(
          <Sheet title="ثبّت التطبيق على موبايلك" onClose={() => setOpen(false)}>
            <ol>
              {STEPS[way].map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            <p className="muted small">هيظهرلك زي أي تطبيق، ومجاني ومن غير متجر.</p>
          </Sheet>,
          document.body,
        )}
    </>
  );
}
