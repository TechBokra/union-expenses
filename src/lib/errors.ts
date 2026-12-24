/** What went wrong, in words the user can read. */
export const errorText = (e: unknown, fallback = 'حصل خطأ، حاول تاني') => (e instanceof Error && e.message) || fallback;
