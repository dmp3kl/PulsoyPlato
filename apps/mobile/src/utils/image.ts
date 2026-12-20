import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';

export interface SelectedMealPhoto {
  uri: string;
  base64: string;
  mimeType: string;
  sizeKb: number;
}

async function compressWebDataUrl(dataUrl: string, maxDim = 1024, quality = 0.72): Promise<SelectedMealPhoto> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = maxDim / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = window.document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('No se pudo comprimir la imagen.'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const outUrl = canvas.toDataURL('image/jpeg', quality);
      const base64 = outUrl.replace(/^data:image\/jpeg;base64,/, '');
      const sizeKb = Math.round((base64.length * 3) / 4 / 1024);
      resolve({
        uri: outUrl,
        base64,
        mimeType: 'image/jpeg',
        sizeKb,
      });
    };
    img.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
    img.src = dataUrl;
  });
}

export async function pickMealPhoto(
  source: 'camera' | 'library',
): Promise<SelectedMealPhoto | null> {
  if (source === 'camera' && Platform.OS !== 'web') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      throw new Error('Permiso de cámara denegado. Habilítalo en ajustes para fotografiar tu plato.');
    }
  } else if (Platform.OS !== 'web') {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      throw new Error('Permiso de galería denegado.');
    }
  }

  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    allowsEditing: false,
    quality: 0.55,
    base64: true,
  };

  const result =
    source === 'camera' && Platform.OS !== 'web'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const asset = result.assets[0];

  if (Platform.OS === 'web') {
    const dataUrl = asset.uri.startsWith('data:')
      ? asset.uri
      : asset.base64
        ? `data:${asset.mimeType || 'image/jpeg'};base64,${asset.base64}`
        : asset.uri;
    return compressWebDataUrl(dataUrl);
  }

  if (!asset.base64) {
    throw new Error('No se pudo obtener la imagen en formato base64.');
  }

  const base64 = asset.base64;
  const sizeKb = Math.round((base64.length * 3) / 4 / 1024);
  return {
    uri: asset.uri,
    base64,
    mimeType: asset.mimeType || 'image/jpeg',
    sizeKb,
  };
}

export async function pickMultiplePhotos(maxCount = 12): Promise<SelectedMealPhoto[]> {
  if (Platform.OS !== 'web') {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      throw new Error('Permiso de galería denegado.');
    }
  }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: true,
    selectionLimit: maxCount,
    allowsEditing: false,
    quality: 0.5,
    base64: true,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return [];
  }

  const photos: SelectedMealPhoto[] = [];
  for (const asset of result.assets.slice(0, maxCount)) {
    if (Platform.OS === 'web') {
      const dataUrl = asset.uri.startsWith('data:')
        ? asset.uri
        : asset.base64
          ? `data:${asset.mimeType || 'image/jpeg'};base64,${asset.base64}`
          : asset.uri;
      const compressed = await compressWebDataUrl(dataUrl, 900, 0.68);
      photos.push(compressed);
    } else if (asset.base64) {
      const sizeKb = Math.round((asset.base64.length * 3) / 4 / 1024);
      photos.push({
        uri: asset.uri,
        base64: asset.base64,
        mimeType: asset.mimeType || 'image/jpeg',
        sizeKb,
      });
    }
  }
  return photos;
}
