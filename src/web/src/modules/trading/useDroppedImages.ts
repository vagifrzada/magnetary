import { useEffect, useEffectEvent, useState } from 'react';

/**
 * Images pasted anywhere on the page (⌘V) or dropped anywhere on the window go to `onFiles`. `listening` says whether
 * this place wants them now. Answers whether files are being dragged over the window.
 */
export function useDroppedImages(onFiles: (files: File[]) => void, listening: () => boolean = () => true): boolean {
  const [over, setOver] = useState(false);

  const onPaste = useEffectEvent((event: ClipboardEvent) => {
    const files = [...(event.clipboardData?.files ?? [])].filter((file) => file.type.startsWith('image/'));
    // Text copied from a document can carry a picture of itself: in a field it is the text that is meant.
    const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
    if (files.length === 0 || (typing && event.clipboardData?.types.includes('text/plain')) || !listening()) return;
    event.preventDefault();
    onFiles(files);
  });
  const onDrag = useEffectEvent((event: DragEvent) => {
    if (!event.dataTransfer?.types.includes('Files') || !listening()) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setOver(event.type === 'dragover');
    if (event.type === 'drop') onFiles([...event.dataTransfer.files]);
  });

  useEffect(() => {
    const paste = (event: ClipboardEvent) => onPaste(event);
    const drag = (event: DragEvent) => onDrag(event);
    // Leaving the window names nothing it goes to.
    const leave = (event: DragEvent) => event.relatedTarget === null && setOver(false);
    document.addEventListener('paste', paste);
    document.addEventListener('dragover', drag);
    document.addEventListener('drop', drag);
    document.addEventListener('dragleave', leave);
    return () => {
      document.removeEventListener('paste', paste);
      document.removeEventListener('dragover', drag);
      document.removeEventListener('drop', drag);
      document.removeEventListener('dragleave', leave);
    };
  }, []);

  return over;
}
