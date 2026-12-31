import { t } from '../i18n';

/** Sharp at full page width on a retina screen, with room to zoom in. */
const MAX_SIDE = 2400;
/** Already light: re-encoding would lose quality for almost nothing. */
const LIGHT_BYTES = 400 * 1024;
const WEB_FORMATS = /^image\/(jpeg|png|webp|gif|svg\+xml|avif)$/;

export async function imageCanvas(source: string, maxSide: number, background?: string): Promise<HTMLCanvasElement> {
  const image = new Image();
  await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error(t('No se pudo leer esta imagen. Prueba con PNG, JPEG o WebP.'))); image.src = source; });
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale)); canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error(t('No se pudo preparar la imagen.'));
  context.imageSmoothingQuality = 'high';
  if (background) { context.fillStyle = background; context.fillRect(0, 0, canvas.width, canvas.height); }
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** A canvas only keeps the first frame, so anything that moves stays as it is. */
async function isAnimated(file: File): Promise<boolean> {
  if (file.type === 'image/gif') return true;
  const start = new TextDecoder('latin1').decode(await file.slice(0, 4096).arrayBuffer());
  return file.type === 'image/png' ? start.includes('acTL') : file.type === 'image/webp' ? start.includes('ANIM') : file.type === 'image/avif' && start.includes('avis');
}

function hasTransparency(canvas: HTMLCanvasElement): boolean {
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  for (let index = 3; index < data.length; index += 4) if (data[index] < 255) return true;
  return false;
}

/**
 * The picture as a data URL, light enough to sync quickly: it travels whole inside the note.
 * Falls back to the original file whenever making it lighter is not possible or not worth it.
 */
export async function lightPhoto(file: File): Promise<string> {
  const original = await readFile(file);
  if (file.type === 'image/svg+xml' || (file.size <= LIGHT_BYTES && WEB_FORMATS.test(file.type)) || await isAnimated(file)) return original;
  try {
    const canvas = await imageCanvas(original, MAX_SIDE);
    const light = file.type !== 'image/jpeg' && hasTransparency(canvas) ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', .85);
    // Formats such as HEIC only show on some devices, so those are always converted.
    return light.length < original.length || !WEB_FORMATS.test(file.type) ? light : original;
  } catch { return original; }
}
