import { describe, expect, it } from 'vitest';
import { errorText } from '../errors';

describe('errorText', () => {
  it('never shows English, whatever the server or the browser says', () => {
    const said = [
      'Failed to fetch',
      'Load failed',
      'Email not confirmed',
      'Password should be at least 8 characters.',
      'For security purposes, you can only request this after 12 seconds.',
      'JWT expired',
      'new row violates row-level security policy for table "units"',
      'duplicate key value violates unique constraint "units_pkey"',
      'only the union admin can add members',
      'The object exceeded the maximum allowed size',
      'something nobody expected',
    ];
    for (const message of said) expect(errorText(new Error(message)), message).not.toMatch(/[A-Za-z]/);
  });
  it('reads an error answer of Supabase, which is not an Error', () => {
    expect(errorText({ message: 'duplicate key value', code: '23505' })).toBe('ده متسجل قبل كده.');
  });
  it('keeps Arabic messages, without marks and technical details', () => {
    expect(errorText(new Error('اكتب المبلغ'))).toBe('اكتب المبلغ');
    expect(errorText(new Error('PLAN_LIMIT: وصلت للحد'))).toBe('وصلت للحد');
    expect(errorText('النسخة مكملتش. (token: 400 invalid_request)')).toBe('النسخة مكملتش.');
    expect(errorText(new Error('الملف photo (copy).jpg أكبر من 5 ميجابايت'))).toBe('الملف photo (copy).jpg أكبر من 5 ميجابايت');
  });
  it('uses the fallback when there is nothing to say', () => {
    expect(errorText(new Error(''), 'تعذّر الحفظ')).toBe('تعذّر الحفظ');
    expect(errorText(undefined)).toBe('حصل خطأ، حاول تاني');
  });
});
