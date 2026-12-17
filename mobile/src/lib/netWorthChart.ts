import type { OverviewRange } from './overviewLayout';
import type { Point } from '../design-system';
import type { NetWorthPoint } from '../hooks/useAnalytics';
import type { NetWorthTimelinePoint } from '../hooks/useQueries';

export const NET_WORTH_RANGE_DAYS: Record<OverviewRange, number> = {
  '1M': 31,
  '3M': 92,
  '6M': 183,
  '1Y': 366,
};

export const NET_WORTH_RANGE_MONTHS: Record<OverviewRange, number> = {
  '1M': 1,
  '3M': 3,
  '6M': 6,
  '1Y': 12,
};

function parseCalendarDateUtcMs(raw: string): number {
  const isoDay = raw.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoDay)) {
    const [y, m, d] = isoDay.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  }
  return new Date(raw).getTime();
}

function formatDailyLabel(raw: string, locale: string): string {
  const isoDay = raw.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoDay)) {
    const [y, m, d] = isoDay.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale || 'en-IN', {
      day: '2-digit',
      month: 'short',
      timeZone: 'UTC',
    });
  }
  return new Date(raw).toLocaleDateString(locale || 'en-IN', { day: '2-digit', month: 'short' });
}

export function selectNetWorthChartPoints(params: {
  range: OverviewRange;
  timelinePoints?: NetWorthTimelinePoint[] | null;
  dailyPoints?: NetWorthPoint[] | null;
  liveNetWorthPaise: number;
  hasAccounts: boolean;
  locale?: string;
  nowMs?: number;
}): Point[] {
  const {
    range,
    timelinePoints: rawTimeline,
    dailyPoints: rawDaily,
    liveNetWorthPaise,
    hasAccounts,
    locale = 'en-IN',
    nowMs = Date.now(),
  } = params;

  const timelinePoints = rawTimeline ?? [];
  const dailyPoints = rawDaily ?? [];

  // Multi-month ranges use month-end timeline when at least 2 months of history exist.
  // For 1M, or when activity only spans the current month, prefer daily progression so
  // users see their intra-month curve instead of collapsing to a single monthly point.
  if (range !== '1M' && timelinePoints.length >= 2) {
    return timelinePoints.map((point) => ({
      label: point.label,
      value: point.netWorth,
    }));
  }

  const cutoff = nowMs - NET_WORTH_RANGE_DAYS[range] * 86_400_000;
  const filteredDaily = dailyPoints.filter((point) => parseCalendarDateUtcMs(point.date) >= cutoff);
  const dailyRows = filteredDaily.length >= 2 ? filteredDaily : dailyPoints.slice(-12);

  if (dailyRows.length >= 2) {
    return dailyRows.map((point) => ({
      label: formatDailyLabel(point.date, locale),
      value: point.netWorth,
    }));
  }

  // Fallback for brand-new users with only 1 day/month of activity so the chart shows a
  // live starting baseline instead of claiming a snapshot is missing.
  if (dailyPoints.length === 1) {
    return [
      {
        label: formatDailyLabel(dailyPoints[0].date, locale),
        value: dailyPoints[0].netWorth,
      },
    ];
  }

  if (timelinePoints.length === 1) {
    return [
      {
        label: timelinePoints[0].label,
        value: timelinePoints[0].netWorth,
      },
    ];
  }

  if (hasAccounts) {
    return [{ label: 'Today', value: liveNetWorthPaise }];
  }

  return [];
}
