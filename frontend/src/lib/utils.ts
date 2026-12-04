import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs))
}

/**
 * A calendar day read as a local date. `new Date('2026-12-01')` is UTC midnight
 * and lands on 30 November anywhere west of UTC, so day strings are parsed here.
 */
export function calendarDay(value: string | Date): Date {
    if (value instanceof Date) return value
    const parts = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
    return parts ? new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])) : new Date(value)
}

/** The calendar day as `YYYY-MM-DD`, without a timezone round trip. */
export function dayKey(value: string | Date): string {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10)
    const date = value instanceof Date ? value : new Date(value)
    const month = String(date.getMonth() + 1).padStart(2, '0')
    return `${date.getFullYear()}-${month}-${String(date.getDate()).padStart(2, '0')}`
}
