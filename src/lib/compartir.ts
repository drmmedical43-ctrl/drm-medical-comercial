/** Enlaces para WhatsApp y correo. El teléfono de los clientes es de 10 dígitos (México): se antepone 52. */
export function enlaceWhatsApp(telefono: string | null | undefined, texto: string): string {
  const d = String(telefono ?? '').replace(/\D/g, '');
  const num = d.length === 10 ? '52' + d : d;
  return `https://wa.me/${num}?text=${encodeURIComponent(texto)}`;
}

export function enlaceCorreo(correo: string | null | undefined, asunto: string, cuerpo: string): string {
  return `mailto:${encodeURIComponent(correo ?? '').replace(/%40/g, '@')}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(cuerpo)}`;
}

/** Comparte un PNG o PDF con la hoja de compartir del celular (WhatsApp, correo…); si no se puede, lo descarga. */
export async function compartirArchivo(blob: Blob, nombre: string, titulo: string, texto: string): Promise<'compartido' | 'descargado'> {
  const archivo = new File([blob], nombre, { type: blob.type || 'image/png' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [archivo] })) {
    try { await nav.share({ files: [archivo], title: titulo, text: texto }); return 'compartido'; }
    catch (e) { if ((e as Error).name === 'AbortError') return 'compartido'; }
  }
  descargar(blob, nombre);
  return 'descargado';
}

export function descargar(blob: Blob, nombre: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
