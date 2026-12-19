// Recorte del borde de la ventana del cliente de PC (barra de título de Windows y bordes) antes del OCR.
import { gameRect } from './intel-core.js';

/** Devuelve la imagen sin el borde de la ventana; las capturas de celular (o si no se pueden leer los píxeles) quedan igual. */
export async function cropWindow(img) {
  try {
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const r = gameRect(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, 4);
    if (r.w === img.width && r.h === img.height) return img;
    return await createImageBitmap(img, r.x, r.y, r.w, r.h);
  } catch (e) { console.warn('cropWindow', e); return img; }
}
