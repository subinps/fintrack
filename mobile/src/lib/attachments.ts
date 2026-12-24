import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import * as SecureStore from './secureStore';
import { getAccessToken, getApiBaseUrl } from './api';
import { getLocalAttachmentFileUri } from '../services/local/attachments';
import type { MobilePickedFile, TransactionAttachment } from '../hooks/useQueries';

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_TX = 10;
export const MAX_AI_IMAGE_BASE64_BYTES = 4_500_000;

export function estimateBase64Bytes(base64?: string): number {
  if (!base64) return 0;
  return Math.round((base64.length * 3) / 4);
}

export function formatFileBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isImageAttachment(mimeType?: string, filename?: string): boolean {
  const mime = (mimeType || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  return /\.(png|jpe?g|webp|heic|heif)$/i.test(filename || '');
}

export function isPdfAttachment(mimeType?: string, filename?: string): boolean {
  const mime = (mimeType || '').toLowerCase();
  return mime === 'application/pdf' || mime === 'application/x-pdf' || /\.pdf$/i.test(filename || '');
}

export function filenameToDescription(filename: string): string {
  return filename
    .replace(/\.[^/.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function inferMimeType(name: string, provided?: string): string {
  if (provided && provided !== 'application/octet-stream') return provided;
  const lower = name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.heic') || lower.endsWith('.heif')) return 'image/heic';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'application/octet-stream';
}

export async function pickReceiptFiles(multiple = true): Promise<{
  files: MobilePickedFile[];
  rejectedReason?: string;
}> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['image/*', 'application/pdf'],
    copyToCacheDirectory: true,
    multiple,
  });

  if (result.canceled || !result.assets?.length) {
    return { files: [] };
  }

  const accepted: MobilePickedFile[] = [];
  let oversizedCount = 0;

  for (const asset of result.assets) {
    if (typeof asset.size === 'number' && asset.size > MAX_ATTACHMENT_BYTES) {
      oversizedCount += 1;
      continue;
    }
    const name = asset.name || `receipt-${Date.now()}`;
    accepted.push({
      uri: asset.uri,
      name,
      mimeType: inferMimeType(name, asset.mimeType),
      size: asset.size,
    });
  }

  return {
    files: accepted,
    rejectedReason:
      oversizedCount > 0
        ? `${oversizedCount} file${oversizedCount > 1 ? 's' : ''} exceeded the 5 MB limit and was skipped.`
        : undefined,
  };
}

type ImagePickerModule = typeof import('expo-image-picker');
type ImagePickerAssetLike = {
  uri: string;
  fileName?: string | null;
  mimeType?: string | null;
  fileSize?: number | null;
};

let captureInFlight: Promise<{ files: MobilePickedFile[]; rejectedReason?: string }> | null = null;

const MISSING_CAMERA_BUILD_MSG =
  'Camera capture requires an updated mobile app build (rebuild the APK with expo-image-picker). You can still attach photos from files.';

function loadImagePicker(): ImagePickerModule | null {
  try {
    if (Platform.OS !== 'web' && !process.env.JEST_WORKER_ID) {
      const core = require('expo-modules-core') as {
        requireOptionalNativeModule?: (name: string) => unknown;
      };
      if (
        typeof core?.requireOptionalNativeModule === 'function' &&
        (globalThis as { expo?: { modules?: Record<string, unknown> } }).expo?.modules &&
        !core.requireOptionalNativeModule('ExponentImagePicker')
      ) {
        return null;
      }
    }
    const mod = require('expo-image-picker') as ImagePickerModule;
    if (
      !mod ||
      typeof mod.requestCameraPermissionsAsync !== 'function' ||
      typeof mod.launchCameraAsync !== 'function'
    ) {
      return null;
    }
    return mod;
  } catch {
    return null;
  }
}

async function normalizeCapturedAssets(
  assets: ImagePickerAssetLike[] | null | undefined,
): Promise<{ files: MobilePickedFile[]; rejectedReason?: string }> {
  if (!assets?.length) {
    return { files: [] };
  }

  const accepted: MobilePickedFile[] = [];
  let oversizedCount = 0;

  for (const asset of assets) {
    if (!asset?.uri) continue;
    let size = typeof asset.fileSize === 'number' ? asset.fileSize : undefined;
    if (size === undefined && Platform.OS !== 'web') {
      try {
        const info = await FileSystem.getInfoAsync(asset.uri);
        if (info.exists && typeof info.size === 'number') {
          size = info.size;
        }
      } catch {
        // Leave size optional if FileSystem check is unavailable
      }
    }

    if (typeof size === 'number' && size > MAX_ATTACHMENT_BYTES) {
      oversizedCount += 1;
      continue;
    }

    const rawName = asset.fileName?.trim() || '';
    const extMatch = rawName.match(/\.[a-z0-9]+$/i) || asset.uri.match(/\.[a-z0-9]+$/i);
    const ext = extMatch ? extMatch[0].toLowerCase() : '.jpg';
    const name = rawName || `receipt-${Date.now()}${ext}`;
    const mimeType = inferMimeType(name, asset.mimeType || 'image/jpeg');

    accepted.push({
      uri: asset.uri,
      name,
      mimeType,
      size,
    });
  }

  return {
    files: accepted,
    rejectedReason:
      oversizedCount > 0 && accepted.length === 0
        ? 'Captured photo exceeded the 5 MB limit.'
        : undefined,
  };
}

/**
 * Launch the device camera to capture a receipt image and return it normalized for upload.
 * Guards against missing native modules, concurrent invocations, and Android Glide OOM crashes.
 */
export async function captureReceiptPhoto(): Promise<{
  files: MobilePickedFile[];
  rejectedReason?: string;
}> {
  if (captureInFlight) {
    return captureInFlight;
  }

  const run = async (): Promise<{ files: MobilePickedFile[]; rejectedReason?: string }> => {
    const ImagePicker = loadImagePicker();
    if (!ImagePicker) {
      return {
        files: [],
        rejectedReason: MISSING_CAMERA_BUILD_MSG,
      };
    }

    try {
      let granted = false;
      let canAskAgain = true;

      if (typeof ImagePicker.getCameraPermissionsAsync === 'function') {
        const current = await ImagePicker.getCameraPermissionsAsync();
        granted = Boolean(current?.granted);
        canAskAgain = current?.canAskAgain !== false;
      }

      if (!granted) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        granted = Boolean(permission?.granted);
        canAskAgain = permission?.canAskAgain !== false;
      }

      if (!granted) {
        return {
          files: [],
          rejectedReason: canAskAgain
            ? 'Camera permission is needed to take a receipt photo.'
            : 'Camera permission is blocked. Enable Camera for fynd.money in your device Settings.',
        };
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        // quality: 1 uses RawImageExporter on Android, bypassing Glide full-resolution Bitmap decode OOMs.
        quality: Platform.OS === 'android' ? 1 : 0.65,
        exif: false,
        allowsEditing: false,
      });

      if (result?.canceled || !result?.assets?.length) {
        return { files: [] };
      }

      return await normalizeCapturedAssets(result.assets.slice(0, 1));
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error ?? '');
      const lower = msg.toLowerCase();
      if (lower.includes('native module') || lower.includes('cannot find') || lower.includes('not available')) {
        return {
          files: [],
          rejectedReason: MISSING_CAMERA_BUILD_MSG,
        };
      }
      if (lower.includes('permission')) {
        return {
          files: [],
          rejectedReason: 'Camera permission is needed to take a receipt photo.',
        };
      }
      if (lower.includes('resolve activity') || lower.includes('no camera')) {
        return {
          files: [],
          rejectedReason: 'No camera app is available on this device. You can attach photos from files instead.',
        };
      }
      return {
        files: [],
        rejectedReason: msg || 'Could not capture receipt photo. Try attaching from files instead.',
      };
    }
  };

  captureInFlight = run().finally(() => {
    captureInFlight = null;
  });
  return captureInFlight;
}

