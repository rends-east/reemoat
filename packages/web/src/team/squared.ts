const SIDE = 256;

/** The square middle of a picture file, at the size every face is kept; refuses what is no picture. */
export async function squared(file: File): Promise<Blob> {
  const image = await createImageBitmap(file);
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.min(SIDE, side);
  canvas.getContext("2d")!.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((done, failed) => canvas.toBlob((blob) => (blob === null ? failed(new Error("that picture cannot be read")) : done(blob)), "image/webp", 0.9));
}
