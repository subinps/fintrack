jest.mock('../../lib/api', () => ({
  __esModule: true,
  default: { get: jest.fn() },
}));

import api from '../../lib/api';
import { fetchSearchResults } from '../useAnalytics';

const mockGet = api.get as jest.Mock;

describe('mobile global search request', () => {
  beforeEach(() => {
    mockGet.mockReset();
  });

  test('calls the canonical /search endpoint the backend actually mounts', async () => {
    const payload = {
      query: 'Rent',
      transactions: [
        {
          id: 7,
          date: '2026-12-01T00:00:00.000Z',
          description: 'Rent',
          amount: '-15000.00',
          accountName: 'HDFC Savings',
          tags: ['rent'],
        },
      ],
      accounts: [],
      totals: { transactions: 1, accounts: 0 },
    };
    mockGet.mockResolvedValue({ data: payload });

    await expect(fetchSearchResults('Rent')).resolves.toEqual(payload);
    // Regression: /insights/search exists only in the local-mode router.
    // Hosted, the insights router is mounted at /api and search is /api/search,
    // so the old path 404ed every time and Try again could never recover.
    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockGet).toHaveBeenCalledWith('/search', { params: { q: 'Rent' } });
  });

  test('passes the trimmed term through as the q param', async () => {
    mockGet.mockResolvedValue({
      data: { query: 'UPI', transactions: [], accounts: [], totals: { transactions: 0, accounts: 0 } },
    });

    await fetchSearchResults('UPI');
    expect(mockGet).toHaveBeenCalledWith('/search', { params: { q: 'UPI' } });
  });
});