/**
 * Recover a camera capture if Android killed MainActivity while the camera intent was open.
 */
export async function consumePendingReceiptPhoto(): Promise<{
  files: MobilePickedFile[];
  rejectedReason?: string;
}> {
  if (Platform.OS !== 'android') {
    return { files: [] };
  }
  const ImagePicker = loadImagePicker();
  if (!ImagePicker || typeof ImagePicker.getPendingResultAsync !== 'function') {
    return { files: [] };
  }
  try {
    const pending: unknown = await ImagePicker.getPendingResultAsync();
    if (!pending) return { files: [] };
    const entries = Array.isArray(pending) ? pending : [pending];
    const assets: ImagePickerAssetLike[] = [];
    for (const item of entries) {
      if (
        item &&
        typeof item === 'object' &&
        !('canceled' in item && Boolean((item as { canceled?: unknown }).canceled)) &&
        'assets' in item &&
        Array.isArray((item as { assets?: unknown }).assets)
      ) {
        assets.push(...((item as { assets: ImagePickerAssetLike[] }).assets));
      }
    }
    return await normalizeCapturedAssets(assets);
  } catch {
    return { files: [] };
  }
}

export async function downloadAttachmentToCache(
  attachment: Pick<TransactionAttachment, 'id' | 'filename'>,
): Promise<string> {
  if (Platform.OS === 'web') {
    throw new Error('Use browser download on web.');
  }

  const mode = await SecureStore.getItemAsync('app_mode').catch(() => null);
  if (mode === 'local') {
    const localUri = await getLocalAttachmentFileUri(attachment.id);
    if (!localUri) {
      throw new Error('Receipt file not found on this device.');
    }
    return localUri;
  }

  const [baseUrl, token] = await Promise.all([getApiBaseUrl(), getAccessToken()]);
  const trimmedBase = baseUrl.replace(/\/+$/, '');
  const cleanName = (attachment.filename || 'receipt').replace(/[^a-zA-Z0-9._-]/g, '_');
  const dir = FileSystem.cacheDirectory || FileSystem.documentDirectory;
  if (!dir) throw new Error('Cache directory unavailable on this device.');
  const targetUri = `${dir}fynd-att-${attachment.id}-${cleanName}`;

  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const downloaded = await FileSystem.downloadAsync(
    `${trimmedBase}/attachments/${attachment.id}/file`,
    targetUri,
    { headers },
  );

  if (downloaded.status < 200 || downloaded.status >= 300) {
    await FileSystem.deleteAsync(targetUri, { idempotent: true }).catch(() => undefined);
    throw new Error('Could not download receipt from server.');
  }
  return downloaded.uri;
}

