export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

const COMMON_TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Toronto',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'Europe/Zurich',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Shanghai',
  'Australia/Sydney',
  'Pacific/Auckland',
];

export function detectDeviceTimeZone(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (resolved && resolved.trim().length > 0 && resolved.trim().length <= 64) {
      return resolved.trim();
    }
  } catch {
    // Ignore Intl errors in restricted runtimes
  }
  return DEFAULT_TIMEZONE;
}

export function isValidTimeZone(value: string): boolean {
  const candidate = value.trim();
  if (!candidate || candidate.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate });
    return true;
  } catch {
    return false;
  }
}

export function getSuggestedTimeZones(extraZones: Array<string | undefined | null> = []): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const candidate of [...extraZones, ...COMMON_TIMEZONES]) {
    const trimmed = candidate?.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result;
}
