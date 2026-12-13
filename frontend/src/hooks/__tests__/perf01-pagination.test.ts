import { describe, expect, it, vi } from 'vitest';
import api from '../../lib/api';
import { fetchAllTransactionPages } from '../useQueries';

describe('PERF-01 bounded cursor helper', () => {
  it('collects all pages cleanly with limit=200 without sending limit=-1', async () => {
    const getSpy = vi.spyOn(api, 'get').mockImplementation(async (_url, config) => {
      const params = (config?.params ?? {}) as { limit?: number; cursor?: string; status?: string };
      expect(params.limit).toBe(200);
      expect(params.status).toBe('VOIDED');
      if (!params.cursor) {
        return {
          data: {
            data: Array.from({ length: 200 }, (_, i) => ({ id: i + 1 })),
            pagination: { total: 240, nextCursor: 'page-2' },
          },
        } as any;
      }
      return {
        data: {
          data: Array.from({ length: 40 }, (_, i) => ({ id: 201 + i })),
          pagination: { total: 240, nextCursor: null },
        },
      } as any;
    });

    try {
      const result = await fetchAllTransactionPages({ status: 'VOIDED' });
      expect(result.data).toHaveLength(240);
      expect(result.pagination.total).toBe(240);
      expect(getSpy).toHaveBeenCalledTimes(2);
    } finally {
      getSpy.mockRestore();
    }
  });
});
