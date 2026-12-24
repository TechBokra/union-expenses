/** Building codes are 10 characters (8 before 2026-12-24). A compound admin's code is 11 and starts with K. */
export const MIN_CODE = 8;
export const MAX_CODE = 11;
export const isCompoundCode = (code: string) => /^K.{10}$/i.test(code.trim());
export const BAD_CODE = 'الكود غير صحيح أو انتهى أو اتستخدم قبل كده. اطلب كود جديد من الإدارة.';

/** Shortest password a person may choose. Older accounts still sign in with what they have. */
export const MIN_PASSWORD = 8;
