export const MAX_RULE_PATTERN_LENGTH = 160;
export const MAX_RULE_INPUT_LENGTH = 500;
const MAX_QUANTIFIER_BOUND = 50;
const MAX_WILDCARD_QUANTIFIERS = 2;

interface GroupFrame {
    hasInnerQuantifier: boolean;
    hasAlternation: boolean;
}

function readQuantifier(pattern: string, start: number): { end: number; multiplying: boolean; exceedsBound: boolean } | null {
    if (start >= pattern.length) return null;
    const ch = pattern[start];
    if (ch === '+' || ch === '*') {
        const end = pattern[start + 1] === '?' ? start + 2 : start + 1;
        return { end, multiplying: true, exceedsBound: false };
    }
    if (ch === '?') {
        const end = pattern[start + 1] === '?' ? start + 2 : start + 1;
        return { end, multiplying: false, exceedsBound: false };
    }
    if (ch === '{') {
        const match = /^\{(\d+)(?:,(\d*))?\}/.exec(pattern.slice(start));
        if (!match) return null;
        const min = Number.parseInt(match[1], 10);
        const rawMax = match[2];
        const max = rawMax === undefined ? min : rawMax === '' ? Number.POSITIVE_INFINITY : Number.parseInt(rawMax, 10);
        const endAfterBraces = start + match[0].length;
        const end = pattern[endAfterBraces] === '?' ? endAfterBraces + 1 : endAfterBraces;
        const exceedsBound = min > MAX_QUANTIFIER_BOUND || (Number.isFinite(max) && max > MAX_QUANTIFIER_BOUND) || max < min;
        return { end, multiplying: max > 1, exceedsBound };
    }
    return null;
}

function findCharClassEnd(pattern: string, start: number): number {
    for (let i = start; i < pattern.length; i += 1) {
        if (pattern[i] === '\\') {
            i += 1;
            continue;
        }
        if (pattern[i] === ']') return i;
    }
    return -1;
}

/**
 * Validates user-supplied rule regular expressions against catastrophic
 * backtracking (nested quantifiers, quantified alternations, lookarounds,
 * backreferences, and unbounded repetition storms).
 */
