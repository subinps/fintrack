import { Platform } from 'react-native';
import { captureReceiptPhoto, consumePendingReceiptPhoto, MAX_ATTACHMENT_BYTES } from './attachments';

const mockGetCameraPermissionsAsync = jest.fn();
const mockRequestCameraPermissionsAsync = jest.fn();
const mockLaunchCameraAsync = jest.fn();
const mockGetPendingResultAsync = jest.fn();

jest.mock('expo-image-picker', () => ({
  getCameraPermissionsAsync: (...args: unknown[]) => mockGetCameraPermissionsAsync(...args),
  requestCameraPermissionsAsync: (...args: unknown[]) => mockRequestCameraPermissionsAsync(...args),
  launchCameraAsync: (...args: unknown[]) => mockLaunchCameraAsync(...args),
  getPendingResultAsync: (...args: unknown[]) => mockGetPendingResultAsync(...args),
}));

jest.mock('expo-file-system', () => ({
  getInfoAsync: jest.fn(async () => ({ exists: true, size: 1024 })),
  cacheDirectory: 'file:///cache/',
}));

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(),
}));

describe('captureReceiptPhoto', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetCameraPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
    mockGetPendingResultAsync.mockResolvedValue(null);
  });

  it('rejects gracefully when camera permission is denied', async () => {
    mockRequestCameraPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: true });

    const res = await captureReceiptPhoto();
    expect(res.files).toEqual([]);
    expect(res.rejectedReason).toContain('Camera permission');
    expect(mockLaunchCameraAsync).not.toHaveBeenCalled();
  });

  it('explains settings recovery when camera permission cannot ask again', async () => {
    mockRequestCameraPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: false });

    const res = await captureReceiptPhoto();
    expect(res.files).toEqual([]);
    expect(res.rejectedReason).toContain('device Settings');
    expect(mockLaunchCameraAsync).not.toHaveBeenCalled();
  });

  it('captures and normalizes receipt image when already permitted without re-prompting', async () => {
    mockGetCameraPermissionsAsync.mockResolvedValueOnce({ granted: true, canAskAgain: true });
    mockLaunchCameraAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [
        {
          uri: 'file:///tmp/IMG_1234.jpg',
          fileName: 'dinner_bill.jpg',
          mimeType: 'image/jpeg',
          fileSize: 420_000,
        },
      ],
    });

    const res = await captureReceiptPhoto();
    expect(mockRequestCameraPermissionsAsync).not.toHaveBeenCalled();
    expect(res.rejectedReason).toBeUndefined();
    expect(res.files).toEqual([
      {
        uri: 'file:///tmp/IMG_1234.jpg',
        name: 'dinner_bill.jpg',
        mimeType: 'image/jpeg',
        size: 420_000,
      },
    ]);
  });

  it('skips captured photo exceeding 5 MB limit', async () => {
    mockRequestCameraPermissionsAsync.mockResolvedValueOnce({ granted: true });
    mockLaunchCameraAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [
        {
          uri: 'file:///tmp/huge.jpg',
          fileSize: MAX_ATTACHMENT_BYTES + 1,
        },
      ],
    });

    const res = await captureReceiptPhoto();
    expect(res.files).toEqual([]);
    expect(res.rejectedReason).toContain('5 MB limit');
  });

  it('returns rejectedReason instead of throwing when native camera launch errors', async () => {
    mockGetCameraPermissionsAsync.mockResolvedValueOnce({ granted: true });
    mockLaunchCameraAsync.mockRejectedValueOnce(new Error('Failed to resolve activity to handle the intent'));

    const res = await captureReceiptPhoto();
    expect(res.files).toEqual([]);
    expect(res.rejectedReason).toContain('No camera app');
  });

  it('recovers pending photo result after Android activity destruction', async () => {
    const originalOs = Platform.OS;
    Platform.OS = 'android';
    try {
      mockGetPendingResultAsync.mockResolvedValueOnce([
        {
          canceled: false,
          assets: [
            {
              uri: 'file:///tmp/recovered.jpg',
              fileName: 'recovered.jpg',
              mimeType: 'image/jpeg',
              fileSize: 25_000,
            },
          ],
        },
      ]);

      const res = await consumePendingReceiptPhoto();
      expect(res.files).toEqual([
        {
          uri: 'file:///tmp/recovered.jpg',
          name: 'recovered.jpg',
          mimeType: 'image/jpeg',
          size: 25_000,
        },
      ]);
    } finally {
      Platform.OS = originalOs;
    }
  });
});
