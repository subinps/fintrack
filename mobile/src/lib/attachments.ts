import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { getAccessToken, getApiBaseUrl } from './api';
import type { MobilePickedFile, TransactionAttachment } from '../hooks/useQueries';

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_TX = 10;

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

export async function downloadAttachmentToCache(
  attachment: Pick<TransactionAttachment, 'id' | 'filename'>,
): Promise<string> {
  if (Platform.OS === 'web') {
    throw new Error('Use browser download on web.');
  }
  const [baseUrl, token] = await Promise.all([getApiBaseUrl(), getAccessToken()]);
  const trimmedBase = baseUrl.replace(/\/+$/, '');
  const cleanName = (attachment.filename || 'receipt').replace(/[^a-zA-Z0-9._-]/g, '_');
  const dir = FileSystem.cacheDirectory || FileSystem.documentDirectory;
  if (!dir) throw new Error('Cache directory unavailable on this device.');
  const targetUri = `${dir}fintrack-att-${attachment.id}-${cleanName}`;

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
