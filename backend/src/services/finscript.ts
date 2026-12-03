/**
 * finScript — the FinTrack automation language.
 *
 * A statement-per-line DSL with expressions, `if`/`for` blocks and the same
 * runtime bindings the previous JavaScript sandbox exposed (accounts, budgets,
 * transactions, post(), log(), today(), vars, secrets). Programs run on a
 * tree-walking interpreter with a fixed step budget: no eval, no host objects,
 * no wall-clock interrupts, so a run is deterministic and cannot hang.
 *
 * A script opts into finScript with a `#finScript` first-line directive; scripts
 * without it keep running on the legacy JavaScript sandbox.
 *
 * Syntax summary (full reference lives on the finScript manual page):
 *   let total = 0                  // numbers, text, booleans, null
 *   if balance('Bank') > 100000    // blocks close with `end`
 *     post('Sweep', [
 *       { account: 'Bank', amount: -500000 },
 *       { account: 'Savings', amount: 500000 },
 *     ])
 *   else
 *     log('Nothing to sweep')
 *   end
 *   for t in transactions({ contains: 'rent' })
 *     log(t.date, t.description)
 *   end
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

export interface FinScriptEnv {
    vars: Record<string, string | number>;
    secrets: Record<string, string>;
    accounts: { name: string; type: string; subType: string; balancePaise: number }[];
    budgets: {
        name: string;
        percentUsed: number;
        pace?: string;
        spentPaise?: number;
        limitPaise?: number;
        remainingPaise?: number;
        daysLeft?: number;
    }[];
    transactions: { id: number; date: string; description: string; lines: { account: string; amountPaise: number }[] }[];
    event: { type: string; transactionId?: number };
    today: string;
    log: (message: string) => void;
    post: (entry: FinScriptPost) => void;
}

export interface FinScriptResult {
    logs: string[];
    posts: FinScriptPost[];
    error: string | null;
}

export const FINSCRIPT_DIRECTIVE = '#finScript';

/** Scripts that start with the directive run on the finScript engine, everything else on QuickJS. */
export function isFinScript(source: string): boolean {
    return source.trimStart().toLowerCase().startsWith(FINSCRIPT_DIRECTIVE.toLowerCase());
}

const STEP_BUDGET = 100_000;
const MAX_DEPTH = 64;
export const FINSCRIPT_STEP_BUDGET = STEP_BUDGET;

