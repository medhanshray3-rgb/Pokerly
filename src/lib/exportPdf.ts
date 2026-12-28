import type { jsPDF } from 'jspdf';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

// Web downloads the PDF. Native apps write it to the cache folder and open the
// system share sheet so the user can save it to Files or send it.
export async function savePdf(doc: jsPDF, filename: string): Promise<'downloaded' | 'shared'> {
  if (!Capacitor.isNativePlatform()) {
    doc.save(filename);
    return 'downloaded';
  }

  const dataUri = doc.output('datauristring');
  const base64 = dataUri.slice(dataUri.indexOf(',') + 1);
  const written = await Filesystem.writeFile({
    path: filename,
    data: base64,
    directory: Directory.Cache,
    recursive: true,
  });
  if (!written.uri) throw new Error('Could not write the PDF file.');

  const canShare = await Share.canShare().catch(() => ({ value: false }));
  if (!canShare.value) throw new Error('Sharing is not available on this device.');

  await Share.share({
    title: 'Pokerly Settlement',
    text: 'Pokerly settlement summary',
    files: [written.uri],
    dialogTitle: 'Save or share PDF',
  });
  return 'shared';
}
