/**
 * Safe arithmetic for "custom formula" recurring rules. Expressions are parsed here, never
 * `eval`-ed, so a rule can only do arithmetic on the values the app supplies:
 *
 *   balance   closing balance of the rule's account, in rupees
 *   days      days the run covers (1 for a daily rule)
 *
 * Numbers, decimals, the postfix `%` (6.5% is 0.065), + - * /, parentheses and the functions
 * abs, min, max, round, floor and ceil are allowed. The result is in rupees.
 */

export class FormulaError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'FormulaError';
    }
}

export type FormulaVariables = { balance: number; days: number };

export type CompiledFormula = {
    evaluate: (variables: FormulaVariables) => number;
    usesBalance: boolean;
};

const MAX_LENGTH = 200;
const MAX_DEPTH = 24;

type Token =
    | { type: 'number'; value: number }
    | { type: 'ident'; value: string }
    | { type: 'op'; value: '+' | '-' | '*' | '/' }
    | { type: 'lparen' }
    | { type: 'rparen' }
    | { type: 'comma' }
    | { type: 'percent' };

const FUNCTIONS: Record<string, { minArgs: number; maxArgs: number; run: (args: number[]) => number }> = {
    abs: { minArgs: 1, maxArgs: 1, run: ([value]) => Math.abs(value) },
    round: { minArgs: 1, maxArgs: 1, run: ([value]) => Math.round(value) },
    floor: { minArgs: 1, maxArgs: 1, run: ([value]) => Math.floor(value) },
    ceil: { minArgs: 1, maxArgs: 1, run: ([value]) => Math.ceil(value) },
    min: { minArgs: 1, maxArgs: 8, run: (values) => Math.min(...values) },
    max: { minArgs: 1, maxArgs: 8, run: (values) => Math.max(...values) },
};

function tokenize(input: string): Token[] {
    const tokens: Token[] = [];
    let index = 0;
    while (index < input.length) {
        const char = input[index];
        if (/\s/.test(char)) {
            index += 1;
            continue;
        }
        if (/[0-9.]/.test(char)) {
            const match = /^(\d+(\.\d*)?|\.\d+)/.exec(input.slice(index));
            if (!match) throw new FormulaError(`"${char}" is not a number`);
            tokens.push({ type: 'number', value: Number(match[0]) });
            index += match[0].length;
            continue;
        }
        if (/[A-Za-z_]/.test(char)) {
            const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(input.slice(index))!;
            tokens.push({ type: 'ident', value: match[0].toLowerCase() });
            index += match[0].length;
            continue;
        }
        if (char === '+' || char === '-' || char === '*' || char === '/') {
            tokens.push({ type: 'op', value: char });
            index += 1;
            continue;
        }
        if (char === '(') {
            tokens.push({ type: 'lparen' });
            index += 1;
            continue;
        }
        if (char === ')') {
            tokens.push({ type: 'rparen' });
            index += 1;
            continue;
        }
        if (char === ',') {
            tokens.push({ type: 'comma' });
            index += 1;
            continue;
        }
        if (char === '%') {
            tokens.push({ type: 'percent' });
            index += 1;
            continue;
        }
        throw new FormulaError(`"${char}" is not allowed in a formula`);
    }
    return tokens;
}

