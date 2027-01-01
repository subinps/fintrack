import path from 'node:path';
import { Worker } from 'node:worker_threads';

/**
 * finScript - the fynd.money automation language.
 *
 * One statement per line, English keywords, no JavaScript. The parser builds a
 * small tree and the interpreter walks it; there is no eval surface, no
 * host object and no network. Everything the script can read arrives through
 * `FinScriptEnv`, and everything it can change leaves as a post or a
 * notification for the caller to apply inside a transaction.
 */

export interface FinScriptLine {
    account: string;
    amountPaise: bigint;
}

export interface FinScriptPost {
    description: string;
    date?: string;
    status?: string;
    lines: FinScriptLine[];
}

export interface FinScriptNotification {
    title: string;
    message: string;
}

export interface FinScriptAccount {
    name: string;
    type: string;
    subType: string;
    balancePaise: number;
}

export interface FinScriptBudget {
    name: string;
    period?: string;
    percentUsed: number;
    pace?: string;
    spentPaise?: number;
    limitPaise?: number;
    remainingPaise?: number;
    daysLeft?: number;
}

export interface FinScriptTransaction {
    id: number;
    date: string;
    description: string;
    lines: { account: string; amountPaise: number }[];
}

export interface FinScriptGoal {
    name: string;
    targetPaise: number;
    savedPaise: number;
    remainingPaise: number;
    percentComplete: number;
    status: string;
    targetDate: string | null;
    monthsLeft: number | null;
    requiredMonthlyPaise: number | null;
    account: string | null;
}

export interface FinScriptLoan {
    name: string;
    principalPaise: number;
    outstandingPaise: number;
    interestRate: number;
    emiPaise: number;
    monthsRemaining: number;
    nextDue: string | null;
    daysToDue: number | null;
    progressPercent: number;
}

export interface FinScriptCard {
    name: string;
    outstandingPaise: number;
    creditLimitPaise: number;
    availablePaise: number;
    utilisationPercent: number;
    minimumDuePaise: number;
    statementDate?: string | null;
    statementBalancePaise?: number | null;
    statementDuePaise?: number;
    unbilledPaise?: number;
    nextDue: string | null;
    daysToDue: number | null;
}

export interface FinScriptHolding {
    name: string;
    symbol: string;
    units: number;
    investedPaise: number;
    valuePaise: number;
    gainPaise: number;
    gainPercent: number;
    weightPercent: number;
}

export interface FinScriptRecurring {
    name: string;
    amountPaise: number;
    frequency: string;
    nextDate: string;
    account: string | null;
    active: boolean;
}

export interface FinScriptNetWorth {
    assetsPaise: number;
    liabilitiesPaise: number;
    netWorthPaise: number;
}

export interface FinScriptEnv {
    vars: Record<string, string | number>;
    secrets: Record<string, string>;
    accounts: FinScriptAccount[];
    budgets: FinScriptBudget[];
    transactions: FinScriptTransaction[];
    event: { type: string; transactionId?: number; transaction?: FinScriptTransaction | null };
    today: string;
    goals?: FinScriptGoal[];
    loans?: FinScriptLoan[];
    cards?: FinScriptCard[];
    investments?: FinScriptHolding[];
    recurring?: FinScriptRecurring[];
    netWorth?: FinScriptNetWorth;
    log: (message: string) => void;
    post: (entry: FinScriptPost) => void;
    notify?: (entry: FinScriptNotification) => void;
}

export interface FinScriptResult {
    logs: string[];
    posts: FinScriptPost[];
    notifications: FinScriptNotification[];
    error: string | null;
}

export const FINSCRIPT_DIRECTIVE = '#finScript';

/** True when the script declares itself finScript on its first line. */
export function isFinScript(source: string): boolean {
    return source.trimStart().toLowerCase().startsWith(FINSCRIPT_DIRECTIVE.toLowerCase());
}

const STEP_BUDGET = 100_000;
const MAX_DEPTH = 64;
const MAX_EXPR_DEPTH = 64;
const MAX_CALL_DEPTH = 32;
const MAX_SOURCE_BYTES = 100_000;
const MAX_STRING_LENGTH = 262_144;
const MAX_ARRAY_LENGTH = 10_000;
const MAX_WALL_MS = 2_000;
const MIN_WALL_MS = 50;
const MAX_CONFIGURABLE_WALL_MS = 30_000;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export const FINSCRIPT_STEP_BUDGET = STEP_BUDGET;

export interface FinScriptRunOptions {
    maxSteps?: number;
    maxWallMs?: number;
}

export interface FinScriptWorkerOptions extends FinScriptRunOptions {
    timeoutMs?: number;
}

export function getFinScriptTimeoutMs(): number {
    const parsed = Number.parseInt(process.env.FINSCRIPT_TIMEOUT_MS ?? '', 10);
    if (!Number.isFinite(parsed)) return MAX_WALL_MS;
    return Math.min(Math.max(parsed, MIN_WALL_MS), MAX_CONFIGURABLE_WALL_MS);
}

class FinError extends Error {
    readonly line: number;
    constructor(message: string, line: number) {
        super(message);
        this.line = line;
    }
}

/** Thrown by `break` - caught by the enclosing loop, an error at the root. */
class BreakSignal {}
/** Thrown by `continue` - caught by the enclosing loop. */
class ContinueSignal {}
/** Thrown by `return` - caught by the call that entered the function. */
class ReturnSignal {
    constructor(readonly value: Value) {}
}

// ---------------------------------------------------------------------------
// Tokeniser
// ---------------------------------------------------------------------------

type TokenKind = 'num' | 'str' | 'ident' | 'op' | 'keyword' | 'nl' | 'eof';

interface Token {
    kind: TokenKind;
    value: string;
    line: number;
}

const KEYWORDS = new Set([
    'let', 'const', 'if', 'else', 'end', 'for', 'in', 'while', 'fn', 'function',
    'return', 'break', 'continue', 'throw', 'true', 'false', 'null', 'and', 'or', 'not',
]);
const OPERATORS = ['==', '!=', '>=', '<=', '+', '-', '*', '/', '%', '>', '<', '=', '(', ')', '[', ']', '{', '}', ',', '.', ':'];

function isIdentStart(char: string): boolean {
    return /[A-Za-z_]/.test(char);
}

function isIdentChar(char: string): boolean {
    return /[A-Za-z0-9_]/.test(char);
}

function tokenise(source: string): Token[] {
    if (Buffer.byteLength(source, 'utf8') > MAX_SOURCE_BYTES) {
        throw new FinError(`Script exceeds maximum size limit of ${MAX_SOURCE_BYTES} bytes`, 1);
    }
    const tokens: Token[] = [];
    const lines = source.split(/\r?\n/);
    let depth = 0; // inside brackets a newline is just whitespace, so calls can span lines
    for (const [index, rawLine] of lines.entries()) {
        const line = index + 1;
        let rest = rawLine;
        if (depth <= 0) {
            const comment = rest.indexOf('//');
            if (comment >= 0) rest = rest.slice(0, comment);
            rest = rest.trim();
            if (!rest) {
                tokens.push({ kind: 'nl', value: '\n', line });
                continue;
            }
        }
        let pos = 0;
        while (pos < rest.length) {
            const char = rest[pos];
            if (char === ' ' || char === '\t') {
                pos += 1;
                continue;
            }
            if (char === '/' && rest[pos + 1] === '/') break; // comment to end of line
            if (char === '#' && depth <= 0) break; // a stray directive or hash comment
            if (char === '"' || char === "'") {
                const quote = char;
                let body = '';
                let cursor = pos + 1;
                while (cursor < rest.length && rest[cursor] !== quote) {
                    if (rest[cursor] === '\\' && (rest[cursor + 1] === quote || rest[cursor + 1] === '\\')) {
                        body += rest[cursor + 1];
                        cursor += 2;
                    } else {
                        body += rest[cursor];
                        cursor += 1;
                    }
                }
                if (cursor >= rest.length) throw new FinError('Unterminated string - close the quote', line);
                tokens.push({ kind: 'str', value: body, line });
                pos = cursor + 1;
                continue;
            }
            if ((char >= '0' && char <= '9') || (char === '.' && rest[pos + 1] >= '0' && rest[pos + 1] <= '9')) {
                let cursor = pos;
                while (cursor < rest.length && rest[cursor] >= '0' && rest[cursor] <= '9') cursor += 1;
                if (rest[cursor] === '.') {
                    cursor += 1;
                    while (cursor < rest.length && rest[cursor] >= '0' && rest[cursor] <= '9') cursor += 1;
                }
                tokens.push({ kind: 'num', value: rest.slice(pos, cursor), line });
                pos = cursor;
                continue;
            }
            if (isIdentStart(char)) {
                let cursor = pos;
                while (cursor < rest.length && isIdentChar(rest[cursor])) cursor += 1;
                const word = rest.slice(pos, cursor);
                tokens.push({ kind: KEYWORDS.has(word) ? 'keyword' : 'ident', value: word, line });
                pos = cursor;
                continue;
            }
            const op = OPERATORS.find((candidate) => rest.startsWith(candidate, pos));
            if (!op) throw new FinError(`Unexpected "${char}"`, line);
            if (op === '(' || op === '[' || op === '{') depth += 1;
            if (op === ')' || op === ']' || op === '}') depth = Math.max(0, depth - 1);
            tokens.push({ kind: 'op', value: op, line });
            pos += op.length;
            continue;
        }
        if (depth <= 0) tokens.push({ kind: 'nl', value: '\n', line });
    }
    tokens.push({ kind: 'eof', value: '', line: lines.length });
    return tokens;
}

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

type Expr =
    | { t: 'num'; value: number }
    | { t: 'str'; value: string }
    | { t: 'interp'; parts: Expr[] }
    | { t: 'bool'; value: boolean }
    | { t: 'null' }
    | { t: 'name'; path: string[]; line: number }
    | { t: 'field'; target: Expr; name: string; line: number }
    | { t: 'index'; target: Expr; index: Expr; line: number }
    | { t: 'array'; items: Expr[] }
    | { t: 'object'; entries: { key: string; value: Expr }[] }
    | { t: 'call'; name: string; args: Expr[]; line: number }
    | { t: 'method'; target: Expr; name: string; args: Expr[]; line: number }
    | { t: 'unary'; op: string; operand: Expr; line: number }
    | { t: 'binary'; op: string; left: Expr; right: Expr; line: number };

