const ARABIC = /[\u0600-\u06FF]/;

/** Faults that Supabase, the database or the browser describe in English. The first match wins. */
const KNOWN: [RegExp, string][] = [
  [/failed to fetch|load failed|network|connection|err_internet/i, 'النت فصل. اتأكد من الاتصال وحاول تاني.'],
  [/timeout|timed out|abort/i, 'السيرفر اتأخر في الرد. حاول تاني بعد شوية.'],
  [/invalid login credentials/i, 'البريد أو كلمة المرور غير صحيحة'],
  [/email not confirmed/i, 'الإيميل لسه ما اتأكدش. افتح الرابط اللي وصلك عليه.'],
  [/already (been )?registered|user already exists/i, 'الإيميل ده ليه حساب قبل كده.'],
  [/account_blocked|banned/i, 'الحساب ده موقوف. كلّم إدارة الموقع.'],
  [/different from the old password/i, 'اختار كلمة مرور غير القديمة.'],
  [/password.*(at least|short)|(at least|short).*password/i, 'كلمة المرور قصيرة. اختار واحدة أطول.'],
  [/password/i, 'كلمة المرور ضعيفة أو مش مقبولة. اختار واحدة أصعب.'],
  [/security purposes|rate limit|too many/i, 'محاولات كتير في وقت قصير. استنى شوية وجرّب تاني.'],
  [/signups? not allowed|signups? (are )?disabled/i, 'التسجيل مقفول دلوقتي.'],
  [/totp|mfa|factor/i, 'الكود غلط أو انتهى. اكتب الكود اللي ظاهر دلوقتي.'],
  [/jwt|refresh token|session|not signed in|not authenticated/i, 'الدخول انتهى. سجّل دخولك من جديد.'],
  [/no account with this email|user not found/i, 'مفيش حساب بالإيميل ده.'],
  [/email/i, 'الإيميل مكتوب غلط. راجعه وحاول تاني.'],
  [/already a member/i, 'الحساب ده مضاف لعمارة قبل كده.'],
  [/row-level security|permission denied|not allowed|unauthorized|forbidden|only .*(admin|manager)/i, 'مالكش صلاحية تعمل الخطوة دي.'],
  [/duplicate|already exists/i, 'ده متسجل قبل كده.'],
  [/foreign key/i, 'مرتبط ببيانات تانية، فمش هينفع يتغيّر أو يتمسح.'],
  [/maximum allowed size|too large|payload/i, 'الملف كبير زيادة. جرّب ملف أصغر.'],
  [/mime type|not supported/i, 'نوع الملف ده مش مدعوم.'],
  [/not[ _]found|no rows|does not exist/i, 'مش موجود، أو اتمسح قبل كده.'],
  [/constraint|invalid input|out of range|null value|too long/i, 'فيه خانة مكتوبة غلط أو ناقصة. راجعها وحاول تاني.'],
];

/** The app is Arabic only: a message in any other language is replaced, never shown. */
function inArabic(message: string): string {
  if (ARABIC.test(message))
    // Drops the server's own mark at the start (PLAN_LIMIT: …) and technical details in brackets at the end.
    return message.replace(/^[A-Z_]+:\s*/, '').replace(/\s*\([^()\u0600-\u06FF]*[A-Za-z]{3,}[^()\u0600-\u06FF]*\)\.?$/, '');
  return KNOWN.find(([re]) => re.test(message))?.[1] ?? '';
}

/** What went wrong, in Arabic words the user can read. Takes a thrown error, an error answer of Supabase, or a text. */
export function errorText(e: unknown, fallback = 'حصل خطأ، حاول تاني'): string {
  const message = typeof e === 'string' ? e : (e as { message?: unknown } | null | undefined)?.message;
  return (typeof message === 'string' && inArabic(message)) || fallback;
}
