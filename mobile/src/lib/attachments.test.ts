import { captureReceiptPhoto, MAX_ATTACHMENT_BYTES } from './attachments';

const mockRequestCameraPermissionsAsync = jest.fn();
const mockLaunchCameraAsync = jest.fn();

jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: (...args: unknown[]) => mockRequestCameraPermissionsAsync(...args),
  launchCameraAsync: (...args: unknown[]) => mockLaunchCameraAsync(...args),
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
  });

  it('rejects gracefully when camera permission is denied', async () => {
    mockRequestCameraPermissionsAsync.mockResolvedValueOnce({ granted: false });

    const res = await captureReceiptPhoto();
    expect(res.files).toEqual([]);
    expect(res.rejectedReason).toContain('Camera permission');
    expect(mockLaunchCameraAsync).not.toHaveBeenCalled();
  });

  it('captures and normalizes receipt image when permitted', async () => {
    mockRequestCameraPermissionsAsync.mockResolvedValueOnce({ granted: true });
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
});
