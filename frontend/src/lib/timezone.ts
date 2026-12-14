export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

const FALLBACK_TIMEZONES = [
  'UTC',
  'Asia/Kolkata',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Shanghai',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'Europe/Zurich',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Toronto',
  'America/Sao_Paulo',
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
    // Ignore Intl errors in restricted environments
  }
  return DEFAULT_TIMEZONE;
}

export function getSupportedTimeZones(extraZones: Array<string | undefined | null> = []): string[] {
  const intlWithSupported = Intl as unknown as {
    supportedValuesOf?: (key: string) => string[];
  };
  let zones: string[];
  try {
    const supported = intlWithSupported.supportedValuesOf?.('timeZone');
    zones = Array.isArray(supported) && supported.length > 0 ? [...supported] : [...FALLBACK_TIMEZONES];
  } catch {
    zones = [...FALLBACK_TIMEZONES];
  }

  const seen = new Set(zones);
  for (const extra of extraZones) {
    const trimmed = extra?.trim();
    if (trimmed && !seen.has(trimmed)) {
      zones.unshift(trimmed);
      seen.add(trimmed);
    }
  }
  return zones;
}
