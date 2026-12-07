const MAX_RECEIPT_DIMENSION = 1600;
const MIN_COMPRESS_BYTES = 120 * 1024;
const COMPRESSIBLE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export interface CompressedReceiptResult {
  file: File;
  originalBytes: number;
  finalBytes: number;
  compressed: boolean;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image'));
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function replaceExtension(filename: string, ext: string): string {
  const dot = filename.lastIndexOf('.');
  const base = dot > 0 ? filename.slice(0, dot) : filename;
  return `${base}.${ext}`;
}

/**
 * Resizes and compresses receipt photos client-side before upload so mobile and
 * desktop uploads stay fast and fit comfortably inside free object-storage tiers.
 */
export async function compressReceiptFile(file: File): Promise<CompressedReceiptResult> {
  const originalBytes = file.size;
  if (!COMPRESSIBLE_TYPES.has(file.type) || originalBytes <= MIN_COMPRESS_BYTES) {
    return { file, originalBytes, finalBytes: originalBytes, compressed: false };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const maxSide = Math.max(img.naturalWidth, img.naturalHeight);
    const scale = maxSide > MAX_RECEIPT_DIMENSION ? MAX_RECEIPT_DIMENSION / maxSide : 1;
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { file, originalBytes, finalBytes: originalBytes, compressed: false };
    }
    ctx.drawImage(img, 0, 0, width, height);

    let blob = await canvasToBlob(canvas, 'image/webp', 0.78);
    let targetType = 'image/webp';
    let targetExt = 'webp';

    if (!blob || blob.type !== 'image/webp') {
      blob = await canvasToBlob(canvas, 'image/jpeg', 0.8);
      targetType = 'image/jpeg';
      targetExt = 'jpg';
    }

    if (!blob || blob.size >= originalBytes) {
      return { file, originalBytes, finalBytes: originalBytes, compressed: false };
    }

    const compressedFile = new File([blob], replaceExtension(file.name, targetExt), {
      type: targetType,
      lastModified: file.lastModified,
    });

    return {
      file: compressedFile,
      originalBytes,
      finalBytes: compressedFile.size,
      compressed: true,
    };
  } catch {
    return { file, originalBytes, finalBytes: originalBytes, compressed: false };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
