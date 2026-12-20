import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

export async function downloadBackupFile(
  jsonContent: string,
  filename: string,
): Promise<{ method: 'web_download' | 'native_share' | 'native_saved'; location: string }> {
  if (Platform.OS === 'web') {
    const doc = (globalThis as { document?: Document }).document;
    const urlApi = (globalThis as { URL?: typeof URL }).URL;
    if (!doc || !urlApi) {
      throw new Error('Tu navegador no soporta descargas automáticas.');
    }
    const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
    const objectUrl = urlApi.createObjectURL(blob);
    const link = doc.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    doc.body.appendChild(link);
    link.click();
    doc.body.removeChild(link);
    setTimeout(() => urlApi.revokeObjectURL(objectUrl), 1000);
    return { method: 'web_download', location: filename };
  }

  // Native Android / iOS: write real .json file and open native Save/Share sheet
  const targetFile = new File(Paths.cache, filename);
  if (targetFile.exists) {
    targetFile.delete();
  }
  targetFile.create({ overwrite: true });
  targetFile.write(jsonContent);

  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(targetFile.uri, {
      mimeType: 'application/json',
      dialogTitle: 'Guardar respaldo Pulso & Plato (.json)',
      UTI: 'public.json',
    });
    return { method: 'native_share', location: filename };
  }

  return { method: 'native_saved', location: targetFile.uri };
}

export async function pickBackupJsonFile(): Promise<{ filename: string; content: string } | null> {
  if (Platform.OS === 'web') {
    const doc = (globalThis as { document?: Document }).document;
    if (!doc) return null;

    return new Promise((resolve, reject) => {
      const input = doc.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json';
      input.onchange = async () => {
        try {
          const picked = input.files?.[0];
          if (!picked) {
            resolve(null);
            return;
          }
          const text = await picked.text();
          resolve({ filename: picked.name, content: text });
        } catch (err) {
          reject(err);
        }
      };
      input.click();
    });
  }

  const res = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (res.canceled || !res.assets || res.assets.length === 0) {
    return null;
  }

  const asset = res.assets[0];
  const file = new File(asset.uri);
  const content = await file.text();
  return { filename: asset.name || 'respaldo.json', content };
}