export async function shareOrOpenAttachment(
  attachment: Pick<TransactionAttachment, 'id' | 'filename' | 'mimeType'>,
): Promise<void> {
  const localUri = await downloadAttachmentToCache(attachment);
  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error('File viewer / sharing is unavailable on this device.');
  }
  await Sharing.shareAsync(localUri, {
    mimeType: attachment.mimeType || inferMimeType(attachment.filename),
    dialogTitle: attachment.filename,
  });
}

/**
 * Pick one or more receipt/bill images from the device photo library.
 * Falls back to the document picker if expo-image-picker is unavailable.
 */
export async function pickGalleryImages(limit = 3): Promise<{
  files: MobilePickedFile[];
  rejectedReason?: string;
}> {
  const ImagePicker = loadImagePicker();
  if (!ImagePicker || typeof ImagePicker.launchImageLibraryAsync !== 'function') {
    const fallback = await pickReceiptFiles(limit > 1);
    return {
      files: fallback.files.filter((f) => isImageAttachment(f.mimeType, f.name)).slice(0, limit),
      rejectedReason: fallback.rejectedReason,
    };
  }

  try {
    const perm =
      typeof ImagePicker.requestMediaLibraryPermissionsAsync === 'function'
        ? await ImagePicker.requestMediaLibraryPermissionsAsync()
        : { granted: true };
    if (!perm?.granted) {
      return {
        files: [],
        rejectedReason: 'Photo library permission is needed to attach images.',
      };
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: limit > 1,
      selectionLimit: limit,
      quality: 0.58,
      exif: false,
    });
    if (result?.canceled || !result?.assets?.length) {
      return { files: [] };
    }
    return await normalizeCapturedAssets(result.assets.slice(0, limit));
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error ?? '');
    return {
      files: [],
      rejectedReason: msg || 'Could not pick images from your photo library.',
    };
  }
}

/**
 * Read a local image URI into base64 for multimodal AI vision requests.
 */
export async function readFileAsBase64(uri: string): Promise<string> {
  if (!uri) throw new Error('Image URI is missing.');
  if (uri.startsWith('data:')) {
    const comma = uri.indexOf(',');
    if (comma >= 0) return uri.slice(comma + 1);
  }
  if (Platform.OS === 'web') {
    const res = await fetch(uri);
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const out = typeof reader.result === 'string' ? reader.result : '';
        const comma = out.indexOf(',');
        resolve(comma >= 0 ? out.slice(comma + 1) : out);
      };
      reader.onerror = () => reject(new Error('Failed to read image bytes.'));
      reader.readAsDataURL(blob);
    });
  }
  return await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
}
