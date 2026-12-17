import { selectNetWorthChartPoints } from '../netWorthChart';

describe('selectNetWorthChartPoints', () => {
  const nowMs = Date.UTC(2026, 11, 18); // 2026-12-18 UTC

  it('uses daily progression for 1M even when monthly timeline has a point', () => {
    const result = selectNetWorthChartPoints({
      range: '1M',
      timelinePoints: [{ month: '2026-12', label: 'Dec', assets: 500000, liabilities: 0, netWorth: 500000 }],
      dailyPoints: [
        { date: '2026-12-01', netWorth: 300000, assets: 300000, liabilities: 0 },
        { date: '2026-12-10', netWorth: 420000, assets: 420000, liabilities: 0 },
        { date: '2026-12-18', netWorth: 500000, assets: 500000, liabilities: 0 },
      ],
      liveNetWorthPaise: 500000,
      hasAccounts: true,
      nowMs,
    });

    expect(result.map((p) => p.value)).toEqual([300000, 420000, 500000]);
  });

  it('falls back to daily points on 6M when ledger only spans the current month', () => {
    const result = selectNetWorthChartPoints({
      range: '6M',
      timelinePoints: [{ month: '2026-12', label: 'Dec', assets: 500000, liabilities: 0, netWorth: 500000 }],
      dailyPoints: [
        { date: '2026-12-02', netWorth: 200000, assets: 200000, liabilities: 0 },
        { date: '2026-12-18', netWorth: 500000, assets: 500000, liabilities: 0 },
      ],
      liveNetWorthPaise: 500000,
      hasAccounts: true,
      nowMs,
    });

    expect(result.map((p) => p.value)).toEqual([200000, 500000]);
  });

  it('uses monthly trajectory on 3M/6M/1Y when at least 2 months exist', () => {
    const result = selectNetWorthChartPoints({
      range: '3M',
      timelinePoints: [
        { month: '2026-10', label: 'Oct', assets: 250000, liabilities: 0, netWorth: 250000 },
        { month: '2026-11', label: 'Nov', assets: 350000, liabilities: 0, netWorth: 350000 },
        { month: '2026-12', label: 'Dec', assets: 500000, liabilities: 0, netWorth: 500000 },
      ],
      dailyPoints: [{ date: '2026-12-18', netWorth: 500000, assets: 500000, liabilities: 0 }],
      liveNetWorthPaise: 500000,
      hasAccounts: true,
      nowMs,
    });

    expect(result).toEqual([
      { label: 'Oct', value: 250000 },
      { label: 'Nov', value: 350000 },
      { label: 'Dec', value: 500000 },
    ]);
  });

  it('keeps a single live point for Day-1 users with accounts instead of showing an empty chart', () => {
    const result = selectNetWorthChartPoints({
      range: '6M',
      timelinePoints: [],
      dailyPoints: [],
      liveNetWorthPaise: 1250000,
      hasAccounts: true,
      nowMs,
    });

    expect(result).toEqual([{ label: 'Today', value: 1250000 }]);
  });

  it('returns empty only when the user has no accounts and no points', () => {
    const result = selectNetWorthChartPoints({
      range: '6M',
      timelinePoints: [],
      dailyPoints: [],
      liveNetWorthPaise: 0,
      hasAccounts: false,
      nowMs,
    });

    expect(result).toEqual([]);
  });
});
