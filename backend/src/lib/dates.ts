export const DEFAULT_USER_TIMEZONE = 'Asia/Kolkata';

export interface ZonedDateParts {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
}

export interface ZonedClockParts extends ZonedDateParts {
    second: number;
    millisecond: number;
}

const YYYY_MM_DD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const UTC_MIDNIGHT_ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T00:00:00(?:\.0+)?(?:Z|\+00:00|-00:00)$/i;

/** Checks whether a string is a valid, bounded IANA timezone identifier. */
export function isValidTimeZone(timeZone: string): boolean {
    const candidate = timeZone.trim();
    if (!candidate || candidate.length > 64) return false;
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: candidate });
        return true;
    } catch {
        return false;
    }
}

/** Validates an IANA timezone string, falling back to `Asia/Kolkata`. */
export function normalizeTimeZone(timeZone?: string | null): string {
    const candidate = timeZone?.trim();
    if (!candidate || !isValidTimeZone(candidate)) return DEFAULT_USER_TIMEZONE;
    return candidate;
}

/** Calendar fields as read on the user's own wall clock. */
export function zonedDateParts(date: Date, timeZone: string): ZonedDateParts {
    try {
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
        }).formatToParts(date);
        const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
        const hour = get('hour') === 24 ? 0 : get('hour');
        const result = { year: get('year'), month: get('month'), day: get('day'), hour, minute: get('minute') };
        if (result.year && result.month && result.day) return result;
    } catch {
        // fall through to UTC
    }
    return {
        year: date.getUTCFullYear(),
        month: date.getUTCMonth() + 1,
        day: date.getUTCDate(),
        hour: date.getUTCHours(),
        minute: date.getUTCMinutes(),
    };
}

/** `YYYY-MM` of the calendar month the user is in, not of the UTC instant. */
export function zonedMonthKey(date: Date, timeZone: string): string {
    const { year, month } = zonedDateParts(date, timeZone);
    return `${year}-${String(month).padStart(2, '0')}`;
}

/** The instant at which the given calendar day starts in the user's timezone. */
export function zonedMidnight(year: number, month: number, day: number, timeZone: string): Date {
    const wallClock = Date.UTC(year, month - 1, day);
    let instant = wallClock;
    for (let attempt = 0; attempt < 2; attempt += 1) {
        const parts = zonedDateParts(new Date(instant), timeZone);
        const localAsUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
        instant = wallClock - (localAsUtc - instant);
    }
    return new Date(instant);
}

/**
 * Start of the calendar day in the user's own timezone, expressed as a UTC instant.
 * Snapshots are keyed by this value so "today" means the user's today, not UTC's.
 */
export function zonedDayStart(date: Date, timeZone: string): Date {
    const parts = zonedDateParts(date, timeZone);
    return zonedMidnight(parts.year, parts.month, parts.day, timeZone);
}

/**
 * The user's calendar date as a date-only value (UTC midnight).
 *
 * Transactions store `date` as UTC midnight of their calendar day, so windows
 * must use the same shape: a local-midnight instant shifts west of UTC and
 * drops the 1st of every month out of its own month.
 */
export function calendarDay(date: Date, timeZone: string): Date {
    const { year, month, day } = zonedDateParts(date, timeZone);
    return new Date(Date.UTC(year, month - 1, day));
}

/** Full wall-clock fields (including seconds & ms) in the user's own timezone. */
export function zonedClockParts(date: Date, timeZone: string): ZonedClockParts {
    const tz = normalizeTimeZone(timeZone);
    try {
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone: tz,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false,
        }).formatToParts(date);
        const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
        const hour = get('hour') === 24 ? 0 : get('hour');
        const year = get('year');
        const month = get('month');
        const day = get('day');
        if (year && month && day) {
            return {
                year,
                month,
                day,
                hour,
                minute: get('minute'),
                second: get('second'),
                millisecond: date.getUTCMilliseconds(),
            };
        }
    } catch {
        // fall through to UTC
    }
    return {
        year: date.getUTCFullYear(),
        month: date.getUTCMonth() + 1,
        day: date.getUTCDate(),
        hour: date.getUTCHours(),
        minute: date.getUTCMinutes(),
        second: date.getUTCSeconds(),
        millisecond: date.getUTCMilliseconds(),
    };
}

