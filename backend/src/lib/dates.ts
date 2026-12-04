export interface ZonedDateParts {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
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

export function utcDayStart(date: Date): Date {
    const start = new Date(date);
    start.setUTCHours(0, 0, 0, 0);
    return start;
}