class FinError extends Error {
    readonly line: number;
    constructor(message: string, line: number) {
        super(message);
        this.line = line;
    }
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

const KEYWORDS = new Set(['let', 'const', 'if', 'else', 'end', 'for', 'in', 'true', 'false', 'null', 'and', 'or', 'not', 'throw']);
const OPERATORS = ['==', '!=', '>=', '<=', '+', '-', '*', '/', '%', '>', '<', '=', '(', ')', '[', ']', '{', '}', ',', '.', ':'];

function isIdentStart(char: string): boolean {
    return /[A-Za-z_]/.test(char);
}

function isIdentChar(char: string): boolean {
    return /[A-Za-z0-9_]/.test(char);
}

function tokenise(source: string): Token[] {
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
        while (rest.length) {
            const char = rest[0];
            if (char === ' ' || char === '\t') {
                rest = rest.slice(1);
                continue;
            }
            if (char === '/' && rest[1] === '/') break; // comment to end of line
            if (char === '"' || char === "'") {
                const quote = char;
                let body = '';
                let cursor = 1;
                while (cursor < rest.length && rest[cursor] !== quote) {
                    if (rest[cursor] === '\\' && (rest[cursor + 1] === quote || rest[cursor + 1] === '\\')) {
                        body += rest[cursor + 1];
                        cursor += 2;
                    } else {
                        body += rest[cursor];
                        cursor += 1;
                    }
                }
                if (cursor >= rest.length) throw new FinError('Unterminated string', line);
                tokens.push({ kind: 'str', value: body, line });
                rest = rest.slice(cursor + 1);
                continue;
            }
            if (/[0-9]/.test(char) || (char === '.' && /[0-9]/.test(rest[1] ?? ''))) {
                const match = rest.match(/^(\d+(?:\.\d+)?|\.\d+)/);
                if (!match) throw new FinError('Bad number', line);
                tokens.push({ kind: 'num', value: match[1], line });
                rest = rest.slice(match[1].length);
                continue;
            }
            if (isIdentStart(char)) {
                let cursor = 0;
                while (cursor < rest.length && isIdentChar(rest[cursor])) cursor += 1;
                const word = rest.slice(0, cursor);
                tokens.push({ kind: KEYWORDS.has(word) ? 'keyword' : 'ident', value: word, line });
                rest = rest.slice(cursor);
                continue;
            }
            const op = OPERATORS.find((candidate) => rest.startsWith(candidate));
            if (!op) throw new FinError(`Unexpected "${char}"`, line);
            if (op === '(' || op === '[' || op === '{') depth += 1;
            if (op === ')' || op === ']' || op === '}') depth = Math.max(0, depth - 1);
            tokens.push({ kind: 'op', value: op, line });
            rest = rest.slice(op.length);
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
    | { t: 'bool'; value: boolean }
    | { t: 'null' }
    | { t: 'name'; path: string[]; line: number }
    | { t: 'field'; target: Expr; name: string; line: number }
    | { t: 'index'; target: Expr; index: Expr; line: number }
    | { t: 'array'; items: Expr[] }
    | { t: 'object'; entries: { key: string; value: Expr }[] }
    | { t: 'call'; name: string; args: Expr[]; line: number }
    | { t: 'method'; target: Expr; name: string; args: Expr[]; line: number }
    | { t: 'unary'; op: string; operand: Expr }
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
    | { t: 'throw'; value: Expr; line: number }
    | { t: 'expr'; value: Expr };

class Parser {
    private tokens: Token[];
    private pos = 0;
    private blockDepth = 0;

    constructor(tokens: Token[]) {
        this.tokens = tokens;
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

    // Expressions, lowest to highest precedence: or, and, comparison, additive, multiplicative, unary, primary.
    private parseExpr(): Expr {
        return this.parseOr();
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
            this.next();
            return { t: 'unary', op: 'not', operand: this.parseUnary() };
        }
        if (this.peek().kind === 'op' && ['-', '+', 'not'].includes(this.peek().value)) {
            const op = this.next();
            return { t: 'unary', op: op.value, operand: this.parseUnary() };
        }
        return this.parsePostfix();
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
                expr = { t: 'method', target: expr, name, args, line: dot.line };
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
            return { t: 'str', value: token.value };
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
                return { t: 'unary', op: 'not', operand: this.parseUnary() };
            }
        }
        if (token.kind === 'ident') {
            this.next();
            if (this.peek().kind === 'op' && this.peek().value === '(') {
                this.next();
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
                return { t: 'call', name: token.value, args, line: token.line };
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
}

// ---------------------------------------------------------------------------
// Interpreter
// ---------------------------------------------------------------------------

type Value = number | string | boolean | null | Value[] | { [key: string]: Value };

interface Scope {
    values: Map<string, Value>;
    parent: Scope | null;
}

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

class Interpreter {
    private steps = 0;
    private depth = 0;
    readonly logs: string[] = [];
    readonly posts: FinScriptPost[] = [];

    constructor(
        private readonly env: FinScriptEnv,
        private readonly globals: Scope
    ) {}

    private tick(line: number): void {
        this.steps += 1;
        if (this.steps > STEP_BUDGET) {
            throw new FinError(`Script exceeded its step budget of ${STEP_BUDGET} steps`, line);
        }
    }

    run(statements: Stmt[]): void {
        this.executeBlock(statements, this.globals);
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
                    throw new FinError(`"${statement.name}" is already defined in this scope`, statement.line);
                }
                scope.values.set(statement.name, this.evaluate(statement.value, scope));
                return;
            }
            case 'assign': {
                const [root, ...rest] = statement.path;
                const found = lookup(scope, root);
                if (!found.ok) throw new FinError(`Unknown name "${root}"`, statement.line);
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
                const current = this.evaluate({ t: 'name', path: [root], line: statement.line }, scope);
                if (!isPlainObject(current)) throw new FinError('vars is not a record', statement.line);
                current[rest[0]] = this.evaluate(statement.value, scope);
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
                    throw new FinError('for needs a list to loop over (an array)', statement.line);
                }
                for (const item of list) {
                    this.tick(statement.line);
                    const loopScope: Scope = { values: new Map([[statement.name, item]]), parent: scope };
                    this.executeBlock(statement.body, loopScope);
                }
                return;
            }
            case 'throw': {
                const value = this.evaluate(statement.value, scope);
                throw new FinError(typeof value === 'string' ? value : this.stringify(value), statement.line);
            }
            case 'expr':
                this.evaluate(statement.value, scope);
                return;
        }
    }