/** `YYYY-MM-DD` of the calendar day the user is in for the given timezone. */
export function zonedDayKey(date: Date, timeZone?: string | null): string {
    const { year, month, day } = zonedClockParts(date, normalizeTimeZone(timeZone));
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Extracts explicit calendar-day-only parts when the input carries no real time of day
 * (`YYYY-MM-DD` or a UTC-midnight timestamp sent by date-only forms/tools).
 */
export function extractCalendarDateOnly(input: Date | string): { year: number; month: number; day: number } | null {
    if (typeof input === 'string') {
        const trimmed = input.trim();
        const plain = YYYY_MM_DD_RE.exec(trimmed) ?? UTC_MIDNIGHT_ISO_RE.exec(trimmed);
        if (!plain) return null;
        return { year: Number(plain[1]), month: Number(plain[2]), day: Number(plain[3]) };
    }
    if (
        input instanceof Date &&
        !Number.isNaN(input.getTime()) &&
        input.getUTCHours() === 0 &&
        input.getUTCMinutes() === 0 &&
        input.getUTCSeconds() === 0 &&
        input.getUTCMilliseconds() === 0
    ) {
        return {
            year: input.getUTCFullYear(),
            month: input.getUTCMonth() + 1,
            day: input.getUTCDate(),
        };
    }
    return null;
}

/**
 * Resolves a transaction `DateTime` consistently across Web, Mobile, API, MCP, AI, and jobs:
 * - Stored timestamp keeps the user's calendar date in its `YYYY-MM-DD` component (so date-only
 *   UI display, filters, and reports stay invariant across timezones) AND the user's wall-clock
 *   time-of-day in `timeZone` so `orderBy: [{ date: 'desc' }, { id: 'desc' }]` sorts every entry
 *   source chronologically without server-timezone or midnight-vs-now drift.
 */
export function resolveUserTransactionDate(
    input: Date | string | null | undefined,
    timeZone?: string | null,
    now: Date = new Date(),
): Date {
    const tz = normalizeTimeZone(timeZone);
    const clock = zonedClockParts(now, tz);

    if (input === undefined || input === null || input === '') {
        return new Date(Date.UTC(clock.year, clock.month - 1, clock.day, clock.hour, clock.minute, clock.second, clock.millisecond));
    }

    const calendarOnly = extractCalendarDateOnly(input);
    if (calendarOnly) {
        const probe = new Date(Date.UTC(calendarOnly.year, calendarOnly.month - 1, calendarOnly.day));
        if (
            Number.isNaN(probe.getTime()) ||
            probe.getUTCFullYear() !== calendarOnly.year ||
            probe.getUTCMonth() !== calendarOnly.month - 1 ||
            probe.getUTCDate() !== calendarOnly.day
        ) {
            return new Date(NaN);
        }
        return new Date(
            Date.UTC(
                calendarOnly.year,
                calendarOnly.month - 1,
                calendarOnly.day,
                clock.hour,
                clock.minute,
                clock.second,
                clock.millisecond,
            ),
        );
    }

    const instant = input instanceof Date ? input : new Date(input);
    if (Number.isNaN(instant.getTime())) return new Date(NaN);

    const instantClock = zonedClockParts(instant, tz);
    return new Date(
        Date.UTC(
            instantClock.year,
            instantClock.month - 1,
            instantClock.day,
            instantClock.hour,
            instantClock.minute,
            instantClock.second,
            instantClock.millisecond,
        ),
    );
}

export function utcDayStart(date: Date): Date {
    const start = new Date(date);
    start.setUTCHours(0, 0, 0, 0);
    return start;
}

/**
 * StoredDate helpers (M28). Transaction dates are stored pseudo-UTC: the UTC
 * fields ARE the user's wall-clock fields. Bucketing must read the stored
 * fields directly — applying a timezone conversion on top double-shifts
 * evening transactions into the next day/month.
 */
export function storedDateParts(stored: Date): { year: number; month: number; day: number } {
    return { year: stored.getUTCFullYear(), month: stored.getUTCMonth() + 1, day: stored.getUTCDate() };
}
export function storedMonthKey(stored: Date): string {
    const { year, month } = storedDateParts(stored);
    return `${year}-${String(month).padStart(2, '0')}`;
}
export function storedDayKey(stored: Date): string {
    const { year, month, day } = storedDateParts(stored);
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
/** SQL expression for the stored month key — no AT TIME ZONE on stored dates. */
export const STORED_MONTH_SQL = `to_char(t."date", 'YYYY-MM')`;
export const STORED_DAY_SQL = `to_char(t."date", 'YYYY-MM-DD')`;