export function compileSafeRegex(pattern: string): { ok: true; regex: RegExp } | { ok: false; error: string } {
    if (typeof pattern !== 'string' || pattern.length === 0) {
        return { ok: false, error: 'Regular expression pattern cannot be empty.' };
    }
    if (pattern.length > MAX_RULE_PATTERN_LENGTH) {
        return { ok: false, error: `Regular expression pattern exceeds ${MAX_RULE_PATTERN_LENGTH} characters.` };
    }

    const frames: GroupFrame[] = [{ hasInnerQuantifier: false, hasAlternation: false }];
    let inCharClass = false;
    let isBroadCharClass = false;
    let wildcardQuantifiers = 0;

    for (let i = 0; i < pattern.length; i += 1) {
        const ch = pattern[i];
        if (ch === '\\') {
            const next = pattern[i + 1];
            if (next === undefined) {
                return { ok: false, error: 'Regular expression ends with an incomplete escape.' };
            }
            if (!inCharClass && ((next >= '1' && next <= '9') || next === 'k')) {
                return { ok: false, error: 'Backreferences are not allowed in import rule patterns.' };
            }
            i += 1;
            const q = !inCharClass ? readQuantifier(pattern, i + 1) : null;
            if (q) {
                if (q.exceedsBound) return { ok: false, error: 'Repetition count is too large.' };
                frames[frames.length - 1].hasInnerQuantifier = true;
                i = q.end - 1;
            }
            continue;
        }

        if (inCharClass) {
            if (ch === ']') {
                inCharClass = false;
                const q = readQuantifier(pattern, i + 1);
                if (q) {
                    if (q.exceedsBound) return { ok: false, error: 'Repetition count is too large.' };
                    if (q.multiplying && isBroadCharClass) {
                        wildcardQuantifiers += 1;
                        if (wildcardQuantifiers > MAX_WILDCARD_QUANTIFIERS) {
                            return { ok: false, error: 'Too many unbounded wildcards in pattern.' };
                        }
                    }
                    frames[frames.length - 1].hasInnerQuantifier = true;
                    i = q.end - 1;
                }
                isBroadCharClass = false;
            }
            continue;
        }

        if (ch === '[') {
            inCharClass = true;
            const classClose = findCharClassEnd(pattern, i + 1);
            const body = classClose > i ? pattern.slice(i + 1, classClose) : '';
            isBroadCharClass =
                body.startsWith('^') ||
                body.includes('\\s') && body.includes('\\S') ||
                body.includes('\\d') && body.includes('\\D') ||
                body.includes('\\w') && body.includes('\\W');
            continue;
        }

        if (ch === '(') {
            if (pattern[i + 1] === '?') {
                const rest = pattern.slice(i);
                if (/^\(\?(?:=|!|<=|<!)/.test(rest)) {
                    return { ok: false, error: 'Lookarounds are not allowed in import rule patterns.' };
                }
            }
            frames.push({ hasInnerQuantifier: false, hasAlternation: false });
            continue;
        }

        if (ch === ')') {
            if (frames.length <= 1) {
                return { ok: false, error: 'Unbalanced closing parenthesis in pattern.' };
            }
            const closed = frames.pop()!;
            const q = readQuantifier(pattern, i + 1);
            if (q) {
                if (q.exceedsBound) return { ok: false, error: 'Repetition count is too large.' };
                if (q.multiplying && (closed.hasInnerQuantifier || closed.hasAlternation)) {
                    return { ok: false, error: 'Nested quantifiers or quantified alternations are not allowed (ReDoS risk).' };
                }
                frames[frames.length - 1].hasInnerQuantifier = true;
                i = q.end - 1;
            } else {
                if (closed.hasInnerQuantifier) {
                    frames[frames.length - 1].hasInnerQuantifier = true;
                }
                if (closed.hasAlternation) {
                    frames[frames.length - 1].hasAlternation = true;
                }
            }
            continue;
        }

        if (ch === '|') {
            frames[frames.length - 1].hasAlternation = true;
            continue;
        }

        if (ch === '.' || ch === '^' || ch === '$') {
            const q = readQuantifier(pattern, i + 1);
            if (q) {
                if (ch === '^' || ch === '$') {
                    return { ok: false, error: 'Quantifiers cannot follow anchors.' };
                }
                if (q.exceedsBound) return { ok: false, error: 'Repetition count is too large.' };
                if (q.multiplying) {
                    wildcardQuantifiers += 1;
                    if (wildcardQuantifiers > MAX_WILDCARD_QUANTIFIERS) {
                        return { ok: false, error: 'Too many unbounded wildcards in pattern.' };
                    }
                }
                frames[frames.length - 1].hasInnerQuantifier = true;
                i = q.end - 1;
            }
            continue;
        }

        if (ch === '+' || ch === '*' || ch === '?' || ch === '{') {
            const q = readQuantifier(pattern, i);
            if (q) {
                return { ok: false, error: 'Unexpected or stacked quantifier in pattern.' };
            }
        }

        const q = readQuantifier(pattern, i + 1);
        if (q) {
            if (q.exceedsBound) return { ok: false, error: 'Repetition count is too large.' };
            frames[frames.length - 1].hasInnerQuantifier = true;
            i = q.end - 1;
        }
    }

    if (inCharClass || frames.length !== 1) {
        return { ok: false, error: 'Unbalanced brackets or parentheses in pattern.' };
    }

    try {
        return { ok: true, regex: new RegExp(pattern, 'i') };
    } catch {
        return { ok: false, error: 'That regular expression is not valid.' };
    }
}

export function testSafeRegex(pattern: string, input: string): boolean {
    const compiled = compileSafeRegex(pattern);
    if (!compiled.ok) return false;
    return compiled.regex.test(String(input ?? '').slice(0, MAX_RULE_INPUT_LENGTH));
}