function unwrapAssignTarget(expr: Expr): string[] | null {
    if (expr.t === 'name') return expr.path;
    if (expr.t === 'field') {
        const parent = unwrapAssignTarget(expr.target);
        return parent ? [...parent, expr.name] : null;
    }
    return null;
}

type Stmt =
    | { t: 'let'; name: string; value: Expr; line: number }
    | { t: 'assign'; path: string[]; value: Expr; line: number }
    | { t: 'if'; blocks: { condition: Expr | null; body: Stmt[] }[]; line: number }
    | { t: 'for'; name: string; list: Expr; body: Stmt[]; line: number }
    | { t: 'while'; condition: Expr; body: Stmt[]; line: number }
    | { t: 'fn'; name: string; params: string[]; body: Stmt[]; line: number }
    | { t: 'return'; value: Expr | null; line: number }
    | { t: 'break'; line: number }
    | { t: 'continue'; line: number }
    | { t: 'throw'; value: Expr; line: number }
    | { t: 'expr'; value: Expr };

class Parser {
    private tokens: Token[];
    private pos = 0;
    private blockDepth = 0;
    private exprDepth = 0;

    constructor(tokens: Token[], initialExprDepth = 0) {
        this.tokens = tokens;
        this.exprDepth = initialExprDepth;
    }

    private peek(offset = 0): Token {
        return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
    }

    private next(): Token {
        const token = this.tokens[this.pos];
        if (token.kind !== 'eof') this.pos += 1;
        return token;
    }

    private expect(kind: TokenKind, value?: string): Token {
        const token = this.peek();
        if (token.kind !== kind || (value !== undefined && token.value !== value)) {
            throw new FinError(`Expected ${value ?? kind}, got "${token.value || 'end of line'}"`, token.line);
        }
        return this.next();
    }

    private skipNewlines(): void {
        while (this.peek().kind === 'nl') this.next();
    }

    parseProgram(): Stmt[] {
        const statements: Stmt[] = [];
        this.skipNewlines();
        while (this.peek().kind !== 'eof') {
            statements.push(this.parseStatement());
            this.skipNewlines();
        }
        return statements;
    }

    /** Used for `{...}` inside a string and for check-run warnings. */
    parseSingleExpression(): Expr {
        return this.parseExpr();
    }

    private parseBlock(closers: string[]): Stmt[] {
        const body: Stmt[] = [];
        this.skipNewlines();
        this.blockDepth += 1;
        if (this.blockDepth > MAX_DEPTH) {
            throw new FinError('Script is nested too deeply', this.peek().line);
        }
        try {
            while (true) {
                const token = this.peek();
                if (token.kind === 'eof') {
                    throw new FinError(`Block needs a closing "${closers[closers.length - 1]}"`, token.line);
                }
                if (token.kind === 'keyword' && closers.includes(token.value)) break;
                body.push(this.parseStatement());
                this.skipNewlines();
            }
        } finally {
            this.blockDepth -= 1;
        }
        return body;
    }

    private parseStatement(): Stmt {
        const token = this.peek();
        if (token.kind === 'keyword') {
            if (token.value === 'let' || token.value === 'const') {
                this.next();
                const name = this.expect('ident').value;
                this.expect('op', '=');
                return { t: 'let', name, value: this.parseExpr(), line: token.line };
            }
            if (token.value === 'if') return this.parseIf();
            if (token.value === 'for') return this.parseFor();
            if (token.value === 'while') return this.parseWhile();
            if (token.value === 'fn' || token.value === 'function') return this.parseFn();
            if (token.value === 'return') {
                this.next();
                if (this.peek().kind === 'nl' || this.peek().kind === 'eof' ||
                    (this.peek().kind === 'keyword' && ['end', 'else'].includes(this.peek().value))) {
                    return { t: 'return', value: null, line: token.line };
                }
                return { t: 'return', value: this.parseExpr(), line: token.line };
            }
            if (token.value === 'break') {
                this.next();
                return { t: 'break', line: token.line };
            }
            if (token.value === 'continue') {
                this.next();
                return { t: 'continue', line: token.line };
            }
            if (token.value === 'throw') {
                this.next();
                return { t: 'throw', value: this.parseExpr(), line: token.line };
            }
        }
        // Assignment or bare expression: parse an expression, then check for `=`.
        const expr = this.parseExpr();
        const targetPath = unwrapAssignTarget(expr);
        if (targetPath && this.peek().kind === 'op' && this.peek().value === '=') {
            this.next();
            return { t: 'assign', path: targetPath, value: this.parseExpr(), line: token.line };
        }
        if (!targetPath && this.peek().kind === 'op' && this.peek().value === '=') {
            throw new FinError('Only variables and vars.<name> can be assigned', token.line);
        }
        return { t: 'expr', value: expr };
    }

    private parseIf(): Stmt {
        const line = this.expect('keyword', 'if').line;
        const blocks: { condition: Expr | null; body: Stmt[] }[] = [];
        let condition = this.parseExpr();
        while (true) {
            const body = this.parseBlock(['else', 'end']);
            blocks.push({ condition, body });
            if (this.peek().value === 'end' && this.peek().kind === 'keyword') {
                this.next();
                break;
            }
            this.expect('keyword', 'else');
            if (this.peek().kind === 'keyword' && this.peek().value === 'if') {
                this.next();
                condition = this.parseExpr();
                continue;
            }
            blocks.push({ condition: null, body: this.parseBlock(['end']) });
            this.expect('keyword', 'end');
            break;
        }
        return { t: 'if', blocks, line };
    }

    private parseFor(): Stmt {
        const line = this.expect('keyword', 'for').line;
        const name = this.expect('ident').value;
        this.expect('keyword', 'in');
        const list = this.parseExpr();
        const body = this.parseBlock(['end']);
        this.expect('keyword', 'end');
        return { t: 'for', name, list, body, line };
    }

    private parseWhile(): Stmt {
        const line = this.expect('keyword', 'while').line;
        const condition = this.parseExpr();
        const body = this.parseBlock(['end']);
        this.expect('keyword', 'end');
        return { t: 'while', condition, body, line };
    }

    private parseFn(): Stmt {
        const token = this.next();
        const name = this.expect('ident').value;
        this.expect('op', '(');
        const params: string[] = [];
        this.skipNewlines();
        while (!(this.peek().kind === 'op' && this.peek().value === ')')) {
            params.push(this.expect('ident').value);
            this.skipNewlines();
            if (this.peek().kind === 'op' && this.peek().value === ',') {
                this.next();
                this.skipNewlines();
            } else {
                break;
            }
        }
        this.expect('op', ')');
        const body = this.parseBlock(['end']);
        this.expect('keyword', 'end');
        return { t: 'fn', name, params, body, line: token.line };
    }

    // Expressions, lowest to highest precedence: or, and, comparison, additive, multiplicative, unary, primary.
    private enterExpr<T>(line: number, fn: () => T): T {
        this.exprDepth += 1;
        if (this.exprDepth > MAX_EXPR_DEPTH) {
            this.exprDepth -= 1;
            throw new FinError(`Expression is nested too deeply (limit ${MAX_EXPR_DEPTH})`, line);
        }
        try {
            return fn();
        } finally {
            this.exprDepth -= 1;
        }
    }

    private parseExpr(): Expr {
        return this.enterExpr(this.peek().line, () => this.parseOr());
    }

    private parseOr(): Expr {
        let left = this.parseAnd();
        while (this.peek().kind === 'keyword' && this.peek().value === 'or') {
            this.next();
            left = { t: 'binary', op: 'or', left, right: this.parseAnd(), line: this.peek().line };
        }
        return left;
    }

    private parseAnd(): Expr {
        let left = this.parseComparison();
        while (this.peek().kind === 'keyword' && this.peek().value === 'and') {
            this.next();
            left = { t: 'binary', op: 'and', left, right: this.parseComparison(), line: this.peek().line };
        }
        return left;
    }

    private parseComparison(): Expr {
        let left = this.parseAdditive();
        while (this.peek().kind === 'op' && ['==', '!=', '>=', '<=', '>', '<'].includes(this.peek().value)) {
            const op = this.next();
            left = { t: 'binary', op: op.value, left, right: this.parseAdditive(), line: op.line };
        }
        return left;
    }

    private parseAdditive(): Expr {
        let left = this.parseMultiplicative();
        while (this.peek().kind === 'op' && ['+', '-'].includes(this.peek().value)) {
            const op = this.next();
            left = { t: 'binary', op: op.value, left, right: this.parseMultiplicative(), line: op.line };
        }
        return left;
    }

    private parseMultiplicative(): Expr {
        let left = this.parseUnary();
        while (this.peek().kind === 'op' && ['*', '/', '%'].includes(this.peek().value)) {
            const op = this.next();
            left = { t: 'binary', op: op.value, left, right: this.parseUnary(), line: op.line };
        }
        return left;
    }

    private parseUnary(): Expr {
        if (this.peek().kind === 'keyword' && this.peek().value === 'not') {
            const token = this.next();
            return this.enterExpr(token.line, () => ({ t: 'unary', op: 'not', operand: this.parseUnary(), line: token.line }));
        }
        if (this.peek().kind === 'op' && ['-', '+'].includes(this.peek().value)) {
            const op = this.next();
            return this.enterExpr(op.line, () => ({ t: 'unary', op: op.value, operand: this.parseUnary(), line: op.line }));
        }
        return this.parsePostfix();
    }

    private parseArgs(): Expr[] {
        const args: Expr[] = [];
        this.skipNewlines();
        while (!(this.peek().kind === 'op' && this.peek().value === ')')) {
            args.push(this.parseExpr());
            this.skipNewlines();
            if (this.peek().kind === 'op' && this.peek().value === ',') {
                this.next();
                this.skipNewlines();
            } else {
                break;
            }
        }
        this.expect('op', ')');
        return args;
    }

