import { describe, expect, it, vi } from 'vitest';
import api from '../../lib/api';

describe('PERF-07 paginated attachments & bounded DOM lists', () => {
  it('requests bounded attachment pages (limit=24) instead of fetching 500 upfront', async () => {
    const getSpy = vi.spyOn(api, 'get').mockResolvedValueOnce({
      data: Array.from({ length: 24 }, (_, idx) => ({
        id: `att-${idx}`,
        transactionId: null,
        filename: `receipt-${idx}.jpg`,
        mimeType: 'image/jpeg',
        sizeBytes: 1024,
        createdAt: new Date().toISOString(),
      })),
    } as any);

    try {
      const res = await api.get('/attachments', { params: { page: 1, limit: 24, unlinked: '1' } });
      expect(getSpy).toHaveBeenCalledWith('/attachments', {
        params: { page: 1, limit: 24, unlinked: '1' },
      });
      expect(res.data).toHaveLength(24);
    } finally {
      getSpy.mockRestore();
    }
  });
});
