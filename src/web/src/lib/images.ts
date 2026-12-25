import { IMAGE_KINDS, MAX_IMAGE_BYTES } from '@magnetary/shared';
import { useEffect, useState } from 'react';

/** The longest side of a picture drawn again: past what any screen shows, and small enough for every browser's canvas. */
const MAX_SIDE = 4096;

/**
 * A picture the server takes: the file as it is, or drawn again as a JPEG when it is too large or of a kind only this
 * device reads (an iPhone's HEIC). Null when it can't be read as a picture. It is always a copy in memory: a picked file
 * only points at the disk, and macOS deletes a screenshot dragged from its thumbnail soon after the drop.
 */
export async function usableImage(picked: Blob): Promise<Blob | null> {
  let file: Blob;
  try {
    file = new Blob([await picked.arrayBuffer()], { type: picked.type });
  } catch {
    return null;
  }
  if (IMAGE_KINDS.includes(file.type) && file.size <= MAX_IMAGE_BYTES) return file;
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
    const drawn = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.9));
    return drawn !== null && drawn.size <= MAX_IMAGE_BYTES ? drawn : null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** An address an `<img>` can show a file by, for as long as the component is there. */
export function useObjectUrl(file: Blob | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (file === undefined) return;
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}
