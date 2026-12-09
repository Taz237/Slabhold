/**
 * A smaller JPEG copy of a picture held as a data url, longest edge `maxSize`.
 * Null when the browser can't draw it; the caller then keeps only the original.
 */
export function shrinkDataUrl(dataUrl: string, maxSize: number): Promise<string | null> {
  return new Promise((resolve) => {
    if (typeof document === "undefined" || typeof Image === "undefined") {
      resolve(null);
      return;
    }
    const img = new Image();
    img.onload = () => {
      try {
        const longest = Math.max(img.naturalWidth, img.naturalHeight);
        if (!longest) return resolve(null);
        const scale = Math.min(1, maxSize / longest);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(null);
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const jpeg = canvas.toDataURL("image/jpeg", 0.82);
        resolve(jpeg.startsWith("data:image/jpeg") && jpeg.length >= 32 ? jpeg : null);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}
