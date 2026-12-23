import { describe, expect, it } from 'vitest';
import { isPdf, prepareAttachment } from '../../lib/image';

describe('attachments', () => {
  it('knows a PDF by type, or by name when the phone gives no type', () => {
    expect(isPdf({ name: 'فاتورة', type: 'application/pdf' })).toBe(true);
    expect(isPdf({ name: 'فاتورة.PDF', type: '' })).toBe(true);
    expect(isPdf({ name: 'bill.pdf', type: 'image/png' })).toBe(false);
  });
  it('keeps a PDF as it is and fills a missing type', async () => {
    const f = new File(['x'], 'bill.pdf', { type: 'application/pdf' });
    expect(await prepareAttachment(f)).toBe(f);
    expect((await prepareAttachment(new File(['x'], 'bill.pdf'))).type).toBe('application/pdf');
  });
});
