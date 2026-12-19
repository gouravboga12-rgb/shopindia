import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';

export interface PickedImageAsset {
  uri: string;
  fileName: string;
  mimeType: string;
  base64?: string;
}

export interface PickImageOptions {
  allowsEditing?: boolean;
  aspect?: [number, number];
  quality?: number;
  base64?: boolean;
}

function isMissingFileSystemError(err: any): boolean {
  const msg = String(err?.message || err || '');
  return /AppDirectories|filesystem|not found|linked/i.test(msg);
}

/**
 * Picks an image via expo-image-picker (Camera or Gallery).
 * If the installed APK is missing expo-file-system's AppDirectories native module,
 * automatically falls back to expo-document-picker (copyToCacheDirectory: false)
 * so image uploads continue working over-the-air without reinstalling an APK.
 */
export async function pickImageWithFallback(
  source: 'camera' | 'gallery',
  opts: PickImageOptions = {}
): Promise<PickedImageAsset | null> {
  const {
    allowsEditing = false,
    aspect,
    quality = 0.35,
    base64 = true,
  } = opts;

  try {
    if (source === 'camera') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        throw new Error(
          'Camera permission is required to take a photo. Enable it in Phone Settings or choose from Gallery.'
        );
      }
    }

    const pickerOpts: ImagePicker.ImagePickerOptions = {
      mediaTypes: ['images'],
      allowsEditing,
      ...(aspect ? { aspect } : {}),
      quality,
      base64,
    };

    const result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync(pickerOpts)
        : await ImagePicker.launchImageLibraryAsync(pickerOpts);

    if (result.canceled || !result.assets?.[0]) return null;
    const asset = result.assets[0];
    return {
      uri: asset.uri,
      fileName: asset.fileName || `image_${Date.now()}.jpg`,
      mimeType: asset.mimeType || 'image/jpeg',
      base64: asset.base64 || undefined,
    };
  } catch (err: any) {
    if (!isMissingFileSystemError(err)) {
      throw err;
    }

    // OTA fallback for APKs built without expo-file-system linked
    const docRes = await DocumentPicker.getDocumentAsync({
      type: ['image/*'],
      copyToCacheDirectory: false,
      multiple: false,
    });
    if (docRes.canceled || !docRes.assets?.[0]) return null;
    const doc = docRes.assets[0];
    return {
      uri: doc.uri,
      fileName: doc.name || `image_${Date.now()}.jpg`,
      mimeType: doc.mimeType || 'image/jpeg',
    };
  }
}
