import { dHashFromPixels } from "./photo-hash";

/** The long side of the photo sent for the picture match. */
export const UPLOAD_LONG_SIDE = 1024;
const UPLOAD_QUALITY = 0.85;
/** The photo is drawn this small before it is averaged down to the hash's 9 by 8 blocks. */
const HASH_READ_WIDTH = 72;
const HASH_READ_HEIGHT = 64;

export type PreppedPhoto = {
  /** The front photo as a JPEG, about 1024px on its long side. Null when it couldn't be drawn. */
  upload: Blob | null;
  /** The photo's 64-bit fingerprint (photo-hash.ts), 16 hex characters. Null when it couldn't be read. */
  hash: string | null;
};

function canvasOf(image: HTMLImageElement, width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } | null {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0, width, height);
  return { canvas, context };
}

/**
 * The scan's front photo, made ready on the phone with the canvas: a smaller JPEG to send, and
 * its fingerprint. The fingerprint is worked out here, so the server never needs to keep a photo.
 */
export async function prepPhoto(dataUrl: string): Promise<PreppedPhoto> {
  const none: PreppedPhoto = { upload: null, hash: null };
  if (typeof document === "undefined" || typeof Image === "undefined" || !dataUrl.startsWith("data:image/")) return none;
  const image = new Image();
  image.decoding = "async";
  image.src = dataUrl;
  await image.decode();
  const { naturalWidth, naturalHeight } = image;
  if (!naturalWidth || !naturalHeight) return none;
  const small = canvasOf(image, HASH_READ_WIDTH, HASH_READ_HEIGHT);
  const hash = small ? dHashFromPixels(small.context.getImageData(0, 0, HASH_READ_WIDTH, HASH_READ_HEIGHT)) : null;
  const scale = Math.min(1, UPLOAD_LONG_SIDE / Math.max(naturalWidth, naturalHeight));
  const sized = canvasOf(image, Math.max(1, Math.round(naturalWidth * scale)), Math.max(1, Math.round(naturalHeight * scale)));
  const upload = sized ? await new Promise<Blob | null>((resolve) => sized.canvas.toBlob(resolve, "image/jpeg", UPLOAD_QUALITY)) : null;
  return { upload, hash };
}
