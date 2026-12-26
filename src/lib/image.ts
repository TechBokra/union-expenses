const MAX_SIDE = 1600;

/**
 * Makes a phone picture small enough to upload: at most 1600px and always JPEG.
 * Phone cameras give several MB, more than the storage accepts. Re-encoding also drops the location saved in the file.
 */
export async function shrinkImage(file: Blob): Promise<Blob> {
  const img = await createImageBitmap(file).catch(() => {
    throw new Error('الملف ده مش صورة مدعومة. جرّب صورة من كاميرا الموبايل أو لقطة شاشة.');
  });
  const k = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * k));
  canvas.height = Math.max(1, Math.round(img.height * k));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff'; // JPEG has no transparency
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  return new Promise((done, fail) =>
    canvas.toBlob((b) => (b ? done(b) : fail(new Error('تعذّر تجهيز الصورة'))), 'image/jpeg', 0.82),
  );
}

export const isPdf = (f: { name: string; type: string }) => f.type === 'application/pdf' || (!f.type && /\.pdf$/i.test(f.name));

/** Gets a file ready to attach to a transaction: PDFs stay as they are, anything else must be a picture. */
export async function prepareAttachment(file: File): Promise<File> {
  if (isPdf(file)) return file.type ? file : new File([file], file.name, { type: 'application/pdf' });
  return new File([await shrinkImage(file)], `${file.name.replace(/\.[^.]*$/, '') || 'صورة'}.jpg`, { type: 'image/jpeg' });
}
