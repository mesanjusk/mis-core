// Photos straight from a phone are 4 to 10 MB each. They are made smaller in the
// browser and sent a few at a time, so adding photos is quick on a slow line.

const MAX_SIDE = 2400;
const SMALL_ENOUGH = 700 * 1024;
const AT_ONCE = 3;

/** A smaller copy of a photo, or the same file when it is small or cannot be read. */
export async function shrinkPhoto(file) {
  if (file.size <= SMALL_ENOUGH || !/^image\/(jpeg|png|webp)$/.test(file.type) || typeof createImageBitmap !== 'function') return file;
  try {
    const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close?.();
    // WebP keeps a PNG's transparent background.
    const type = file.type === 'image/png' ? 'image/webp' : file.type;
    const blob = await new Promise((resolve) => { canvas.toBlob(resolve, type, 0.88); });
    return blob && blob.size < file.size ? new File([blob], file.name, { type: blob.type }) : file;
  } catch {
    return file;
  }
}

/**
 * Runs `send` for every entry, a few at a time. Gives back what worked, in the
 * order chosen, and the first error if some did not.
 */
export async function sendAll(list, send, onProgress) {
  const results = new Array(list.length).fill(null);
  let error = null;
  let next = 0;
  let finished = 0;
  const worker = async () => {
    while (next < list.length) {
      const at = next;
      next += 1;
      try { results[at] = await send(list[at]); } catch (e) { error = error || e; }
      finished += 1;
      onProgress?.(finished, list.length);
    }
  };
  onProgress?.(0, list.length);
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, list.length) }, worker));
  return { done: results.filter(Boolean), error };
}
