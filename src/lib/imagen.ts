/** Reduce una foto a máx. 1600 px en JPEG antes de subirla (los PDF se suben tal cual). */
export async function prepararArchivo(f: File): Promise<{ blob: Blob; ext: string; tipo: string }> {
  if (f.type === 'application/pdf') return { blob: f, ext: 'pdf', tipo: f.type };
  if (!f.type.startsWith('image/')) throw new Error('Sube una foto o un PDF.');
  const bmp = await createImageBitmap(f);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob>((ok, mal) => c.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo procesar la foto.'))), 'image/jpeg', 0.85));
  return { blob, ext: 'jpg', tipo: 'image/jpeg' };
}