    private parsePostfix(): Expr {
        let expr = this.parsePrimary();
        while (this.peek().kind === 'op' && (this.peek().value === '.' || this.peek().value === '[')) {
            if (this.peek().value === '[') {
                const bracket = this.next();
                this.skipNewlines();
                const index = this.parseExpr();
                this.skipNewlines();
                this.expect('op', ']');
                expr = { t: 'index', target: expr, index, line: bracket.line };
                continue;
            }
            const dot = this.next();
            const name = this.expect('ident').value;
            if (this.peek().kind === 'op' && this.peek().value === '(') {
                this.next();
                expr = { t: 'method', target: expr, name, args: this.parseArgs(), line: dot.line };
            } else {
                expr = { t: 'field', target: expr, name, line: dot.line };
            }
        }
        return expr;
    }

    private parsePrimary(): Expr {
        const token = this.peek();
        if (token.kind === 'num') {
            this.next();
            return { t: 'num', value: Number(token.value) };
        }
        if (token.kind === 'str') {
            this.next();
            return this.stringExpr(token.value, token.line);
        }
        if (token.kind === 'keyword') {
            if (token.value === 'true' || token.value === 'false') {
                this.next();
                return { t: 'bool', value: token.value === 'true' };
            }
            if (token.value === 'null') {
                this.next();
                return { t: 'null' };
            }
            if (token.value === 'not') {
                this.next();
                return { t: 'unary', op: 'not', operand: this.parseUnary(), line: token.line };
            }
        }
        if (token.kind === 'ident') {
            this.next();
            if (this.peek().kind === 'op' && this.peek().value === '(') {
                this.next();
                return { t: 'call', name: token.value, args: this.parseArgs(), line: token.line };
            }
            return { t: 'name', path: [token.value], line: token.line };
        }
        if (token.kind === 'op' && token.value === '(') {
            this.next();
            this.skipNewlines();
            const inner = this.parseExpr();
            this.skipNewlines();
            this.expect('op', ')');
            return inner;
        }
        if (token.kind === 'op' && token.value === '[') {
            this.next();
            const items: Expr[] = [];
            this.skipNewlines();
            while (!(this.peek().kind === 'op' && this.peek().value === ']')) {
                items.push(this.parseExpr());
                this.skipNewlines();
                if (this.peek().kind === 'op' && this.peek().value === ',') {
                    this.next();
                    this.skipNewlines();
                } else {
                    break;
                }
            }
            this.expect('op', ']');
            return { t: 'array', items };
        }
        if (token.kind === 'op' && token.value === '{') {
            this.next();
                const entries: { key: string; value: Expr }[] = [];
                this.skipNewlines();
                while (!(this.peek().kind === 'op' && this.peek().value === '}')) {
                    const key = this.expect('ident').value;
                    if (FORBIDDEN_KEYS.has(key)) {
                        throw new FinError(`Reserved property name "${key}" is not allowed`, this.peek().line);
                    }
                    this.expect('op', ':');
                entries.push({ key, value: this.parseExpr() });
                this.skipNewlines();
                if (this.peek().kind === 'op' && this.peek().value === ',') {
                    this.next();
                    this.skipNewlines();
                } else {
                    break;
                }
            }
            this.expect('op', '}');
            return { t: 'object', entries };
        }
        throw new FinError(`Unexpected "${token.value || 'end of line'}"`, token.line);
    }

    /**
     * "You spent {formatINR(spent)} on food" - the braces hold any expression.
     * A literal brace is written `\{`.
     */
    private stringExpr(raw: string, line: number): Expr {
        if (!raw.includes('{')) return { t: 'str', value: raw };
        const parts: Expr[] = [];
        let buffer = '';
        for (let index = 0; index < raw.length; index += 1) {
            const char = raw[index];
            if (char === '\\' && (raw[index + 1] === '{' || raw[index + 1] === '}')) {
                buffer += raw[index + 1];
                index += 1;
                continue;
            }
            if (char === '{') {
                const close = raw.indexOf('}', index + 1);
                if (close < 0) {
                    buffer += char;
                    continue;
                }
                const inner = raw.slice(index + 1, close).trim();
                if (buffer) {
                    parts.push({ t: 'str', value: buffer });
                    buffer = '';
                }
                if (inner) {
                    try {
                        parts.push(new Parser(tokenise(inner), this.exprDepth + 1).parseSingleExpression());
                    } catch (error) {
                        const message = error instanceof FinError ? error.message : String(error);
                        throw new FinError(`Inside {...} of a string: ${message}`, line);
                    }
                }
                index = close;
                continue;
            }
            buffer += char;
        }
        if (buffer) parts.push({ t: 'str', value: buffer });
        return { t: 'interp', parts };
    }
}

// ---------------------------------------------------------------------------
// Interpreter
// ---------------------------------------------------------------------------

type Value = number | string | boolean | null | Value[] | { [key: string]: Value };

interface Scope {
    values: Map<string, Value>;
    parent: Scope | null;
}

const NOT_BUILTIN = Symbol('not-builtin');

function lookup(scope: Scope, name: string): { ok: true; value: Value } | { ok: false } {
    let current: Scope | null = scope;
    while (current) {
        if (current.values.has(name)) return { ok: true, value: current.values.get(name)! };
        current = current.parent;
    }
    return { ok: false };
}

function isPlainObject(value: unknown): value is Record<string, Value> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const MAX_LOG_LENGTH = 500;
const DAY_MS = 86_400_000;

function roundTo(value: number, digits = 0): number {
    const factor = 10 ** digits;
    return Math.round(value * factor) / factor;
}

