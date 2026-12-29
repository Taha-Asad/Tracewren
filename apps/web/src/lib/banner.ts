/** What the server and the database accept at most (DEC-049). */
export const MAX_BANNER_BYTES = 500 * 1024;
export const MIN_BANNER_WIDTH = 1000;
const MAX_WIDTH = 2000, MAX_HEIGHT = 1000;
const TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];
export const BANNER_ACCEPT = ".jpg,.jpeg,.png,.webp,.avif";

/** The size to draw a picture at: never larger than it is, and never larger than a program page can show. */
export function bannerSize(width: number, height: number): { width: number; height: number } {
  const k = Math.min(1, MAX_WIDTH / width, MAX_HEIGHT / height);
  return { width: Math.round(width * k), height: Math.round(height * k) };
}

/**
 * Makes a banner from a chosen picture, here in the browser. It is drawn again, so what the camera wrote into the file,
 * such as the place it was taken, is left out, and it is made light enough to load quickly.
 */
export async function makeBanner(file: File): Promise<Blob> {
  if (!TYPES.includes(file.type)) throw new Error("Choose a JPEG, PNG, WebP or AVIF picture.");
  const picture = await createImageBitmap(file).catch(() => null);
  if (!picture) throw new Error("This picture could not be opened. Try another one.");
  try {
    if (picture.width < MIN_BANNER_WIDTH) throw new Error(`This picture is ${picture.width} pixels wide. Choose one that is at least ${MIN_BANNER_WIDTH}, so it stays sharp.`);
    if (picture.width < picture.height) throw new Error("This picture is taller than it is wide. Choose a wide one.");
    const canvas = document.createElement("canvas");
    Object.assign(canvas, bannerSize(picture.width, picture.height));
    const pen = canvas.getContext("2d");
    if (!pen) throw new Error("This browser cannot prepare the picture.");
    pen.fillStyle = "white"; // Behind transparent pictures, which would turn black as a JPEG.
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.86, 0.75, 0.6, 0.45, 0.3]) {
      // A browser that cannot write WebP hands back a PNG instead.
      for (const type of ["image/webp", "image/jpeg"]) {
        const made = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality));
        if (made?.type === type && made.size <= MAX_BANNER_BYTES) return made;
      }
    }
    throw new Error("This picture has too much detail to make it small enough. Try another one.");
  } finally {
    picture.close();
  }
}
