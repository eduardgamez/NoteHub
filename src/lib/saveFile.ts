import { isNativeIOS } from '../native/bridge';

/** Downloads a file. The iPhone app has no downloads, so there it opens the share sheet, which can save it to Files. */
export async function saveFile(name: string, type: string, content: string) {
  const file = new File([content], name, { type });
  if (isNativeIOS() && navigator.canShare?.({ files: [file] })) {
    // Closing the sheet rejects too, and needs nothing else.
    await navigator.share({ files: [file] }).catch(() => {});
    return;
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement('a'); link.href = url; link.download = name; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
