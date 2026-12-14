import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isValidTimeZone, normalizeTimeZone, resolveUserTransactionDate, zonedClockParts, zonedDayKey } from '../src/lib/dates';

describe('User-timezone transaction datetime resolution', () => {
    it('computes user wall-clock calendar day and time rather than UTC or server timezone', () => {
        // 2026-12-14T19:30:15.250Z = 2026-12-15 01:00:15.250 in Asia/Kolkata (+05:30)
        //                          = 2026-12-14 14:30:15.250 in America/New_York (-05:00)
        const now = new Date('2026-12-14T19:30:15.250Z');

        assert.equal(zonedDayKey(now, 'Asia/Kolkata'), '2026-12-15');
        assert.equal(zonedDayKey(now, 'America/New_York'), '2026-12-14');

        const istClock = zonedClockParts(now, 'Asia/Kolkata');
        assert.equal(istClock.year, 2026);
        assert.equal(istClock.month, 12);
        assert.equal(istClock.day, 15);
        assert.equal(istClock.hour, 1);
        assert.equal(istClock.minute, 0);
        assert.equal(istClock.second, 15);
        assert.equal(istClock.millisecond, 250);

        const istDefault = resolveUserTransactionDate(undefined, 'Asia/Kolkata', now);
        assert.equal(istDefault.toISOString(), '2026-12-15T01:00:15.250Z');

        const nyDefault = resolveUserTransactionDate(undefined, 'America/New_York', now);
        assert.equal(nyDefault.toISOString(), '2026-12-14T14:30:15.250Z');
    });

    it('attaches user wall-clock time-of-day to date-only inputs so manual, API, and MCP sort chronologically', () => {
        // User in Asia/Kolkata enters a manual transaction at 10:00:05 IST,
        // then enters an MCP transaction for the same day at 10:02:10 IST.
        const t1 = new Date('2026-12-14T04:30:05.100Z'); // 10:00:05.100 IST
        const t2 = new Date('2026-12-14T04:32:10.400Z'); // 10:02:10.400 IST

        const manualWebUtcMidnight = resolveUserTransactionDate('2026-12-14T00:00:00.000Z', 'Asia/Kolkata', t1);
        const mcpPlainDate = resolveUserTransactionDate('2026-12-14', 'Asia/Kolkata', t2);
        const mcpOmittedDate = resolveUserTransactionDate(undefined, 'Asia/Kolkata', t2);

        assert.equal(manualWebUtcMidnight.toISOString(), '2026-12-14T10:00:05.100Z');
        assert.equal(mcpPlainDate.toISOString(), '2026-12-14T10:02:10.400Z');
        assert.equal(mcpOmittedDate.toISOString(), '2026-12-14T10:02:10.400Z');
        assert.ok(mcpPlainDate.getTime() > manualWebUtcMidnight.getTime());
    });

    it('converts explicit full ISO datetimes into the user timezone instead of trusting raw UTC day', () => {
        // 2026-12-14T19:00:00.000Z is 2026-12-15 00:30:00 IST
        const resolved = resolveUserTransactionDate('2026-12-14T19:00:00.000Z', 'Asia/Kolkata');
        assert.equal(resolved.toISOString(), '2026-12-15T00:30:00.000Z');

        // Explicit offset ISO string is also normalized into user timezone
        const withOffset = resolveUserTransactionDate('2026-12-15T00:30:00+05:30', 'Asia/Kolkata');
        assert.equal(withOffset.toISOString(), '2026-12-15T00:30:00.000Z');
    });

    it('validates IANA timezones strictly and falls back cleanly when invalid', () => {
        assert.equal(isValidTimeZone('Asia/Kolkata'), true);
        assert.equal(isValidTimeZone('America/New_York'), true);
        assert.equal(isValidTimeZone('Europe/London'), true);
        assert.equal(isValidTimeZone(''), false);
        assert.equal(isValidTimeZone('Mars/Olympus'), false);
        assert.equal(isValidTimeZone('A'.repeat(65)), false);

        assert.equal(normalizeTimeZone('America/New_York'), 'America/New_York');
        assert.equal(normalizeTimeZone('Mars/Olympus'), 'Asia/Kolkata');
        assert.equal(normalizeTimeZone(undefined), 'Asia/Kolkata');
    });
});