    private typeName(value: Value): string {
        if (value === null) return 'null';
        if (Array.isArray(value)) return 'list';
        return typeof value;
    }

    private readField(target: Value, field: string, line: number, label: string): Value {
        if (Array.isArray(target) && field === 'length') return target.length;
        if (isPlainObject(target)) return field in target ? target[field] : null;
        throw new FinError(`"${label}" has no field "${field}"`, line);
    }

    private truthy(value: Value): boolean {
        if (value === null || value === false) return false;
        if (value === 0 || value === '') return false;
        return true;
    }

    private stringify(value: Value): string {
        if (value === null) return 'null';
        if (typeof value === 'string') return value;
        if (typeof value === 'number') return String(value);
        if (typeof value === 'boolean') return value ? 'true' : 'false';
        return JSON.stringify(value);
    }

    private functionName(name: string, args: Value[], line: number): Value {
        const env = this.env;
        switch (name) {
            case 'today':
                return env.today;
            case 'balance': {
                const query = String(args[0] ?? '');
                const account = env.accounts.find((row) => row.name.toLowerCase() === query.toLowerCase());
                if (!account) throw new FinError(`No account named "${query}"`, line);
                return account.balancePaise;
            }
            case 'budget': {
                const query = String(args[0] ?? '');
                const budget = env.budgets.find((row) => row.name.toLowerCase() === query.toLowerCase());
                if (!budget) throw new FinError(`No budget named "${query}"`, line);
                return budget as unknown as Value;
            }
            case 'transactions': {
                const filter = isPlainObject(args[0]) ? args[0] : {};
                const since = typeof filter.since === 'string' ? filter.since : null;
                const contains = typeof filter.contains === 'string' ? filter.contains.toLowerCase() : null;
                const account = typeof filter.account === 'string' ? filter.account : null;
                const rows = env.transactions.filter((row) => {
                    if (since && row.date < since) return false;
                    if (contains && !row.description.toLowerCase().includes(contains)) return false;
                    if (account && !row.lines.some((entry) => entry.account === account)) return false;
                    return true;
                });
                return rows.slice(0, 100) as unknown as Value;
            }
            case 'post': {
                const first = args[0];
                const options = isPlainObject(args[2]) ? args[2] : {};
                let description: string;
                let rawLines: unknown[];
                if (typeof first === 'string') {
                    // post('Sweep', [ { account, amount }, ... ], { date?, status? }?)
                    if (!Array.isArray(args[1])) throw new FinError('post() needs a list of { account, amount } lines as its second argument', line);
                    description = first;
                    rawLines = args[1];
                } else if (isPlainObject(first)) {
                    // post({ description, lines, date?, status? })
                    description = String(first.description ?? '');
                    rawLines = Array.isArray(first.lines) ? first.lines : [];
                } else {
                    throw new FinError('post() needs { description, lines } or (description, lines)', line);
                }
                if (!description) throw new FinError('post() needs a description', line);
                if (rawLines.length < 2) throw new FinError('post() needs at least two lines', line);
                const lines: FinScriptLine[] = rawLines.map((raw) => {
                    if (!isPlainObject(raw)) throw new FinError('Each post() line needs { account, amount }', line);
                    const account = String(raw.account ?? '');
                    const amount = Number(raw.amount ?? 0);
                    if (!account) throw new FinError('Each post() line needs an account name', line);
                    if (!Number.isFinite(amount)) throw new FinError('Each post() line needs a numeric amount', line);
                    return { account, amountPaise: BigInt(Math.round(amount)) };
                });
                const total = lines.reduce((sum, entry) => sum + entry.amountPaise, 0n);
                if (total !== 0n) {
                    throw new FinError('post() lines must sum to zero (debits positive, credits negative)', line);
                }
                const entry: FinScriptPost = {
                    description: description.slice(0, 200),
                    lines,
                };
                if (typeof options.date === 'string' && options.date) entry.date = options.date;
                if (typeof options.status === 'string' && options.status) entry.status = options.status;
                this.posts.push(entry);
                env.post(entry);
                return null;
            }
            case 'log': {
                const message = args.map((value) => this.stringify(value)).join(' ');
                if (this.logs.length < 200) this.logs.push(message.slice(0, MAX_LOG_LENGTH));
                env.log(message.slice(0, MAX_LOG_LENGTH));
                return null;
            }
            case 'len': {
                const value = args[0];
                if (typeof value === 'string' || Array.isArray(value)) return value.length;
                if (isPlainObject(value)) return Object.keys(value).length;
                throw new FinError('len() needs a string, list or record', line);
            }
            case 'min':
                return Math.min(...args.map((value) => Number(value)));
            case 'max':
                return Math.max(...args.map((value) => Number(value)));
            case 'abs':
                return Math.abs(Number(args[0]));
            case 'round': {
                const digits = args.length > 1 ? Number(args[1]) : 0;
                const factor = 10 ** digits;
                return Math.round(Number(args[0]) * factor) / factor;
            }
            case 'number': {
                const value = Number(args[0]);
                return Number.isFinite(value) ? value : 0;
            }
            case 'text':
                return this.stringify(args[0] ?? null);
            case 'assert': {
                if (!this.truthy(args[0])) {
                    throw new FinError(args.length > 1 ? this.stringify(args[1]) : 'Assertion failed', line);
                }
                return null;
            }
            case 'formatINR': {
                const paise = Math.round(Number(args[0] ?? 0));
                const negative = paise < 0;
                const absolute = Math.abs(paise);
                const rupees = Math.floor(absolute / 100);
                const rest = String(absolute % 100).padStart(2, '0');
                const digits = String(rupees);
                const last3 = digits.slice(-3);
                const head = digits.slice(0, -3);
                const grouped = head ? `${head.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
                return `${negative ? '-' : ''}₹${grouped}.${rest}`;
            }
            default:
                throw new FinError(`Unknown function "${name}"`, line);
        }
    }

    private methodValue(target: Value, name: string, args: Value[], line: number): Value {
        // The small method set that keeps recipes readable without opening a hole.
        if (typeof target === 'string') {
            switch (name) {
                case 'upper':
                    return target.toUpperCase();
                case 'lower':
                    return target.toLowerCase();
                case 'contains':
                    return target.toLowerCase().includes(String(args[0] ?? '').toLowerCase());
                case 'split':
                    return target.split(String(args[0] ?? ',')) as Value[];
            }
        }
        if (Array.isArray(target)) {
            switch (name) {
                case 'len':
                    return target.length;
            }
        }
        throw new FinError(`Unknown method ".${name}()"`, line);
    }

    private evaluate(expr: Expr, scope: Scope): Value {
        switch (expr.t) {
            case 'num':
                return expr.value;
            case 'str':
                return expr.value;
            case 'bool':
                return expr.value;
            case 'null':
                return null;
            case 'array':
                return expr.items.map((item) => this.evaluate(item, scope));
            case 'object': {
                const record: { [key: string]: Value } = {};
                for (const entry of expr.entries) {
                    record[entry.key] = this.evaluate(entry.value, scope);
                }
                return record;
            }
            case 'name': {
                const [root, ...rest] = expr.path;
                const found = lookup(scope, root);
                if (!found.ok) throw new FinError(`Unknown name "${root}"`, expr.line);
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
                        throw new FinError('List indexes must be whole numbers', expr.line);
                    }
                    if (index < 0 || index >= target.length) {
                        throw new FinError(`Index ${index} is outside the list (0..${target.length - 1})`, expr.line);
                    }
                    return target[index];
                }
                if (isPlainObject(target) && typeof index === 'string') {
                    if (index in target) return target[index];
                    throw new FinError(`No field "${index}"`, expr.line);
                }
                throw new FinError('Only lists and records can be indexed', expr.line);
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
                if (expr.op === '-') return -Number(value);
                return Number(value);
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
                            return [...left, ...right];
                        }
                        if (typeof left === 'string' || typeof right === 'string') return this.stringify(left) + this.stringify(right);
                        return Number(left) + Number(right);
                    case '-':
                        return Number(left) - Number(right);
                    case '*':
                        return Number(left) * Number(right);
                    case '/': {
                        const divisor = Number(right);
                        if (divisor === 0) throw new FinError('Division by zero', expr.line);
                        return Number(left) / divisor;
                    }
                    case '%':
                        return Number(left) % Number(right);
                    case '==':
                        return left === right;
                    case '!=':
                        return left !== right;
                    case '>':
                    case '>=':
                    case '<':
                    case '<=': {
                        if (typeof left !== typeof right || typeof left === 'object' || typeof left === 'boolean' || left === null || right === null) {
                            throw new FinError(`Cannot compare ${this.typeName(left)} with ${this.typeName(right)}`, expr.line);
                        }
                        if (expr.op === '>') return left > (right as string | number);
                        if (expr.op === '>=') return left >= (right as string | number);
                        if (expr.op === '<') return left < (right as string | number);
                        return left <= (right as string | number);
                    }
                    default:
                        throw new FinError(`Unknown operator "${expr.op}"`, expr.line);
                }
            }
        }
    }
}

function makeGlobals(env: FinScriptEnv): Scope {
    const values = new Map<string, Value>();
    values.set('accounts', env.accounts as unknown as Value);
    values.set('budgets', env.budgets as unknown as Value);
    values.set('transactions', env.transactions as unknown as Value);
    values.set('event', env.event as unknown as Value);
    values.set('vars', { ...env.vars } as unknown as Value);
    values.set('secrets', { ...env.secrets } as unknown as Value);
    return { values, parent: null };
}

/**
 * Parses and runs one finScript program. All host data comes in through `env`
 * and every write leaves through the returned logs and posts — the interpreter
 * holds no reference to the database or the file system.
 */
function stripDirective(source: string): { body: string; droppedLines: number } {
    const trimmed = source.trimStart();
    if (!trimmed.toLowerCase().startsWith(FINSCRIPT_DIRECTIVE.toLowerCase())) return { body: source, droppedLines: 0 };
    // Replace the directive with an empty line so token line numbers keep
    // matching what the editor shows (the directive is line 1).
    const without = trimmed.replace(new RegExp(`^${FINSCRIPT_DIRECTIVE}[^\\n]*`, 'i'), (match) => ' '.repeat(match.length));
    return { body: without, droppedLines: 1 };
}

export function runFinScript(source: string, env: FinScriptEnv): FinScriptResult {
    const { body } = stripDirective(source);
    let interpreter: Interpreter | null = null;
    try {
        const tokens = tokenise(body);
        const program = new Parser(tokens).parseProgram();
        interpreter = new Interpreter(env, makeGlobals(env));
        interpreter.run(program);
        return { logs: interpreter.logs, posts: interpreter.posts, error: null };
    } catch (error) {
        const message = error instanceof FinError ? `Line ${error.line}: ${error.message}` : error instanceof Error ? error.message : String(error);
        return { logs: interpreter?.logs ?? [], posts: [], error: message };
    }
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