export function compileFormula(expression: string): CompiledFormula {
    const source = typeof expression === 'string' ? expression.trim() : '';
    if (!source) throw new FormulaError('The formula is empty');
    if (source.length > MAX_LENGTH) throw new FormulaError(`The formula is longer than ${MAX_LENGTH} characters`);
    const tokens = tokenize(source);
    let cursor = 0;
    let depth = 0;
    let usesBalance = false;

    type Node = (variables: FormulaVariables) => number;

    const peek = (): Token | undefined => tokens[cursor];
    const take = (): Token => {
        const token = tokens[cursor];
        if (!token) throw new FormulaError('The formula ends too early');
        cursor += 1;
        return token;
    };
    const guard = () => {
        depth += 1;
        if (depth > MAX_DEPTH) throw new FormulaError('The formula is nested too deeply');
    };

    const parseExpression = (): Node => {
        guard();
        let left = parseTerm();
        for (;;) {
            const token = peek();
            if (token?.type !== 'op' || (token.value !== '+' && token.value !== '-')) break;
            const operator = (take() as { value: '+' | '-' }).value;
            const right = parseTerm();
            const previous = left;
            left = operator === '+' ? (variables) => previous(variables) + right(variables) : (variables) => previous(variables) - right(variables);
        }
        depth -= 1;
        return left;
    };

    const parseTerm = (): Node => {
        guard();
        let left = parseUnary();
        for (;;) {
            const token = peek();
            if (token?.type !== 'op' || (token.value !== '*' && token.value !== '/')) break;
            const operator = (take() as { value: '*' | '/' }).value;
            const right = parseUnary();
            const previous = left;
            if (operator === '*') {
                left = (variables) => previous(variables) * right(variables);
            } else {
                left = (variables) => {
                    const divisor = right(variables);
                    if (!Number.isFinite(divisor) || divisor === 0) throw new FormulaError('The formula divides by zero');
                    return previous(variables) / divisor;
                };
            }
        }
        depth -= 1;
        return left;
    };

    const parseUnary = (): Node => {
        guard();
        const token = peek();
        if (token?.type === 'op' && (token.value === '-' || token.value === '+')) {
            take();
            const operand = parseUnary();
            depth -= 1;
            return token.value === '-' ? (variables) => -operand(variables) : operand;
        }
        let node = parsePrimary();
        while (peek()?.type === 'percent') {
            take();
            const previous = node;
            node = (variables) => previous(variables) / 100;
        }
        depth -= 1;
        return node;
    };

    const parsePrimary = (): Node => {
        const token = take();
        if (token.type === 'number') {
            const value = token.value;
            return () => value;
        }
        if (token.type === 'lparen') {
            const inner = parseExpression();
            const close = take();
            if (close.type !== 'rparen') throw new FormulaError('A bracket is not closed');
            return inner;
        }
        if (token.type === 'ident') {
            if (peek()?.type === 'lparen') {
                const fn = Object.prototype.hasOwnProperty.call(FUNCTIONS, token.value) ? FUNCTIONS[token.value] : undefined;
                if (!fn) throw new FormulaError(`Unknown function "${token.value}"`);
                take();
                const args: Node[] = [];
                if (peek()?.type !== 'rparen') {
                    args.push(parseExpression());
                    while (peek()?.type === 'comma') {
                        take();
                        args.push(parseExpression());
                    }
                }
                const close = take();
                if (close.type !== 'rparen') throw new FormulaError('A function call is not closed');
                if (args.length < fn.minArgs || args.length > fn.maxArgs) {
                    throw new FormulaError(`"${token.value}" takes ${fn.minArgs === fn.maxArgs ? fn.minArgs : `${fn.minArgs}-${fn.maxArgs}`} value(s)`);
                }
                return (variables) => fn.run(args.map((arg) => arg(variables)));
            }
            if (token.value === 'balance') {
                usesBalance = true;
                return (variables) => variables.balance;
            }
            if (token.value === 'days') return (variables) => variables.days;
            throw new FormulaError(`Unknown name "${token.value}": use balance or days`);
        }
        throw new FormulaError('The formula has a value where a number was expected');
    };

    const evaluate = parseExpression();
    if (cursor !== tokens.length) throw new FormulaError('The formula has extra text at the end');
    return {
        usesBalance,
        evaluate: (variables) => {
            const value = evaluate(variables);
            if (!Number.isFinite(value)) throw new FormulaError('The formula did not produce a number');
            return value;
        },
    };
}

/** Validation hook for the route: returns a readable message, or null when the formula compiles. */
export function formulaIssue(expression: string, accountId?: number | null): string | null {
    try {
        const compiled = compileFormula(expression);
        if (compiled.usesBalance && !accountId) return 'A formula that reads balance needs the account to read it from';
        return null;
    } catch (error) {
        return error instanceof FormulaError ? error.message : 'That formula is not valid';
    }
}