function formatPaiseAsINR(paise: number): string {
    const negative = paise < 0;
    const absolute = Math.abs(Math.round(paise));
    const rupees = Math.floor(absolute / 100);
    const rest = String(absolute % 100).padStart(2, '0');
    const digits = String(rupees);
    const last3 = digits.slice(-3);
    const head = digits.slice(0, -3);
    const grouped = head ? `${head.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
    return `${negative ? '-' : ''}₹${grouped}.${rest}`;
}

function parseIsoDate(text: string, line: number): Date {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text.trim());
    if (!match) throw new FinError(`"${text}" is not a date - write dates as "YYYY-MM-DD"`, line);
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    if (Number.isNaN(date.getTime())) throw new FinError(`"${text}" is not a date`, line);
    return date;
}

function isoDate(date: Date): string {
    return date.toISOString().slice(0, 10);
}

function addDaysIso(text: string, days: number, line: number): string {
    const date = parseIsoDate(text, line);
    return isoDate(new Date(date.getTime() + Math.round(days) * DAY_MS));
}

function addMonthsIso(text: string, months: number, line: number): string {
    const date = parseIsoDate(text, line);
    const day = date.getUTCDate();
    const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + Math.round(months), 1));
    const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
    target.setUTCDate(Math.min(day, lastDay));
    return isoDate(target);
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Normalises a recurring rule's RRULE into the four shapes the forecast understands. */
function frequencyOf(rrule: string): string {
    const upper = (rrule || '').toUpperCase();
    if (upper.includes('FREQ=DAILY')) return 'DAILY';
    if (upper.includes('FREQ=WEEKLY')) return 'WEEKLY';
    if (upper.includes('FREQ=YEARLY')) return 'YEARLY';
    return 'MONTHLY';
}

class Interpreter {
    private steps = 0;
    private depth = 0;
    private callDepth = 0;
    private evalDepth = 0;
    private readonly startedAt = Date.now();
    private readonly functions = new Map<string, { params: string[]; body: Stmt[]; line: number }>();
    readonly logs: string[] = [];
    readonly posts: FinScriptPost[] = [];
    readonly notifications: FinScriptNotification[] = [];

    private readonly maxSteps: number;
    private readonly maxWallMs: number;

    constructor(
        private readonly env: FinScriptEnv,
        private readonly globals: Scope,
        options?: FinScriptRunOptions
    ) {
        this.maxSteps = Math.max(1, Math.trunc(options?.maxSteps ?? STEP_BUDGET));
        this.maxWallMs = Math.max(10, Math.trunc(options?.maxWallMs ?? getFinScriptTimeoutMs()));
    }

    private tick(line: number, cost = 1): void {
        this.steps += Math.max(1, Math.trunc(cost));
        if (this.steps > this.maxSteps) {
            throw new FinError(`Script exceeded its step budget of ${this.maxSteps} steps - check for a loop that never ends`, line);
        }
        if (Date.now() - this.startedAt > this.maxWallMs) {
            throw new FinError(`Script exceeded wall-clock time limit of ${this.maxWallMs}ms`, line);
        }
    }

    private checkString(value: string, line: number): string {
        if (value.length > MAX_STRING_LENGTH) {
            throw new FinError(`Text exceeded maximum length limit of ${MAX_STRING_LENGTH} characters`, line);
        }
        return value;
    }

    private checkArray(value: Value[], line: number): Value[] {
        if (value.length > MAX_ARRAY_LENGTH) {
            throw new FinError(`List exceeded maximum length limit of ${MAX_ARRAY_LENGTH} items`, line);
        }
        return value;
    }

    run(statements: Stmt[]): void {
        // Functions may be used before the line that defines them.
        for (const statement of statements) {
            if (statement.t === 'fn') this.functions.set(statement.name, statement);
        }
        try {
            this.executeBlock(statements, this.globals);
        } catch (error) {
            if (error instanceof BreakSignal) throw new FinError('"break" only works inside a loop', 1);
            if (error instanceof ContinueSignal) throw new FinError('"continue" only works inside a loop', 1);
            if (error instanceof ReturnSignal) throw new FinError('"return" only works inside a function', 1);
            throw error;
        }
    }

    private executeBlock(statements: Stmt[], scope: Scope): void {
        this.depth += 1;
        if (this.depth > MAX_DEPTH) {
            this.depth -= 1;
            throw new FinError('Script is nested too deeply', 1);
        }
        try {
            for (const statement of statements) {
                this.execute(statement, scope);
            }
        } finally {
            this.depth -= 1;
        }
    }

    private execute(statement: Stmt, scope: Scope): void {
        this.tick('line' in statement ? statement.line : 1);
        switch (statement.t) {
            case 'let': {
                if (scope.values.has(statement.name)) {
                    throw new FinError(`"${statement.name}" is already defined here - use a different name or assign it`, statement.line);
                }
                const value = this.evaluate(statement.value, scope);
                // A name declared in an enclosing block keeps its home there:
                // `let total = total + n` inside a loop accumulates instead of shadowing.
                let outer: Scope | null = scope.parent;
                while (outer && !outer.values.has(statement.name)) outer = outer.parent;
                (outer ?? scope).values.set(statement.name, value);
                return;
            }
            case 'assign': {
                const [root, ...rest] = statement.path;
                const found = lookup(scope, root);
                if (!found.ok) throw new FinError(`Unknown name "${root}" - define it with let first`, statement.line);
                if (rest.length === 0) {
                    let target: Scope | null = scope;
                    while (target && !target.values.has(root)) target = target.parent;
                    target?.values.set(root, this.evaluate(statement.value, scope));
                    return;
                }
                // Dotted write: only vars.<name> is writable.
                if (root !== 'vars') {
                    throw new FinError(`Only vars.<name> can be written, not ${root}.${rest.join('.')}`, statement.line);
                }
                if (FORBIDDEN_KEYS.has(rest[0])) {
                    throw new FinError(`Reserved property name "${rest[0]}" cannot be modified`, statement.line);
                }
                const current = this.evaluate({ t: 'name', path: [root], line: statement.line }, scope);
                if (!isPlainObject(current)) throw new FinError('vars is not a record', statement.line);
                const assignedValue = this.evaluate(statement.value, scope);
                Object.defineProperty(current, rest[0], {
                    value: assignedValue,
                    writable: true,
                    enumerable: true,
                    configurable: true,
                });
                return;
            }
            case 'if': {
                for (const branch of statement.blocks) {
                    if (branch.condition === null || this.truthy(this.evaluate(branch.condition, scope))) {
                        this.executeBlock(branch.body, { values: new Map(), parent: scope });
                        return;
                    }
                }
                return;
            }
            case 'for': {
                const list = this.evaluate(statement.list, scope);
                if (!Array.isArray(list)) {
                    throw new FinError('for needs a list to loop over, for example for a in accounts', statement.line);
                }
                for (const item of list) {
                    this.tick(statement.line);
                    try {
                        this.executeBlock(statement.body, { values: new Map([[statement.name, item]]), parent: scope });
                    } catch (error) {
                        if (error instanceof BreakSignal) return;
                        if (error instanceof ContinueSignal) continue;
                        throw error;
                    }
                }
                return;
            }
            case 'while': {
                while (this.truthy(this.evaluate(statement.condition, scope))) {
                    this.tick(statement.line);
                    try {
                        this.executeBlock(statement.body, { values: new Map(), parent: scope });
                    } catch (error) {
                        if (error instanceof BreakSignal) return;
                        if (error instanceof ContinueSignal) continue;
                        throw error;
                    }
                }
                return;
            }
            case 'fn': {
                this.functions.set(statement.name, statement);
                return;
            }
            case 'return': {
                throw new ReturnSignal(statement.value ? this.evaluate(statement.value, scope) : null);
            }
            case 'break':
                throw new BreakSignal();
            case 'continue':
                throw new ContinueSignal();
            case 'throw': {
                const value = this.evaluate(statement.value, scope);
                throw new FinError(typeof value === 'string' ? value : this.stringify(value), statement.line);
            }
            case 'expr':
                this.evaluate(statement.value, scope);
                return;
        }
    }

    private callUserFunction(name: string, args: Value[], line: number): Value {
        const fn = this.functions.get(name);
        if (!fn) throw new FinError(`Unknown function "${name}" - check the manual for the list of functions`, line);
        if (args.length !== fn.params.length) {
            throw new FinError(`${name}() takes ${fn.params.length} value${fn.params.length === 1 ? '' : 's'}, you passed ${args.length}`, line);
        }
        if (this.callDepth >= MAX_CALL_DEPTH) {
            throw new FinError(`Too many nested calls while running ${name}() - is it calling itself forever?`, line);
        }
        const local: Scope = { values: new Map(), parent: this.globals };
        fn.params.forEach((param, index) => local.values.set(param, args[index]));
        this.callDepth += 1;
        try {
            this.executeBlock(fn.body, local);
            return null;
        } catch (error) {
            if (error instanceof ReturnSignal) return error.value;
            if (error instanceof BreakSignal || error instanceof ContinueSignal) {
                throw new FinError('"break" and "continue" only work inside a loop', line);
            }
            throw error;
        } finally {
            this.callDepth -= 1;
        }
    }

    private typeName(value: Value): string {
        if (value === null) return 'nothing';
        if (Array.isArray(value)) return 'a list';
        return typeof value;
    }

    private readField(target: Value, field: string, line: number, label: string): Value {
        if (FORBIDDEN_KEYS.has(field)) return null;
        if (Array.isArray(target) && field === 'length') return target.length;
        if (isPlainObject(target)) {
            if (Object.prototype.hasOwnProperty.call(target, field)) return target[field];
            // A missing field reads as nothing, so `if a.targetDate` stays honest.
            return null;
        }
        throw new FinError(`"${label}" has no field "${field}"`, line);
    }

    private truthy(value: Value): boolean {
        if (value === null || value === false) return false;
        if (value === 0 || value === '') return false;
        if (Array.isArray(value)) return value.length > 0;
        return true;
    }

    private safeSerialize(value: Value, line = 0): string {
        const MAX_NODES = 10_000;
        const MAX_CHARS = MAX_STRING_LENGTH;
        let nodes = 0;
        let chars = 0;
        const addChars = (count: number) => {
            chars += count;
            if (chars > MAX_CHARS) throw new FinError('Serialized value exceeds size limit', line);
        };
        const visit = (item: unknown, depth: number): string => {
            nodes += 1;
            if (nodes > MAX_NODES) throw new FinError('Value is too large to serialize', line);
            if (depth > 32) throw new FinError('Value is nested too deeply to serialize', line);
            if (item === null || typeof item === 'number' || typeof item === 'boolean' || typeof item === 'string') {
                const out = JSON.stringify(item);
                addChars(out.length);
                return out;
            }
            if (Array.isArray(item)) {
                addChars(2 + Math.max(0, item.length - 1));
                return `[${item.map((el) => visit(el, depth + 1)).join(',')}]`;
            }
            if (isPlainObject(item)) {
                const keys = Object.keys(item);
                addChars(2 + Math.max(0, keys.length - 1));
                const entries = keys.map((k) => {
                    const serializedKey = JSON.stringify(k);
                    addChars(serializedKey.length + 1);
                    return `${serializedKey}:${visit(item[k], depth + 1)}`;
                });
                return `{${entries.join(',')}}`;
            }
            addChars(4);
            return 'null';
        };
        return visit(value, 0);
    }

    private stringify(value: Value, line = 0): string {
        if (value === null) return 'nothing';
        if (typeof value === 'string') return value;
        if (typeof value === 'boolean') return value ? 'true' : 'false';
        if (typeof value === 'number') {
            if (Number.isInteger(value)) return String(value);
            return String(roundTo(value, 6));
        }
        return this.safeSerialize(value, line);
    }

    private same(left: Value, right: Value): boolean {
        if (Array.isArray(left) || Array.isArray(right) || isPlainObject(left) || isPlainObject(right)) {
            return this.safeSerialize(left) === this.safeSerialize(right);
        }
        return left === right;
    }

    private accountByName(query: string, line: number) {
        const account = this.env.accounts.find((row) => row.name.toLowerCase() === query.toLowerCase());
        if (!account) {
            const known = this.env.accounts.slice(0, 8).map((row) => `"${row.name}"`).join(', ');
            throw new FinError(`No account named "${query}"${known ? ` - you have ${known}` : ''}`, line);
        }
        return account;
    }

    private requireNumber(value: Value, line: number, what: string): number {
        const numeric = typeof value === 'number' ? value : Number(value);
        if (!Number.isFinite(numeric)) throw new FinError(`${what} must be a number, not ${this.typeName(value)}`, line);
        return numeric;
    }

    private asList(value: Value, line: number, what: string): Value[] {
        if (!Array.isArray(value)) throw new FinError(`${what} needs a list, not ${this.typeName(value)}`, line);
        return value;
    }

    /** Queues one balanced transaction; the host applies it inside the run's database transaction. */
    private recordPost(entry: FinScriptPost, line: number): void {
        if (this.posts.length >= 100) throw new FinError('A run may post at most 100 transactions', line);
        this.posts.push(entry);
        this.env.post(entry);
    }

    private buildPost(description: string, lines: FinScriptLine[], line: number, options: Record<string, Value> = {}): FinScriptPost {
        if (!description.trim()) throw new FinError('Every transaction needs a description', line);
        if (lines.length < 2) throw new FinError('A transaction needs at least two lines (one debit, one credit)', line);
        const total = lines.reduce((sum, entry) => sum + entry.amountPaise, 0n);
        if (total !== 0n) {
            throw new FinError(
                `The transaction lines must sum to zero (debits positive, credits negative). Right now they add up to ${total} paise`,
                line
            );
        }
        const entry: FinScriptPost = { description: description.slice(0, 200), lines };
        if (typeof options.date === 'string' && options.date) {
            entry.date = isoDate(parseIsoDate(options.date, line));
        }
        if (typeof options.status === 'string' && options.status) entry.status = options.status;
        this.recordPost(entry, line);
        return entry;
    }

    private cashTotal(): number {
        return this.env.accounts.filter((account) => account.type === 'ASSET').reduce((sum, account) => sum + account.balancePaise, 0);
    }

    private spendingList(days: number, category: string [], line: number): Value[] {
        const windowDays = Number.isFinite(days) && days > 0 ? Math.min(days, 400) : 30;
        const since = addDaysIso(this.env.today, -windowDays, line);
        const wanted = category.map((name) => name.toLowerCase());
        const expenseAccounts = new Set(
            this.env.accounts.filter((account) => account.type === 'EXPENSE').map((account) => account.name.toLowerCase())
        );
        const totals = new Map<string, { name: string; amountPaise: number }>();
        for (const transaction of this.env.transactions) {
            if (transaction.date < since) continue;
            for (const entry of transaction.lines) {
                const key = entry.account.toLowerCase();
                if (!expenseAccounts.has(key)) continue;
                if (wanted.length && !wanted.some((name) => key.includes(name))) continue;
                const current = totals.get(key) ?? { name: entry.account, amountPaise: 0 };
                current.amountPaise += entry.amountPaise;
                totals.set(key, current);
            }
        }
        const rows = [...totals.values()].filter((row) => row.amountPaise > 0).sort((a, b) => b.amountPaise - a.amountPaise);
        const total = rows.reduce((sum, row) => sum + row.amountPaise, 0);
        return rows.map((row) => ({
            name: row.name,
            amountPaise: row.amountPaise,
            share: total > 0 ? roundTo((row.amountPaise / total) * 100, 1) : 0,
        }));
    }

    private forecastList(days: number, line: number): Value[] {
        const horizon = Number.isFinite(days) && days > 0 ? Math.min(days, 400) : 30;
        const end = addDaysIso(this.env.today, horizon, line);
        const events: { date: string; inflowPaise: number; outflowPaise: number }[] = [];
        for (const rule of this.env.recurring ?? []) {
            if (!rule.active) continue;
            let cursor = rule.nextDate;
            let guard = 0;
            while (cursor <= end && guard < 200) {
                if (cursor >= this.env.today) {
                    events.push({
                        date: cursor,
                        inflowPaise: rule.amountPaise > 0 ? rule.amountPaise : 0,
                        outflowPaise: rule.amountPaise < 0 ? -rule.amountPaise : 0,
                    });
                }
                cursor = rule.frequency === 'DAILY'
                    ? addDaysIso(cursor, 1, line)
                    : rule.frequency === 'WEEKLY'
                        ? addDaysIso(cursor, 7, line)
                        : rule.frequency === 'YEARLY'
                            ? addMonthsIso(cursor, 12, line)
                            : addMonthsIso(cursor, 1, line);
                guard += 1;
            }
        }
        events.sort((a, b) => a.date.localeCompare(b.date));
        const grouped = new Map<string, { inflowPaise: number; outflowPaise: number }>();
        for (const event of events) {
            const current = grouped.get(event.date) ?? { inflowPaise: 0, outflowPaise: 0 };
            current.inflowPaise += event.inflowPaise;
            current.outflowPaise += event.outflowPaise;
            grouped.set(event.date, current);
        }
        let running = this.cashTotal();
        return [...grouped.entries()].map(([date, row]) => {
            running += row.inflowPaise - row.outflowPaise;
            return { date, inflowPaise: row.inflowPaise, outflowPaise: row.outflowPaise, balancePaise: running };
        });
    }

    private netWorthRecord(): Value {
        if (this.env.netWorth) {
            return {
                assetsPaise: this.env.netWorth.assetsPaise,
                liabilitiesPaise: this.env.netWorth.liabilitiesPaise,
                netWorthPaise: this.env.netWorth.netWorthPaise,
            };
        }
        const assets = this.env.accounts.filter((a) => a.type === 'ASSET').reduce((sum, a) => sum + a.balancePaise, 0);
        const liabilities = this.env.accounts.filter((a) => a.type === 'LIABILITY').reduce((sum, a) => sum + Math.abs(a.balancePaise), 0);
        return { assetsPaise: assets, liabilitiesPaise: liabilities, netWorthPaise: assets - liabilities };
    }

    private findRecord<T extends { name: string }>(rows: T[] | undefined, query: string): T | null {
        return (rows ?? []).find((row) => row.name.toLowerCase() === query.toLowerCase()) ?? null;
    }

    private pure(name: string, args: Value[], line: number): Value | typeof NOT_BUILTIN {
        const first = args[0] ?? null;
        switch (name) {
            // --- money -----------------------------------------------------
            case 'paise':
                return Math.round(this.requireNumber(first, line, 'paise()') * 100);
            case 'rupees':
                return roundTo(this.requireNumber(first, line, 'rupees()') / 100, 2);
            case 'formatINR':
                return formatPaiseAsINR(this.requireNumber(first, line, 'formatINR()'));
            case 'percent': {
                const part = this.requireNumber(first, line, 'percent()');
                const whole = this.requireNumber(args[1] ?? 0, line, 'percent()');
                if (whole === 0) return 0;
                return roundTo((part / whole) * 100, 1);
            }
            // --- numbers ---------------------------------------------------
            case 'abs':
                return Math.abs(this.requireNumber(first, line, 'abs()'));
            case 'floor':
                return Math.floor(this.requireNumber(first, line, 'floor()'));
            case 'ceil':
                return Math.ceil(this.requireNumber(first, line, 'ceil()'));
            case 'round': {
                const digits = args.length > 1 ? this.requireNumber(args[1], line, 'round()') : 0;
                return roundTo(this.requireNumber(first, line, 'round()'), digits);
            }
            case 'clamp': {
                const value = this.requireNumber(first, line, 'clamp()');
                const low = this.requireNumber(args[1] ?? 0, line, 'clamp()');
                const high = this.requireNumber(args[2] ?? 0, line, 'clamp()');
                return Math.min(Math.max(value, low), high);
            }
            case 'number': {
                const numeric = Number(first);
                return Number.isFinite(numeric) ? numeric : 0;
            }
            case 'min':
            case 'max': {
                const values = args.length === 1 && Array.isArray(first) ? first : args;
                if (!values.length) return 0;
                const numbers = values.map((value) => this.requireNumber(value, line, `${name}()`));
                return name === 'min' ? Math.min(...numbers) : Math.max(...numbers);
            }
            // --- text ------------------------------------------------------
            case 'text':
                return this.stringify(first);
            case 'upper':
                return this.stringify(first).toUpperCase();
            case 'lower':
                return this.stringify(first).toLowerCase();
            case 'trim':
                return this.stringify(first).trim();
            case 'split': {
                const text = this.stringify(first);
                this.tick(line, 1 + Math.ceil(text.length / 20));
                return this.checkArray(text.split(this.stringify(args[1] ?? ' ')) as Value[], line);
            }
            case 'join': {
                const list = this.asList(first, line, 'join()');
                this.tick(line, 1 + Math.ceil(list.length / 5));
                const sep = this.stringify(args[1] ?? ', ');
                let out = '';
                for (let i = 0; i < list.length; i += 1) {
                    if (i > 0) out = this.checkString(out + sep, line);
                    out = this.checkString(out + this.stringify(list[i]), line);
                }
                return out;
            }
            case 'replace': {
                const src = this.stringify(first, line);
                const find = this.stringify(args[1] ?? '', line);
                const repl = this.stringify(args[2] ?? '', line);
                this.tick(line, 1 + Math.ceil(src.length / 20));
                if (find.length === 0) {
                    const estLen = src.length + Math.max(0, src.length - 1) * repl.length;
                    if (estLen > 64_000) throw new FinError('replace() output exceeds text size limit', line);
                    return this.checkString(src.split('').join(repl), line);
                }
                let result = '';
                let cursor = 0;
                while (cursor <= src.length) {
                    const hit = src.indexOf(find, cursor);
                    if (hit === -1) {
                        result = this.checkString(result + src.slice(cursor), line);
                        break;
                    }
                    result = this.checkString(result + src.slice(cursor, hit) + repl, line);
                    cursor = hit + find.length;
                    this.tick(line, 1);
                }
                return result;
            }
            case 'startsWith':
                return this.stringify(first).toLowerCase().startsWith(this.stringify(args[1] ?? '').toLowerCase());
            case 'endsWith':
                return this.stringify(first).toLowerCase().endsWith(this.stringify(args[1] ?? '').toLowerCase());
            case 'slice': {
                const value = first;
                const start = this.requireNumber(args[1] ?? 0, line, 'slice()');
                const end = args.length > 2 ? this.requireNumber(args[2], line, 'slice()') : undefined;
                if (typeof value === 'string') return value.slice(start, end);
                if (Array.isArray(value)) return value.slice(start, end);
                throw new FinError('slice() needs text or a list', line);
            }
            // --- lists -----------------------------------------------------
            case 'len':
            case 'count': {
                if (typeof first === 'string' || Array.isArray(first)) return first.length;
                if (isPlainObject(first)) return Object.keys(first).length;
                throw new FinError(`${name}() needs text, a list or a record`, line);
            }
            case 'sum': {
                const list = this.asList(first, line, 'sum()');
                this.tick(line, 1 + Math.ceil(list.length / 5));
                return list.reduce<number>(
                    (total, value) => total + this.requireNumber(value, line, 'sum()'),
                    0
                );
            }
            case 'avg': {
                const list = this.asList(first, line, 'avg()');
                this.tick(line, 1 + Math.ceil(list.length / 5));
                if (!list.length) return 0;
                return roundTo(
                    list.reduce<number>((total, value) => total + this.requireNumber(value, line, 'avg()'), 0) / list.length,
                    2
                );
            }
            case 'sumBy':
            case 'avgBy': {
                const list = this.asList(first, line, `${name}()`);
                this.tick(line, 1 + Math.ceil(list.length / 5));
                const field = this.stringify(args[1] ?? '');
                if (!list.length) return 0;
                const total = list.reduce<number>(
                    (accumulator, item) =>
                        accumulator + this.requireNumber(this.readField(item, field, line, 'item'), line, `${name}()`),
                    0
                );
                return name === 'sumBy' ? total : roundTo(total / list.length, 2);
            }
            case 'map': {
                const list = this.asList(first, line, 'map()');
                this.tick(line, 1 + Math.ceil(list.length / 5));
                const field = this.stringify(args[1] ?? '');
                return list.map((item) => this.readField(item, field, line, 'item'));
            }
            case 'where': {
                const list = this.asList(first, line, 'where()');
                this.tick(line, 1 + Math.ceil(list.length / 5));
                const field = this.stringify(args[1] ?? '');
                const wanted = args[2] ?? null;
                return list.filter((item) => this.same(this.readField(item, field, line, 'item'), wanted));
            }
            case 'first': {
                const list = this.asList(first, line, 'first()');
                if (!list.length) throw new FinError('first() was given an empty list', line);
                return list[0];
            }
            case 'last': {
                const list = this.asList(first, line, 'last()');
                if (!list.length) throw new FinError('last() was given an empty list', line);
                return list[list.length - 1];
            }
            case 'sort':
            case 'reverse':
            case 'unique': {
                const list = [...this.asList(first, line, `${name}()`)];
                const factor = name === 'reverse' ? Math.ceil(list.length / 5) : Math.ceil((list.length * Math.log2(list.length + 1)) / 4);
                this.tick(line, 1 + factor);
                if (name === 'sort') list.sort((a, b) => this.compareValues(a, b));
                if (name === 'reverse') list.reverse();
                if (name === 'unique') {
                    const seen = new Set<string>();
                    return list.filter((item) => {
                        const key = this.safeSerialize(item, line);
                        if (seen.has(key)) return false;
                        seen.add(key);
                        return true;
                    });
                }
                return list;
            }
            case 'sortBy': {
                const list = [...this.asList(first, line, 'sortBy()')];
                this.tick(line, 1 + Math.ceil((list.length * Math.log2(list.length + 1)) / 4));
                const field = this.stringify(args[1] ?? '');
                list.sort((a, b) => this.compareValues(this.readField(a, field, line, 'item'), this.readField(b, field, line, 'item')));
                return list;
            }
            case 'contains': {
                if (typeof first === 'string') return first.toLowerCase().includes(this.stringify(args[1] ?? '').toLowerCase());
                const list = this.asList(first, line, 'contains()');
                return list.some((item) => this.same(item, args[1] ?? null));
            }
            case 'indexOf': {
                if (typeof first === 'string') return first.indexOf(this.stringify(args[1] ?? ''));
                const list = this.asList(first, line, 'indexOf()');
                return list.findIndex((item) => this.same(item, args[1] ?? null));
            }
            case 'range': {
                const from = Math.round(this.requireNumber(first, line, 'range()'));
                const to = Math.round(this.requireNumber(args[1] ?? 0, line, 'range()'));
                const step = args.length > 2 ? Math.round(this.requireNumber(args[2], line, 'range()')) : 1;
                if (step === 0) throw new FinError('range() needs a step other than 0', line);
                const expectedCount =
                    step > 0 ? Math.max(0, Math.ceil((to - from) / step)) : Math.max(0, Math.ceil((from - to) / -step));
                if (expectedCount > 10_000) throw new FinError('range() produced more than 10,000 values', line);
                if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || !Number.isSafeInteger(step)) {
                    throw new FinError('range() arguments must be safe integers', line);
                }
                const out: Value[] = [];
                if (step > 0) {
                    for (let value = from; value < to; value += step) {
                        if (out.length >= 10_000) throw new FinError('range() produced more than 10,000 values', line);
                        out.push(value);
                    }
                } else {
                    for (let value = from; value > to; value += step) {
                        if (out.length >= 10_000) throw new FinError('range() produced more than 10,000 values', line);
                        out.push(value);
                    }
                }
                return out;
            }
            case 'keys': {
                if (!isPlainObject(first)) throw new FinError('keys() needs a record', line);
                return Object.keys(first);
            }
            case 'values': {
                if (!isPlainObject(first)) throw new FinError('values() needs a record', line);
                return Object.values(first);
            }
            // --- dates -----------------------------------------------------
            case 'date':
                return isoDate(parseIsoDate(this.stringify(first), line));
            case 'addDays':
                return addDaysIso(this.stringify(first), this.requireNumber(args[1] ?? 0, line, 'addDays()'), line);
            case 'addMonths':
                return addMonthsIso(this.stringify(first), this.requireNumber(args[1] ?? 0, line, 'addMonths()'), line);
            case 'daysBetween': {
                const from = parseIsoDate(this.stringify(first), line);
                const to = parseIsoDate(this.stringify(args[1] ?? ''), line);
                return Math.round((to.getTime() - from.getTime()) / DAY_MS);
            }
            case 'startOfMonth': {
                const date = parseIsoDate(this.stringify(first), line);
                return isoDate(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)));
            }
            case 'endOfMonth': {
                const date = parseIsoDate(this.stringify(first), line);
                return isoDate(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)));
            }
            case 'dayOfMonth':
                return parseIsoDate(this.stringify(first), line).getUTCDate();
            case 'monthOf':
                return parseIsoDate(this.stringify(first), line).getUTCMonth() + 1;
            case 'yearOf':
                return parseIsoDate(this.stringify(first), line).getUTCFullYear();
            case 'monthName': {
                const month = this.requireNumber(first, line, 'monthName()');
                return MONTH_NAMES[Math.min(Math.max(Math.round(month), 1), 12) - 1];
            }
            case 'dayName':
                return DAY_NAMES[parseIsoDate(this.stringify(first), line).getUTCDay()];
            // --- small helpers ---------------------------------------------
            case 'isNull':
                return first === null;
            case 'isEmpty':
                if (first === null) return true;
                if (typeof first === 'string' || Array.isArray(first)) return first.length === 0;
                if (isPlainObject(first)) return Object.keys(first).length === 0;
                return false;
            case 'type':
                return this.typeName(first);
            case 'assert': {
                if (!this.truthy(first)) {
                    throw new FinError(args.length > 1 ? this.stringify(args[1]) : 'Assertion failed', line);
                }
                return null;
            }
            default:
                return NOT_BUILTIN;
        }
    }

    private compareValues(left: Value, right: Value): number {
        if (typeof left === 'number' && typeof right === 'number') return left - right;
        return this.stringify(left).localeCompare(this.stringify(right), undefined, { numeric: true });
    }

    private functionName(name: string, args: Value[], line: number): Value {
        const env = this.env;
        const first = args[0] ?? null;
        switch (name) {
            // --- your data --------------------------------------------------
            case 'today':
                return env.today;
            case 'balance':
                return this.accountByName(this.stringify(first), line).balancePaise;
            case 'account': {
                const found = this.accountByName(this.stringify(first), line);
                return { ...found } as unknown as Value;
            }
            case 'hasAccount':
                return env.accounts.some((row) => row.name.toLowerCase() === this.stringify(first).toLowerCase());
            case 'budget': {
                const query = this.stringify(first);
                const budget = this.findRecord(env.budgets, query);
                if (!budget) throw new FinError(`No budget named "${query}"`, line);
                return budget as unknown as Value;
            }
            case 'goal': {
                const query = this.stringify(first);
                const goal = this.findRecord(env.goals, query);
                if (!goal) throw new FinError(`No goal named "${query}"`, line);
                return goal as unknown as Value;
            }
            case 'loan': {
                const query = this.stringify(first);
                const loan = this.findRecord(env.loans, query);
                if (!loan) throw new FinError(`No loan named "${query}"`, line);
                return loan as unknown as Value;
            }
            case 'investment': {
                const query = this.stringify(first);
                const holding = this.findRecord(env.investments, query);
                if (!holding) throw new FinError(`No investment named "${query}"`, line);
                return holding as unknown as Value;
            }
            case 'netWorth':
                return this.netWorthRecord();
            case 'transaction': {
                const targetId =
                    args.length > 0 && first !== null && first !== undefined
                        ? this.requireNumber(first, line, 'transaction()')
                        : this.env.event.transactionId;
                if (targetId == null) return null;
                if (this.env.event.transaction && this.env.event.transaction.id === targetId) {
                    return this.env.event.transaction as unknown as Value;
                }
                const match = this.env.transactions.find((row) => row.id === targetId);
                return (match ? { ...match } : null) as unknown as Value;
            }
            case 'transactions': {
                const filter = isPlainObject(first) ? first : {};
                const days = typeof filter.days === 'number' ? filter.days : null;
                const since = days !== null ? addDaysIso(env.today, -Math.abs(days), line) : typeof filter.since === 'string' ? filter.since : null;
                const contains = typeof filter.contains === 'string' ? filter.contains.toLowerCase() : null;
                const account = typeof filter.account === 'string' ? filter.account.toLowerCase() : null;
                const rows = env.transactions.filter((row) => {
                    if (since && row.date < since) return false;
                    if (contains && !row.description.toLowerCase().includes(contains)) return false;
                    if (account && !row.lines.some((entry) => entry.account.toLowerCase() === account)) return false;
                    return true;
                });
                return rows.slice(0, 200) as unknown as Value[];
            }
            case 'spending': {
                const days = typeof first === 'number' ? first : 30;
                const categories: string[] = [];
                if (typeof first === 'string') categories.push(first);
                if (Array.isArray(first)) categories.push(...first.map((value) => this.stringify(value)));
                if (typeof args[1] === 'string') categories.push(args[1]);
                return this.spendingList(days, categories, line);
            }
            case 'forecast':
                return this.forecastList(typeof first === 'number' ? first : 30, line);
            // --- taking action ----------------------------------------------
            case 'post': {
                const options = isPlainObject(args[2]) ? args[2] : {};
                let description: string;
                let rawLines: unknown[];
                if (typeof first === 'string') {
                    // post('Sweep', [ { account, amount }, ... ], { date?, status? }?)
                    if (!Array.isArray(args[1])) {
                        throw new FinError('post() needs a list of { account, amount } lines as its second value', line);
                    }
                    description = first;
                    rawLines = args[1];
                } else if (isPlainObject(first)) {
                    // post({ description, lines, date?, status? })
                    description = String(first.description ?? '');
                    rawLines = Array.isArray(first.lines) ? first.lines : [];
                } else {
                    throw new FinError('post() needs (description, lines) or a record { description, lines }', line);
                }
                const lines: FinScriptLine[] = rawLines.map((raw) => {
                    if (!isPlainObject(raw)) throw new FinError('Each post() line needs { account, amount }', line);
                    const target = raw.account;
                    const account = typeof target === 'string'
                        ? target
                        : isPlainObject(target) && typeof target.name === 'string'
                            ? target.name
                            : '';
                    const amount = Number(raw.amount ?? 0);
                    if (!account) throw new FinError('Each post() line needs an account name', line);
                    if (!Number.isFinite(amount)) throw new FinError('Each post() line needs a numeric amount', line);
                    return { account, amountPaise: BigInt(Math.round(amount)) };
                });
                this.buildPost(description, lines, line, options);
                return null;
            }
            case 'spend': {
                // spend('HDFC Card', 'Food', paise(450), 'Lunch')
                const account = this.stringify(first);
                const category = this.stringify(args[1] ?? '');
                const amount = this.requireNumber(args[2] ?? 0, line, 'spend() third value');
                const description = this.stringify(args[3] ?? `Spend - ${category}`);
                this.buildPost(description, [
                    { account: category, amountPaise: BigInt(Math.round(amount)) },
                    { account, amountPaise: BigInt(-Math.round(amount)) },
                ], line);
                return null;
            }
            case 'earn': {
                // earn('HDFC Savings', 'Salary', paise(50000), 'August salary')
                const account = this.stringify(first);
                const category = this.stringify(args[1] ?? '');
                const amount = this.requireNumber(args[2] ?? 0, line, 'earn() third value');
                const description = this.stringify(args[3] ?? `Income - ${category}`);
                this.buildPost(description, [
                    { account, amountPaise: BigInt(Math.round(amount)) },
                    { account: category, amountPaise: BigInt(-Math.round(amount)) },
                ], line);
                return null;
            }
            case 'transfer': {
                // transfer('HDFC Savings', 'Emergency Fund', paise(5000), 'Monthly top-up')
                const from = this.stringify(first);
                const to = this.stringify(args[1] ?? '');
                const amount = this.requireNumber(args[2] ?? 0, line, 'transfer() third value');
                const description = this.stringify(args[3] ?? `Transfer to ${to}`);
                this.buildPost(description, [
                    { account: to, amountPaise: BigInt(Math.round(amount)) },
                    { account: from, amountPaise: BigInt(-Math.round(amount)) },
                ], line);
                return null;
            }
            case 'goalContribute': {
                const query = this.stringify(first);
                const goal = this.findRecord(env.goals, query);
                if (!goal) throw new FinError(`No goal named "${query}"`, line);
                if (!goal.account) throw new FinError(`The goal "${goal.name}" has no linked account - link one on the Goals page`, line);
                const amount = this.requireNumber(args[1] ?? 0, line, 'goalContribute() second value');
                const from = typeof args[2] === 'string'
                    ? args[2]
                    : [...env.accounts]
                        .filter((account) => account.type === 'ASSET' && account.name !== goal.account)
                        .sort((a, b) => b.balancePaise - a.balancePaise)[0]?.name;
                if (!from) throw new FinError('goalContribute() needs a source account - you have no other asset account', line);
                this.buildPost(`Goal: ${goal.name}`, [
                    { account: goal.account, amountPaise: BigInt(Math.round(amount)) },
                    { account: from, amountPaise: BigInt(-Math.round(amount)) },
                ], line);
                return null;
            }
            case 'notify': {
                const title = this.stringify(first).slice(0, 120);
                const message = this.stringify(args[1] ?? '').slice(0, MAX_LOG_LENGTH);
                if (!title) throw new FinError('notify() needs a title', line);
                if (this.notifications.length >= 20) throw new FinError('A run may send at most 20 notifications', line);
                const entry: FinScriptNotification = { title, message };
                this.notifications.push(entry);
                env.notify?.(entry);
                return null;
            }
            case 'log': {
                const message = args.map((value) => this.stringify(value)).join(' ');
                if (this.logs.length < 200) this.logs.push(message.slice(0, MAX_LOG_LENGTH));
                env.log(message.slice(0, MAX_LOG_LENGTH));
                return null;
            }
            default: {
                const result = this.pure(name, args, line);
                if (result === NOT_BUILTIN) {
                    if (this.functions.has(name)) return this.callUserFunction(name, args, line);
                    throw new FinError(`Unknown function "${name}" - check the manual, or define it with fn ${name}(...)...end`, line);
                }
                return result;
            }
        }
    }

    private methodValue(target: Value, name: string, args: Value[], line: number): Value {
        const pure = (fn: string, fnArgs: Value[]): Value => {
            const result = this.pure(fn, fnArgs, line);
            if (result === NOT_BUILTIN) throw new FinError(`"${fn}" is not available here`, line);
            return result;
        };
        if (typeof target === 'string') {
            switch (name) {
                case 'upper':
                    return target.toUpperCase();
                case 'lower':
                    return target.toLowerCase();
                case 'trim':
                    return target.trim();
                case 'contains':
                    return target.toLowerCase().includes(this.stringify(args[0] ?? '').toLowerCase());
                case 'startsWith':
                    return target.toLowerCase().startsWith(this.stringify(args[0] ?? '').toLowerCase());
                case 'endsWith':
                    return target.toLowerCase().endsWith(this.stringify(args[0] ?? '').toLowerCase());
                case 'split': {
                    this.tick(line, 1 + Math.ceil(target.length / 20));
                    return this.checkArray(target.split(this.stringify(args[0] ?? ' ')) as Value[], line);
                }
                case 'replace': {
                    this.tick(line, 1 + Math.ceil(target.length / 20));
                    return this.checkString(target.split(this.stringify(args[0] ?? '')).join(this.stringify(args[1] ?? '')), line);
                }
                case 'slice':
                    return target.slice(
                        this.requireNumber(args[0] ?? 0, line, 'slice()'),
                        args.length > 1 ? this.requireNumber(args[1], line, 'slice()') : undefined
                    );
                case 'len':
                    return target.length;
            }
        }
        if (Array.isArray(target)) {
            switch (name) {
                case 'len':
                case 'count':
                    return target.length;
                case 'sum':
                    return pure('sum', [target]);
                case 'avg':
                    return pure('avg', [target]);
                case 'sumBy':
                    return pure('sumBy', [target, ...args]);
                case 'avgBy':
                    return pure('avgBy', [target, ...args]);
                case 'map':
                    return pure('map', [target, ...args]);
                case 'where':
                    return pure('where', [target, ...args]);
                case 'sort':
                    return pure('sort', [target]);
                case 'sortBy':
                    return pure('sortBy', [target, ...args]);
                case 'reverse':
                    return pure('reverse', [target]);
                case 'unique':
                    return pure('unique', [target]);
                case 'join':
                    return pure('join', [target, ...args]);
                case 'first':
                    return pure('first', [target]);
                case 'last':
                    return pure('last', [target]);
                case 'contains':
                    return pure('contains', [target, ...args]);
                case 'indexOf':
                    return pure('indexOf', [target, ...args]);
                case 'slice':
                    return pure('slice', [target, ...args]);
            }
        }
        if (isPlainObject(target)) {
            if (name === 'keys') return Object.keys(target) as Value[];
            if (name === 'values') return Object.values(target) as Value[];
            if (name === 'len') return Object.keys(target).length;
        }
        throw new FinError(`Unknown method ".${name}()" on ${this.typeName(target)}`, line);
    }

    private evaluate(expr: Expr, scope: Scope): Value {
        this.evalDepth += 1;
        if (this.evalDepth > MAX_EXPR_DEPTH * 2) {
            this.evalDepth -= 1;
            throw new FinError('Expression is nested too deeply', 'line' in expr ? expr.line : 1);
        }
        try {
            switch (expr.t) {
            case 'num':
                return expr.value;
            case 'str':
                return expr.value;
            case 'interp': {
                let out = '';
                for (const part of expr.parts) {
                    const value = this.evaluate(part, scope);
                    out = this.checkString(out + (value === null ? '' : this.stringify(value)), 'line' in part ? part.line : 1);
                }
                return out;
            }
            case 'bool':
                return expr.value;
            case 'null':
                return null;
            case 'array':
                return this.checkArray(expr.items.map((item) => this.evaluate(item, scope)), 1);
            case 'object': {
                const record: { [key: string]: Value } = Object.create(null);
                for (const entry of expr.entries) {
                    if (FORBIDDEN_KEYS.has(entry.key)) {
                        throw new FinError(`Reserved property name "${entry.key}" is not allowed`, 1);
                    }
                    Object.defineProperty(record, entry.key, {
                        value: this.evaluate(entry.value, scope),
                        writable: true,
                        enumerable: true,
                        configurable: true,
                    });
                }
                return record;
            }
            case 'name': {
                const [root, ...rest] = expr.path;
                const found = lookup(scope, root);
                if (!found.ok) {
                    throw new FinError(`Unknown name "${root}" - check the spelling, or define it with let`, expr.line);
                }
                let value: Value = found.value;
                for (const field of rest) {
                    value = this.readField(value, field, expr.line, expr.path.join('.'));
                }
                return value;
            }
            case 'field': {
                const target = this.evaluate(expr.target, scope);
                return this.readField(target, expr.name, expr.line, 'value');
            }
            case 'index': {
                const target = this.evaluate(expr.target, scope);
                const index = this.evaluate(expr.index, scope);
                if (Array.isArray(target)) {
                    if (typeof index !== 'number' || !Number.isInteger(index)) {
                        throw new FinError('List positions must be whole numbers, starting at 0', expr.line);
                    }
                    if (index < 0 || index >= target.length) {
                        throw new FinError(`Position ${index} is outside the list (0 to ${target.length - 1})`, expr.line);
                    }
                    return target[index];
                }
                if (isPlainObject(target) && typeof index === 'string') {
                    if (!FORBIDDEN_KEYS.has(index) && Object.prototype.hasOwnProperty.call(target, index)) return target[index];
                    throw new FinError(`No field "${index}"`, expr.line);
                }
                throw new FinError('Only lists and records can be indexed with [ ]', expr.line);
            }
            case 'call': {
                this.tick(expr.line);
                const args = expr.args.map((arg) => this.evaluate(arg, scope));
                return this.functionName(expr.name, args, expr.line);
            }
            case 'method': {
                this.tick(expr.line);
                const target = this.evaluate(expr.target, scope);
                const args = expr.args.map((arg) => this.evaluate(arg, scope));
                return this.methodValue(target, expr.name, args, expr.line);
            }
            case 'unary': {
                const value = this.evaluate(expr.operand, scope);
                if (expr.op === 'not') return !this.truthy(value);
                if (expr.op === '-') return -this.requireNumber(value, expr.line, 'The value after "-"');
                return this.requireNumber(value, expr.line, 'The value after "+"');
            }
            case 'binary': {
                if (expr.op === 'and') {
                    const left = this.evaluate(expr.left, scope);
                    return this.truthy(left) ? this.evaluate(expr.right, scope) : left;
                }
                if (expr.op === 'or') {
                    const left = this.evaluate(expr.left, scope);
                    return this.truthy(left) ? left : this.evaluate(expr.right, scope);
                }
                const left = this.evaluate(expr.left, scope);
                const right = this.evaluate(expr.right, scope);
                switch (expr.op) {
                    case '+':
                        if (Array.isArray(left) || Array.isArray(right)) {
                            if (!Array.isArray(left) || !Array.isArray(right)) {
                                throw new FinError(`Cannot add ${this.typeName(left)} and ${this.typeName(right)}`, expr.line);
                            }
                            if (left.length + right.length > MAX_ARRAY_LENGTH) {
                                throw new FinError(`List exceeded maximum length limit of ${MAX_ARRAY_LENGTH} items`, expr.line);
                            }
                            this.tick(expr.line, 1 + Math.ceil((left.length + right.length) / 50));
                            return [...left, ...right];
                        }
                        if (typeof left === 'string' || typeof right === 'string') {
                            const combined = this.stringify(left) + this.stringify(right);
                            this.tick(expr.line, 1 + Math.ceil(combined.length / 1024));
                            return this.checkString(combined, expr.line);
                        }
                        return this.requireNumber(left, expr.line, 'The left side of +') + this.requireNumber(right, expr.line, 'The right side of +');
                    case '-':
                        return this.requireNumber(left, expr.line, 'The left side of -') - this.requireNumber(right, expr.line, 'The right side of -');
                    case '*':
                        return this.requireNumber(left, expr.line, 'The left side of *') * this.requireNumber(right, expr.line, 'The right side of *');
                    case '/': {
                        const divisor = this.requireNumber(right, expr.line, 'The right side of /');
                        if (divisor === 0) throw new FinError('Cannot divide by zero', expr.line);
                        return this.requireNumber(left, expr.line, 'The left side of /') / divisor;
                    }
                    case '%':
                        return this.requireNumber(left, expr.line, 'The left side of %') % this.requireNumber(right, expr.line, 'The right side of %');
                    case '==':
                        return this.same(left, right);
                    case '!=':
                        return !this.same(left, right);
                    case '>':
                    case '>=':
                    case '<':
                    case '<=': {
                        if (typeof left === 'number' && typeof right === 'number') {
                            if (expr.op === '>') return left > right;
                            if (expr.op === '>=') return left >= right;
                            if (expr.op === '<') return left < right;
                            return left <= right;
                        }
                        if (typeof left === 'string' && typeof right === 'string') {
                            if (expr.op === '>') return left > right;
                            if (expr.op === '>=') return left >= right;
                            if (expr.op === '<') return left < right;
                            return left <= right;
                        }
                        throw new FinError(`Cannot compare ${this.typeName(left)} with ${this.typeName(right)}`, expr.line);
                    }
                    default:
                        throw new FinError(`Unknown operator "${expr.op}"`, expr.line);
                }
            }
        }
        } finally {
            this.evalDepth -= 1;
        }
    }
}

function makeSafeRecord(input: Record<string, Value>): Record<string, Value> {
    const out = Object.create(null) as Record<string, Value>;
    for (const [k, v] of Object.entries(input)) {
        if (!FORBIDDEN_KEYS.has(k)) {
            Object.defineProperty(out, k, { value: v, writable: true, enumerable: true, configurable: true });
        }
    }
    return out;
}

function makeGlobals(env: FinScriptEnv): Scope {
    const values = new Map<string, Value>();
    const triggeredTx =
        env.event.transaction !== undefined
            ? env.event.transaction
            : env.event.transactionId != null
              ? (env.transactions.find((row) => row.id === env.event.transactionId) ?? null)
              : null;
    values.set('accounts', env.accounts as unknown as Value);
    values.set('budgets', env.budgets as unknown as Value);
    values.set('transactions', env.transactions as unknown as Value);
    values.set('event', makeSafeRecord({ ...env.event, transaction: triggeredTx } as unknown as Record<string, Value>));
    values.set('vars', makeSafeRecord(env.vars as unknown as Record<string, Value>));
    values.set('secrets', makeSafeRecord(env.secrets as unknown as Record<string, Value>));
    if (env.goals) values.set('goals', env.goals as unknown as Value);
    if (env.loans) values.set('loans', env.loans as unknown as Value);
    if (env.cards) values.set('cards', env.cards as unknown as Value);
    if (env.investments) values.set('investments', env.investments as unknown as Value);
    if (env.recurring) values.set('recurring', env.recurring as unknown as Value);
    return { values, parent: null };
}

/**
 * Parses and runs one finScript program. All host data comes in through `env`
 * and every write leaves through the returned logs, posts and notifications -
 * the interpreter holds no reference to the database or the file system.
 */
function stripDirective(source: string): { body: string } {
    const trimmed = source.trimStart();
    if (!trimmed.toLowerCase().startsWith(FINSCRIPT_DIRECTIVE.toLowerCase())) return { body: source };
    // Replace the directive with an empty line so token line numbers keep
    // matching what the editor shows (the directive is line 1).
    const without = trimmed.replace(new RegExp(`^${FINSCRIPT_DIRECTIVE}[^\\n]*`, 'i'), (match) => ' '.repeat(match.length));
    return { body: without };
}

export function runFinScript(source: string, env: FinScriptEnv, options?: FinScriptRunOptions): FinScriptResult {
    const { body } = stripDirective(source);
    let interpreter: Interpreter | null = null;
    try {
        const tokens = tokenise(body);
        const program = new Parser(tokens).parseProgram();
        interpreter = new Interpreter(env, makeGlobals(env), options);
        interpreter.run(program);
        return { logs: interpreter.logs, posts: interpreter.posts, notifications: interpreter.notifications, error: null };
    } catch (error) {
        const message = error instanceof FinError ? `Line ${error.line}: ${error.message}` : error instanceof Error ? error.message : String(error);
        return {
            logs: interpreter?.logs ?? [],
            posts: interpreter?.posts ?? [],
            notifications: interpreter?.notifications ?? [],
            error: message,
        };
    }
}

/**
 * Executes finScript inside an isolated Node worker thread with bounded V8 heap
 * limits and a hard `worker.terminate()` wall-clock kill so runaway scripts
 * cannot starve the API or worker event loop.
 */
const MAX_CONCURRENT_FINSCRIPT_WORKERS = Math.max(1, Number(process.env.FINSCRIPT_MAX_WORKERS || 4));
let activeFinScriptWorkers = 0;
const finScriptWorkerQueue: Array<() => void> = [];

function acquireFinScriptWorkerSlot(): Promise<void> {
    if (activeFinScriptWorkers < MAX_CONCURRENT_FINSCRIPT_WORKERS) {
        activeFinScriptWorkers += 1;
        return Promise.resolve();
    }
    return new Promise((resolve) => {
        finScriptWorkerQueue.push(() => {
            activeFinScriptWorkers += 1;
            resolve();
        });
    });
}

function releaseFinScriptWorkerSlot(): void {
    activeFinScriptWorkers = Math.max(0, activeFinScriptWorkers - 1);
    const next = finScriptWorkerQueue.shift();
    if (next) next();
}

export async function runFinScriptInWorker(
    source: string,
    env: FinScriptEnv,
    options?: FinScriptWorkerOptions
): Promise<FinScriptResult> {
    const timeoutMs = Math.max(MIN_WALL_MS, Math.trunc(options?.timeoutMs ?? getFinScriptTimeoutMs()));
    const isTypeScript = __filename.endsWith('.ts');
    const workerPath = path.join(__dirname, isTypeScript ? 'finscript-worker.ts' : 'finscript-worker.js');
    const { log, post, notify, ...cloneableEnv } = env;

    await acquireFinScriptWorkerSlot();

    return new Promise((resolve) => {
        let settled = false;
        let timedOut = false;

        const finish = (result: FinScriptResult) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            releaseFinScriptWorkerSlot();
            for (const entry of result.logs) log(entry);
            for (const entry of result.posts) post(entry);
            for (const entry of result.notifications) notify?.(entry);
            resolve(result);
        };

        let worker: Worker;
        try {
            worker = new Worker(workerPath, {
                workerData: {
                    source,
                    env: cloneableEnv,
                    options: {
                        maxSteps: options?.maxSteps,
                        maxWallMs: options?.maxWallMs ?? timeoutMs,
                    },
                },
                execArgv: isTypeScript ? ['--import', 'tsx'] : [],
                resourceLimits: {
                    maxOldGenerationSizeMb: 64,
                    maxYoungGenerationSizeMb: 16,
                    stackSizeMb: 4,
                },
            });
        } catch (error) {
            settled = true;
            releaseFinScriptWorkerSlot();
            resolve({
                logs: [],
                posts: [],
                notifications: [],
                error: error instanceof Error ? error.message : 'Failed to start finScript worker',
            });
            return;
        }

        const timer = setTimeout(() => {
            timedOut = true;
            void worker.terminate();
            finish({
                logs: [],
                posts: [],
                notifications: [],
                error: `Script exceeded wall-clock time limit (${timeoutMs}ms) and was terminated`,
            });
        }, timeoutMs);
        timer.unref?.();

        worker.once('message', (result: FinScriptResult) => {
            finish(result);
        });

        worker.once('error', (error) => {
            finish({
                logs: [],
                posts: [],
                notifications: [],
                error: error instanceof Error ? error.message : String(error),
            });
        });

        worker.once('exit', (code) => {
            if (!settled) {
                finish({
                    logs: [],
                    posts: [],
                    notifications: [],
                    error: timedOut
                        ? `Script exceeded wall-clock time limit (${timeoutMs}ms) and was terminated`
                        : code === 0
                          ? 'finScript worker exited without a result'
                          : `finScript worker stopped unexpectedly (code ${code})`,
                });
            }
        });
    });
}

/** Parse-only check used by the editor and the API to reject broken scripts early. */
export function checkFinScript(source: string): { ok: true } | { ok: false; error: string } {
    const { body } = stripDirective(source);
    try {
        const tokens = tokenise(body);
        new Parser(tokens).parseProgram();
        return { ok: true };
    } catch (error) {
        if (error instanceof FinError) return { ok: false, error: `Line ${error.line}: ${error.message}` };
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
}
