export type FinValueType =
  | 'number'
  | 'text'
  | 'boolean'
  | 'null'
  | 'list'
  | 'record'
  | 'Account'
  | 'Budget'
  | 'Transaction'
  | 'TransactionLine'
  | 'Goal'
  | 'Loan'
  | 'Card'
  | 'Investment'
  | 'RecurringRule'
  | 'SpendingRow'
  | 'ForecastRow'
  | 'NetWorth'
  | 'Event'
  | 'Vars'
  | 'Secrets'
  | `list<${string}>`
  | 'any';

export interface FieldSchema {
  name: string;
  type: FinValueType;
  description: string;
}

export interface FunctionDoc {
  name: string;
  signature: string;
  snippet: string;
  description: string;
  returns: FinValueType;
  category: 'Money' | 'Numbers' | 'Text' | 'Lists' | 'Dates' | 'Data' | 'Actions';
  example?: string;
}

export interface MethodDoc {
  name: string;
  appliesTo: 'text' | 'list' | 'recordList' | 'numberList' | 'record';
  signature: string;
  snippet: string;
  description: string;
  returns: FinValueType;
}

export interface FinScriptRuntimeContext {
  variableNames?: string[];
  secretNames?: string[];
  accountNames?: string[];
  expenseAccountNames?: string[];
  budgetNames?: string[];
  goalNames?: string[];
  loanNames?: string[];
  investmentNames?: string[];
}

export const RECORD_SCHEMAS: Record<string, FieldSchema[]> = {
  Account: [
    { name: 'name', type: 'text', description: 'Account label on the Accounts page (case-insensitive in lookups).' },
    { name: 'type', type: 'text', description: 'ASSET, LIABILITY, INCOME, EXPENSE or EQUITY.' },
    { name: 'subType', type: 'text', description: 'Bank, Cash, Card, Investments, Food, etc. Empty string when unset.' },
    { name: 'balancePaise', type: 'number', description: 'Signed balance in paise (assets/expenses positive, liabilities/income negative).' },
  ],
  Budget: [
    { name: 'name', type: 'text', description: 'Budget plan name.' },
    { name: 'period', type: 'text', description: 'WEEKLY, MONTHLY, YEARLY or CUSTOM.' },
    { name: 'spentPaise', type: 'number', description: 'Spend so far in the current period, in paise.' },
    { name: 'limitPaise', type: 'number', description: 'Plan limit for the current period, in paise.' },
    { name: 'remainingPaise', type: 'number', description: 'limitPaise minus spentPaise (negative when over budget).' },
    { name: 'percentUsed', type: 'number', description: 'spentPaise as a percentage of limitPaise (e.g. 83.4).' },
    { name: 'daysLeft', type: 'number', description: 'Days left in the current budget period.' },
    { name: 'pace', type: 'text', description: 'ON_TRACK, WATCH (ahead of calendar pace), or OVER (past 100%).' },
  ],
  Transaction: [
    { name: 'id', type: 'number', description: 'Ledger transaction id (matches event.transactionId).' },
    { name: 'date', type: 'text', description: 'Transaction date in YYYY-MM-DD format.' },
    { name: 'description', type: 'text', description: 'Transaction description (up to 200 characters).' },
    { name: 'lines', type: 'list<TransactionLine>', description: 'Balanced splits [{ account, amountPaise }].' },
  ],
  TransactionLine: [
    { name: 'account', type: 'text', description: 'Account name touched by this split line.' },
    { name: 'amountPaise', type: 'number', description: 'Signed amount in paise (debits positive, credits negative).' },
  ],
  Goal: [
    { name: 'name', type: 'text', description: 'Savings goal name.' },
    { name: 'targetPaise', type: 'number', description: 'Goal target amount in paise.' },
    { name: 'savedPaise', type: 'number', description: 'Current saved amount in paise.' },
    { name: 'remainingPaise', type: 'number', description: 'targetPaise minus savedPaise.' },
    { name: 'percentComplete', type: 'number', description: 'Progress toward target as a percentage.' },
    { name: 'status', type: 'text', description: 'ON_TRACK, BEHIND or DONE.' },
    { name: 'targetDate', type: 'text', description: 'Target YYYY-MM-DD date or null when unset.' },
    { name: 'monthsLeft', type: 'number', description: 'Whole months left until targetDate, or null.' },
    { name: 'requiredMonthlyPaise', type: 'number', description: 'Monthly saving needed to reach target on time, or null.' },
    { name: 'account', type: 'text', description: 'Linked asset account name, or null.' },
  ],
  Loan: [
    { name: 'name', type: 'text', description: 'Loan account name.' },
    { name: 'principalPaise', type: 'number', description: 'Original amount borrowed, in paise.' },
    { name: 'outstandingPaise', type: 'number', description: 'Remaining principal owed today, in paise.' },
    { name: 'interestRate', type: 'number', description: 'Annual interest rate percentage (0 when unset).' },
    { name: 'emiPaise', type: 'number', description: 'Monthly instalment amount, in paise.' },
    { name: 'monthsRemaining', type: 'number', description: 'Estimated instalments remaining.' },
    { name: 'nextDue', type: 'text', description: 'Next due YYYY-MM-DD date, or null.' },
    { name: 'daysToDue', type: 'number', description: 'Days until nextDue, or null.' },
    { name: 'progressPercent', type: 'number', description: 'Percentage of principal repaid so far.' },
  ],
  Card: [
    { name: 'name', type: 'text', description: 'Credit card account name.' },
    { name: 'outstandingPaise', type: 'number', description: 'Unpaid spend on the card, in paise.' },
    { name: 'creditLimitPaise', type: 'number', description: 'Card credit limit, in paise.' },
    { name: 'availablePaise', type: 'number', description: 'Limit minus outstanding, in paise.' },
    { name: 'utilisationPercent', type: 'number', description: 'Outstanding balance as a percentage of credit limit.' },
    { name: 'minimumDuePaise', type: 'number', description: 'Minimum payment due for this cycle, in paise.' },
    { name: 'nextDue', type: 'text', description: 'Next due YYYY-MM-DD date, or null.' },
    { name: 'daysToDue', type: 'number', description: 'Days until nextDue, or null.' },
  ],
  Investment: [
    { name: 'name', type: 'text', description: 'Investment holding name.' },
    { name: 'symbol', type: 'text', description: 'Ticker symbol, or empty string when unset.' },
    { name: 'units', type: 'number', description: 'Units held.' },
    { name: 'investedPaise', type: 'number', description: 'Total cost basis in paise.' },
    { name: 'valuePaise', type: 'number', description: 'Current market value in paise.' },
    { name: 'gainPaise', type: 'number', description: 'Unrealized gain or loss (valuePaise - investedPaise).' },
    { name: 'gainPercent', type: 'number', description: 'Gain as a percentage of cost.' },
    { name: 'weightPercent', type: 'number', description: 'Weight inside total portfolio value.' },
  ],
  RecurringRule: [
    { name: 'name', type: 'text', description: 'Recurring rule name.' },
    { name: 'amountPaise', type: 'number', description: 'Signed first line amount in paise.' },
    { name: 'frequency', type: 'text', description: 'DAILY, WEEKLY, MONTHLY or YEARLY.' },
    { name: 'nextDate', type: 'text', description: 'Next scheduled run date (YYYY-MM-DD).' },
    { name: 'account', type: 'text', description: 'Primary account name from the rule template, or null.' },
    { name: 'active', type: 'boolean', description: 'true when the rule is active.' },
  ],
  SpendingRow: [
    { name: 'name', type: 'text', description: 'Expense account name.' },
    { name: 'amountPaise', type: 'number', description: 'Total spend in the window, in paise.' },
    { name: 'share', type: 'number', description: 'Percentage share of total spending in the window.' },
  ],
  ForecastRow: [
    { name: 'date', type: 'text', description: 'Forecast date (YYYY-MM-DD).' },
    { name: 'inflowPaise', type: 'number', description: 'Scheduled income on this day, in paise.' },
    { name: 'outflowPaise', type: 'number', description: 'Scheduled expenses on this day, in paise.' },
    { name: 'balancePaise', type: 'number', description: 'Projected total asset balance after this day.' },
  ],
  NetWorth: [
    { name: 'assetsPaise', type: 'number', description: 'Total asset balances in paise.' },
    { name: 'liabilitiesPaise', type: 'number', description: 'Total liabilities as a positive number in paise.' },
    { name: 'netWorthPaise', type: 'number', description: 'assetsPaise minus liabilitiesPaise.' },
  ],
  Event: [
    { name: 'type', type: 'text', description: 'MANUAL, or transaction.created / transaction.updated / transaction.voided / transaction.restored / transaction.completed / account.changed / budget.changed.' },
    { name: 'transactionId', type: 'number', description: 'Transaction id that triggered this run (absent on manual/schedule runs).' },
    { name: 'transaction', type: 'Transaction', description: 'Full triggering Transaction record { id, date, description, lines }, or null on non-transaction runs.' },
  ],
};

export interface GlobalModuleDoc {
  name: string;
  type: FinValueType;
  description: string;
}

export const GLOBAL_MODULES: GlobalModuleDoc[] = [
  { name: 'accounts', type: 'list<Account>', description: 'Every account in chart order. Attributes: name, type, subType, balancePaise.' },
  { name: 'budgets', type: 'list<Budget>', description: 'Active budget plans today. Attributes: name, period, spentPaise, limitPaise, remainingPaise, percentUsed, daysLeft, pace.' },
  { name: 'transactions', type: 'list<Transaction>', description: 'Last 90 days of completed transactions (up to 500 rows). Attributes: id, date, description, lines.' },
  { name: 'goals', type: 'list<Goal>', description: 'Every savings goal. Attributes: name, targetPaise, savedPaise, remainingPaise, percentComplete, status, targetDate, monthsLeft, requiredMonthlyPaise, account.' },
  { name: 'loans', type: 'list<Loan>', description: 'Every loan with EMI and due date. Attributes: name, principalPaise, outstandingPaise, interestRate, emiPaise, monthsRemaining, nextDue, daysToDue, progressPercent.' },
  { name: 'cards', type: 'list<Card>', description: 'Credit card accounts. Attributes: name, outstandingPaise, creditLimitPaise, availablePaise, utilisationPercent, minimumDuePaise, nextDue, daysToDue.' },
  { name: 'investments', type: 'list<Investment>', description: 'Portfolio holdings. Attributes: name, symbol, units, investedPaise, valuePaise, gainPaise, gainPercent, weightPercent.' },
  { name: 'recurring', type: 'list<RecurringRule>', description: 'Recurring rules. Attributes: name, amountPaise, frequency, nextDate, account, active.' },
  { name: 'vars', type: 'Vars', description: 'Variables configured in this automation (text or numbers). Read with vars.<name>.' },
  { name: 'secrets', type: 'Secrets', description: 'Encrypted secrets injected at runtime. Read with secrets.<name>; never log() secrets.' },
  { name: 'event', type: 'Event', description: 'Trigger metadata for this run: event.type and optional event.transactionId.' },
];

export const FINSCRIPT_FUNCTIONS: FunctionDoc[] = [
  // Money
  { name: 'paise', signature: 'paise(rupees)', snippet: 'paise(${1:500})', description: 'Convert rupees to paise (rounded integer).', returns: 'number', category: 'Money', example: 'paise(450) -> 45000' },
  { name: 'rupees', signature: 'rupees(paise)', snippet: 'rupees(${1:amountPaise})', description: 'Convert paise to rupees for display or calculation.', returns: 'number', category: 'Money', example: 'rupees(45000) -> 450' },
  { name: 'formatINR', signature: 'formatINR(paise)', snippet: 'formatINR(${1:amountPaise})', description: 'Format paise as Indian rupee text (e.g. ₹2,500.00).', returns: 'text', category: 'Money', example: 'formatINR(250000) -> "₹2,500.00"' },
  { name: 'percent', signature: 'percent(part, whole)', snippet: 'percent(${1:part}, ${2:whole})', description: 'Part as percentage of whole to 1 decimal place (0 when whole is 0).', returns: 'number', category: 'Money' },

  // Numbers
  { name: 'round', signature: 'round(n, digits?)', snippet: 'round(${1:n})', description: 'Round to nearest integer or to digits decimal places.', returns: 'number', category: 'Numbers' },
  { name: 'floor', signature: 'floor(n)', snippet: 'floor(${1:n})', description: 'Round down to integer.', returns: 'number', category: 'Numbers' },
  { name: 'ceil', signature: 'ceil(n)', snippet: 'ceil(${1:n})', description: 'Round up to integer.', returns: 'number', category: 'Numbers' },
  { name: 'abs', signature: 'abs(n)', snippet: 'abs(${1:n})', description: 'Absolute value of n.', returns: 'number', category: 'Numbers' },
  { name: 'clamp', signature: 'clamp(n, low, high)', snippet: 'clamp(${1:n}, ${2:0}, ${3:100})', description: 'Clamp n inside [low, high].', returns: 'number', category: 'Numbers' },
  { name: 'min', signature: 'min(a, b, ...)', snippet: 'min(${1:a}, ${2:b})', description: 'Minimum of numbers or a numeric list.', returns: 'number', category: 'Numbers' },
  { name: 'max', signature: 'max(a, b, ...)', snippet: 'max(${1:a}, ${2:b})', description: 'Maximum of numbers or a numeric list.', returns: 'number', category: 'Numbers' },
  { name: 'number', signature: 'number(value)', snippet: 'number(${1:vars.amount})', description: 'Parse text or boolean into a number (0 if non-numeric).', returns: 'number', category: 'Numbers' },
  { name: 'type', signature: 'type(value)', snippet: 'type(${1:value})', description: 'Return runtime type label ("number", "string", "a list", "object", "boolean", "nothing").', returns: 'text', category: 'Numbers' },
  { name: 'isEmpty', signature: 'isEmpty(value)', snippet: 'isEmpty(${1:value})', description: 'True when text or list is empty.', returns: 'boolean', category: 'Numbers' },
  { name: 'isNull', signature: 'isNull(value)', snippet: 'isNull(${1:value})', description: 'True when value is null.', returns: 'boolean', category: 'Numbers' },

  // Text
  { name: 'text', signature: 'text(value)', snippet: 'text(${1:value})', description: 'Convert any value to text.', returns: 'text', category: 'Text' },
  { name: 'upper', signature: 'upper(s)', snippet: 'upper(${1:s})', description: 'Uppercase text.', returns: 'text', category: 'Text' },
  { name: 'lower', signature: 'lower(s)', snippet: 'lower(${1:s})', description: 'Lowercase text.', returns: 'text', category: 'Text' },
  { name: 'trim', signature: 'trim(s)', snippet: 'trim(${1:s})', description: 'Trim whitespace around text.', returns: 'text', category: 'Text' },
  { name: 'split', signature: 'split(s, sep?)', snippet: 'split(${1:s}, "${2:,}")', description: 'Split text into a list.', returns: 'list', category: 'Text' },
  { name: 'join', signature: 'join(list, sep?)', snippet: 'join(${1:list}, "${2:, }")', description: 'Join list items into text (default ", ").', returns: 'text', category: 'Text' },
  { name: 'replace', signature: 'replace(s, find, with)', snippet: 'replace(${1:s}, "${2:find}", "${3:with}")', description: 'Replace every occurrence in text.', returns: 'text', category: 'Text' },
  { name: 'startsWith', signature: 'startsWith(s, prefix)', snippet: 'startsWith(${1:s}, "${2:prefix}")', description: 'Case-insensitive prefix check.', returns: 'boolean', category: 'Text' },
  { name: 'endsWith', signature: 'endsWith(s, suffix)', snippet: 'endsWith(${1:s}, "${2:suffix}")', description: 'Case-insensitive suffix check.', returns: 'boolean', category: 'Text' },
  { name: 'contains', signature: 'contains(target, item)', snippet: 'contains(${1:target}, "${2:item}")', description: 'Case-insensitive substring check on text, or exact membership on list.', returns: 'boolean', category: 'Text' },
  { name: 'slice', signature: 'slice(target, from, to?)', snippet: 'slice(${1:target}, ${2:0}, ${3:5})', description: 'Slice text or list from index (supports negative start).', returns: 'any', category: 'Text' },
  { name: 'len', signature: 'len(target)', snippet: 'len(${1:accounts})', description: 'Length of text, list or record keys.', returns: 'number', category: 'Text' },

  // Lists
  { name: 'count', signature: 'count(list)', snippet: 'count(${1:accounts})', description: 'Number of elements in list.', returns: 'number', category: 'Lists' },
  { name: 'sum', signature: 'sum(list)', snippet: 'sum(${1:amounts})', description: 'Sum a list of numbers.', returns: 'number', category: 'Lists' },
  { name: 'avg', signature: 'avg(list)', snippet: 'avg(${1:amounts})', description: 'Average of a list of numbers.', returns: 'number', category: 'Lists' },
  { name: 'sumBy', signature: 'sumBy(list, field)', snippet: 'sumBy(${1:accounts}, "${2:balancePaise}")', description: 'Sum one numeric field across a list of records.', returns: 'number', category: 'Lists' },
  { name: 'avgBy', signature: 'avgBy(list, field)', snippet: 'avgBy(${1:cards}, "${2:utilisationPercent}")', description: 'Average one numeric field across a list of records.', returns: 'number', category: 'Lists' },
  { name: 'sort', signature: 'sort(list)', snippet: 'sort(${1:items})', description: 'Sort numbers or strings ascending.', returns: 'list', category: 'Lists' },
  { name: 'sortBy', signature: 'sortBy(list, field)', snippet: 'sortBy(${1:accounts}, "${2:balancePaise}")', description: 'Sort records by a field ascending.', returns: 'list', category: 'Lists' },
  { name: 'reverse', signature: 'reverse(list)', snippet: 'reverse(${1:items})', description: 'Reverse order of list items.', returns: 'list', category: 'Lists' },
  { name: 'unique', signature: 'unique(list, field?)', snippet: 'unique(${1:items})', description: 'Deduplicate values, or deduplicate records by field.', returns: 'list', category: 'Lists' },
  { name: 'where', signature: 'where(list, field, value)', snippet: 'where(${1:accounts}, "${2:type}", "${3:ASSET}")', description: 'Filter records where field == value.', returns: 'list', category: 'Lists' },
  { name: 'map', signature: 'map(list, field)', snippet: 'map(${1:accounts}, "${2:name}")', description: 'Extract one field from each record into a list.', returns: 'list', category: 'Lists' },
  { name: 'first', signature: 'first(list)', snippet: 'first(${1:accounts})', description: 'First element of list (errors if empty).', returns: 'any', category: 'Lists' },
  { name: 'last', signature: 'last(list)', snippet: 'last(${1:accounts})', description: 'Last element of list (errors if empty).', returns: 'any', category: 'Lists' },
  { name: 'indexOf', signature: 'indexOf(list, value)', snippet: 'indexOf(${1:items}, ${2:value})', description: 'Zero-based index in list (-1 if absent).', returns: 'number', category: 'Lists' },
  { name: 'range', signature: 'range(from, to, step?)', snippet: 'range(${1:0}, ${2:10})', description: 'List of numbers from..to-1.', returns: 'list', category: 'Lists' },
  { name: 'keys', signature: 'keys(record)', snippet: 'keys(${1:record})', description: 'List field names of a record.', returns: 'list', category: 'Lists' },
  { name: 'values', signature: 'values(record)', snippet: 'values(${1:record})', description: 'List field values of a record.', returns: 'list', category: 'Lists' },

  // Dates
  { name: 'today', signature: 'today()', snippet: 'today()', description: 'Run date as YYYY-MM-DD in account timezone.', returns: 'text', category: 'Dates' },
  { name: 'date', signature: 'date(text)', snippet: 'date("${1:2026-12-06}")', description: 'Validate strict YYYY-MM-DD text.', returns: 'text', category: 'Dates' },
  { name: 'addDays', signature: 'addDays(date, days)', snippet: 'addDays(${1:today()}, ${2:7})', description: 'Add/subtract days from YYYY-MM-DD.', returns: 'text', category: 'Dates' },
  { name: 'addMonths', signature: 'addMonths(date, months)', snippet: 'addMonths(${1:today()}, ${2:1})', description: 'Add/subtract months (clamped to end of month).', returns: 'text', category: 'Dates' },
  { name: 'daysBetween', signature: 'daysBetween(from, to)', snippet: 'daysBetween(${1:from}, ${2:to})', description: 'Whole days between two YYYY-MM-DD dates.', returns: 'number', category: 'Dates' },
  { name: 'startOfMonth', signature: 'startOfMonth(date)', snippet: 'startOfMonth(${1:today()})', description: 'First day (YYYY-MM-01) of that month.', returns: 'text', category: 'Dates' },
  { name: 'endOfMonth', signature: 'endOfMonth(date)', snippet: 'endOfMonth(${1:today()})', description: 'Last day of that month.', returns: 'text', category: 'Dates' },
  { name: 'dayOfMonth', signature: 'dayOfMonth(date)', snippet: 'dayOfMonth(${1:today()})', description: 'Day of month (1..31).', returns: 'number', category: 'Dates' },
  { name: 'monthOf', signature: 'monthOf(date)', snippet: 'monthOf(${1:today()})', description: 'Month number (1..12).', returns: 'number', category: 'Dates' },
  { name: 'yearOf', signature: 'yearOf(date)', snippet: 'yearOf(${1:today()})', description: 'Four-digit year.', returns: 'number', category: 'Dates' },
  { name: 'monthName', signature: 'monthName(monthNum)', snippet: 'monthName(${1:monthOf(today())})', description: 'Month name (e.g. "December").', returns: 'text', category: 'Dates' },
  { name: 'dayName', signature: 'dayName(date)', snippet: 'dayName(${1:today()})', description: 'Weekday name (e.g. "Sunday").', returns: 'text', category: 'Dates' },

  // Data lookups & derived
  { name: 'account', signature: 'account(name)', snippet: 'account("${1:HDFC Savings}")', description: 'Fetch one Account record by exact name (case-insensitive).', returns: 'Account', category: 'Data' },
  { name: 'hasAccount', signature: 'hasAccount(name)', snippet: 'hasAccount("${1:HDFC Savings}")', description: 'True when an account with this name exists.', returns: 'boolean', category: 'Data' },
  { name: 'balance', signature: 'balance(accountName)', snippet: 'balance("${1:HDFC Savings}")', description: 'Current signed balance in paise for the named account.', returns: 'number', category: 'Data' },
  { name: 'budget', signature: 'budget(name)', snippet: 'budget("${1:Monthly essentials}")', description: 'Fetch one Budget record by exact plan name.', returns: 'Budget', category: 'Data' },
  { name: 'goal', signature: 'goal(name)', snippet: 'goal("${1:Emergency fund}")', description: 'Fetch one Goal record by exact goal name.', returns: 'Goal', category: 'Data' },
  { name: 'loan', signature: 'loan(name)', snippet: 'loan("${1:Home loan}")', description: 'Fetch one Loan record by exact loan name.', returns: 'Loan', category: 'Data' },
  { name: 'investment', signature: 'investment(name)', snippet: 'investment("${1:Nifty 50 Index}")', description: 'Fetch one Investment holding record by name.', returns: 'Investment', category: 'Data' },
  { name: 'netWorth', signature: 'netWorth()', snippet: 'netWorth()', description: 'Snapshot NetWorth record: { assetsPaise, liabilitiesPaise, netWorthPaise }.', returns: 'NetWorth', category: 'Data' },
  { name: 'transaction', signature: 'transaction(id?)', snippet: 'transaction(${1:event.transactionId})', description: 'Fetch one Transaction record by id (defaults to event.transactionId when omitted). Returns null if absent.', returns: 'Transaction', category: 'Data' },
  { name: 'transactions', signature: 'transactions({ days?, since?, contains?, account? })', snippet: 'transactions({ days: ${1:30} })', description: 'Filter completed transactions in the 90-day snapshot (max 200 rows).', returns: 'list<Transaction>', category: 'Data' },
  { name: 'spending', signature: 'spending(days?, categories?)', snippet: 'spending(${1:30})', description: 'Expense breakdown per category with name, amountPaise and share.', returns: 'list<SpendingRow>', category: 'Data' },
  { name: 'forecast', signature: 'forecast(days?)', snippet: 'forecast(${1:30})', description: 'Projected daily cash flow from active recurring rules.', returns: 'list<ForecastRow>', category: 'Data' },

  // Actions
  {
    name: 'post',
    signature: 'post(description, lines, options?)',
    snippet: 'post("${1:Transfer}", [\n  { account: "${2:From Account}", amount: -paise(${3:1000}) },\n  { account: "${4:To Account}", amount: paise(${3:1000}) }\n], { date: today() })',
    description: 'Queue a balanced double-entry transaction. Lines use { account, amount } in paise and must sum to zero.',
    returns: 'null',
    category: 'Actions',
  },
  {
    name: 'spend',
    signature: 'spend(account, category, amount, description?)',
    snippet: 'spend("${1:HDFC Card}", "${2:Food}", paise(${3:450}), "${4:Lunch}")',
    description: 'Shortcut for money leaving an account into an expense account/category.',
    returns: 'null',
    category: 'Actions',
  },
  {
    name: 'earn',
    signature: 'earn(account, category, amount, description?)',
    snippet: 'earn("${1:HDFC Savings}", "${2:Salary}", paise(${3:50000}), "${4:Monthly salary}")',
    description: 'Shortcut for income arriving into an account from an income category.',
    returns: 'null',
    category: 'Actions',
  },
  {
    name: 'transfer',
    signature: 'transfer(fromAccount, toAccount, amount, description?)',
    snippet: 'transfer("${1:HDFC Savings}", "${2:Emergency Fund}", paise(${3:5000}), "${4:Monthly sweep}")',
    description: 'Move money in paise between two accounts.',
    returns: 'null',
    category: 'Actions',
  },
  {
    name: 'goalContribute',
    signature: 'goalContribute(goalName, amount, fromAccount?)',
    snippet: 'goalContribute("${1:Emergency fund}", paise(${2:2000}))',
    description: 'Move funds from an asset account into a savings goal linked account.',
    returns: 'null',
    category: 'Actions',
  },
  {
    name: 'notify',
    signature: 'notify(title, message)',
    snippet: 'notify("${1:Automation notice}", "${2:Completed successfully}")',
    description: 'Send a fynd.money inbox and push notification (max 20 per run).',
    returns: 'null',
    category: 'Actions',
  },
  {
    name: 'log',
    signature: 'log(...values)',
    snippet: 'log(${1:"Message"})',
    description: 'Append a line to the run console log (max 200 lines per run).',
    returns: 'null',
    category: 'Actions',
  },
  {
    name: 'assert',
    signature: 'assert(condition, message?)',
    snippet: 'assert(${1:balance("HDFC Card") <= 0}, "${2:Card balance check failed}")',
    description: 'Fail the run with message if condition is falsy.',
    returns: 'null',
    category: 'Actions',
  },
];

export const FINSCRIPT_METHODS: MethodDoc[] = [
  // List methods (generic & record lists)
  { name: 'len', appliesTo: 'list', signature: 'len()', snippet: 'len()', description: 'Count items in the list.', returns: 'number' },
  { name: 'count', appliesTo: 'list', signature: 'count()', snippet: 'count()', description: 'Count items in the list.', returns: 'number' },
  { name: 'first', appliesTo: 'list', signature: 'first()', snippet: 'first()', description: 'Return the first item (fails if empty).', returns: 'any' },
  { name: 'last', appliesTo: 'list', signature: 'last()', snippet: 'last()', description: 'Return the last item (fails if empty).', returns: 'any' },
  { name: 'where', appliesTo: 'recordList', signature: 'where("field", value)', snippet: 'where("${1:field}", ${2:"value"})', description: 'Keep only records whose field equals value exactly.', returns: 'list' },
  { name: 'map', appliesTo: 'recordList', signature: 'map("field")', snippet: 'map("${1:name}")', description: 'Pluck one field from every record into a list.', returns: 'list' },
  { name: 'sortBy', appliesTo: 'recordList', signature: 'sortBy("field")', snippet: 'sortBy("${1:amountPaise}")', description: 'Sort records ascending by field.', returns: 'list' },
  { name: 'sumBy', appliesTo: 'recordList', signature: 'sumBy("field")', snippet: 'sumBy("${1:amountPaise}")', description: 'Sum a numeric field across all records.', returns: 'number' },
  { name: 'avgBy', appliesTo: 'recordList', signature: 'avgBy("field")', snippet: 'avgBy("${1:amountPaise}")', description: 'Average a numeric field across all records.', returns: 'number' },
  { name: 'unique', appliesTo: 'recordList', signature: 'unique("field"?)', snippet: 'unique("${1:field}")', description: 'Deduplicate list items or deduplicate records by field.', returns: 'list' },
  { name: 'join', appliesTo: 'list', signature: 'join(sep?)', snippet: 'join("${1:, }")', description: 'Join items into text.', returns: 'text' },
  { name: 'slice', appliesTo: 'list', signature: 'slice(from, to?)', snippet: 'slice(${1:0}, ${2:5})', description: 'Extract a sub-list.', returns: 'list' },
  { name: 'reverse', appliesTo: 'list', signature: 'reverse()', snippet: 'reverse()', description: 'Reverse order of items.', returns: 'list' },
  { name: 'contains', appliesTo: 'list', signature: 'contains(value)', snippet: 'contains(${1:value})', description: 'True when list contains value.', returns: 'boolean' },
  { name: 'indexOf', appliesTo: 'list', signature: 'indexOf(value)', snippet: 'indexOf(${1:value})', description: 'Zero-based position of value (-1 if missing).', returns: 'number' },
  { name: 'sum', appliesTo: 'numberList', signature: 'sum()', snippet: 'sum()', description: 'Sum a list of numbers.', returns: 'number' },
  { name: 'avg', appliesTo: 'numberList', signature: 'avg()', snippet: 'avg()', description: 'Average a list of numbers.', returns: 'number' },
  { name: 'sort', appliesTo: 'numberList', signature: 'sort()', snippet: 'sort()', description: 'Sort scalar values ascending.', returns: 'list' },

  // Text methods
  { name: 'upper', appliesTo: 'text', signature: 'upper()', snippet: 'upper()', description: 'Convert text to uppercase.', returns: 'text' },
  { name: 'lower', appliesTo: 'text', signature: 'lower()', snippet: 'lower()', description: 'Convert text to lowercase.', returns: 'text' },
  { name: 'trim', appliesTo: 'text', signature: 'trim()', snippet: 'trim()', description: 'Trim surrounding spaces.', returns: 'text' },
  { name: 'split', appliesTo: 'text', signature: 'split(sep?)', snippet: 'split("${1:,}")', description: 'Split text into list of parts.', returns: 'list' },
  { name: 'replace', appliesTo: 'text', signature: 'replace(find, with)', snippet: 'replace("${1:find}", "${2:with}")', description: 'Replace every occurrence in text.', returns: 'text' },
  { name: 'startsWith', appliesTo: 'text', signature: 'startsWith(prefix)', snippet: 'startsWith("${1:prefix}")', description: 'Case-insensitive startsWith check.', returns: 'boolean' },
  { name: 'endsWith', appliesTo: 'text', signature: 'endsWith(suffix)', snippet: 'endsWith("${1:suffix}")', description: 'Case-insensitive endsWith check.', returns: 'boolean' },
  { name: 'contains', appliesTo: 'text', signature: 'contains(substr)', snippet: 'contains("${1:substr}")', description: 'Case-insensitive substring check.', returns: 'boolean' },
  { name: 'slice', appliesTo: 'text', signature: 'slice(from, to?)', snippet: 'slice(${1:0}, ${2:4})', description: 'Extract substring.', returns: 'text' },
  { name: 'len', appliesTo: 'text', signature: 'len()', snippet: 'len()', description: 'Character length.', returns: 'number' },

  // Record methods
  { name: 'keys', appliesTo: 'record', signature: 'keys()', snippet: 'keys()', description: 'List field names of this record.', returns: 'list' },
  { name: 'values', appliesTo: 'record', signature: 'values()', snippet: 'values()', description: 'List field values of this record.', returns: 'list' },
  { name: 'len', appliesTo: 'record', signature: 'len()', snippet: 'len()', description: 'Number of keys in this record.', returns: 'number' },
];

export const FINSCRIPT_KEYWORDS = [
  'let',
  'const',
  'if',
  'else',
  'for',
  'in',
  'while',
  'fn',
  'end',
  'return',
  'break',
  'continue',
  'throw',
  'and',
  'or',
  'not',
  'true',
  'false',
  'null',
];

export const SNIPPET_TEMPLATES: { label: string; detail: string; insertText: string }[] = [
  {
    label: 'for ... in ... end',
    detail: 'Loop over accounts, budgets, cards, etc.',
    insertText: 'for ${1:item} in ${2:accounts}\n  log(${1:item}.${3:name})\nend',
  },
  {
    label: 'if ... else ... end',
    detail: 'Conditional branch closed with end',
    insertText: 'if ${1:condition}\n  ${2:log("yes")}\nelse\n  ${3:log("no")}\nend',
  },
  {
    label: 'fn ... end',
    detail: 'Define a reusable helper function',
    insertText: 'fn ${1:helper}(${2:x})\n  return ${2:x}\nend',
  },
];

export function extractElementType(listType: FinValueType): string | null {
  if (listType.startsWith('list<') && listType.endsWith('>')) {
    return listType.slice(5, -1);
  }
  return null;
}

export function inferExpressionType(
  rawExpr: string,
  envTypes: Record<string, FinValueType>
): FinValueType {
  const expr = rawExpr.trim();
  if (!expr) return 'any';

  if (expr === 'true' || expr === 'false') return 'boolean';
  if (expr === 'null') return 'null';
  if (/^-?\d+(\.\d+)?$/.test(expr)) return 'number';
  if ((expr.startsWith('"') && expr.endsWith('"')) || (expr.startsWith("'") && expr.endsWith("'"))) return 'text';
  if (expr.startsWith('{') && expr.endsWith('}')) return 'record';

  // Exact identifier match
  if (envTypes[expr]) return envTypes[expr];

  // Global modules fallback
  const globalDoc = GLOBAL_MODULES.find((m) => m.name === expr);
  if (globalDoc) return globalDoc.type;

  // Builtin or method call returning known type
  const simpleCall = /^([A-Za-z_]\w*)\s*\(.*\)$/.exec(expr);
  if (simpleCall) {
    const fnDoc = FINSCRIPT_FUNCTIONS.find((f) => f.name === simpleCall[1]);
    if (fnDoc) return fnDoc.returns;
  }

  // Indexing: accounts[0] or lines[0]
  const indexMatch = /^(.+?)\[[^\]]+\]$/.exec(expr);
  if (indexMatch) {
    const baseType = inferExpressionType(indexMatch[1], envTypes);
    const elem = extractElementType(baseType);
    if (elem && RECORD_SCHEMAS[elem]) return elem as FinValueType;
    return 'any';
  }

  // Method / property access chain: accounts.first(), a.lines, transactions({ days: 7 }).first()
  const dotIdx = findTopLevelLastDot(expr);
  if (dotIdx > 0) {
    const baseExpr = expr.slice(0, dotIdx);
    const tail = expr.slice(dotIdx + 1).trim();
    const baseType = inferExpressionType(baseExpr, envTypes);

    const methodCall = /^([A-Za-z_]\w*)\s*\((.*)\)$/.exec(tail);
    if (methodCall) {
      const mName = methodCall[1];
      if (mName === 'first' || mName === 'last') {
        const elem = extractElementType(baseType);
        return elem ? (elem as FinValueType) : 'any';
      }
      if (mName === 'where' || mName === 'sortBy' || mName === 'unique' || mName === 'reverse' || mName === 'slice') {
        return baseType;
      }
      if (mName === 'map') {
        const argMatch = /^["']([A-Za-z_]\w*)["']$/.exec(methodCall[2].trim());
        const elem = extractElementType(baseType);
        if (argMatch && elem && RECORD_SCHEMAS[elem]) {
          const field = RECORD_SCHEMAS[elem].find((f) => f.name === argMatch[1]);
          if (field) return `list<${field.type}>` as FinValueType;
        }
        return 'list';
      }
      const mDoc = FINSCRIPT_METHODS.find((m) => m.name === mName);
      if (mDoc) return mDoc.returns;
    } else if (/^[A-Za-z_]\w*$/.test(tail)) {
      const schema = RECORD_SCHEMAS[baseType];
      const field = schema?.find((f) => f.name === tail);
      if (field) return field.type;
    }
  }

  return 'any';
}

function findTopLevelLastDot(expr: string): number {
  let depthParen = 0;
  let depthBracket = 0;
  let inString = false;
  let quote = '';
  let lastDot = -1;

  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (inString) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) inString = false;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = true;
      quote = ch;
      continue;
    }
    if (ch === '(') depthParen++;
    else if (ch === ')') depthParen = Math.max(0, depthParen - 1);
    else if (ch === '[') depthBracket++;
    else if (ch === ']') depthBracket = Math.max(0, depthBracket - 1);
    else if (ch === '.' && depthParen === 0 && depthBracket === 0) {
      lastDot = i;
    }
  }
  return lastDot;
}

/**
 * Infers variable and loop-binding types visible at `cursorLine` (1-based)
 * so typing `for a in accounts` -> `a.` or `let card = cards[0]` -> `card.`
 * gives full attribute autocompletion.
 */
export function inferVariableTypesAtLine(source: string, cursorLine: number): Record<string, FinValueType> {
  const types: Record<string, FinValueType> = {};
  for (const mod of GLOBAL_MODULES) {
    types[mod.name] = mod.type;
  }

  const lines = source.split('\n');
  const limit = Math.min(cursorLine, lines.length);
  const blockStack: { kind: string; loopVar?: string }[] = [];

  for (let i = 0; i < limit; i++) {
    const raw = lines[i].replace(/\/\/.*$/, '').trim();
    if (!raw || raw.startsWith('#')) continue;

    if (/^end\b/.test(raw)) {
      const popped = blockStack.pop();
      if (popped?.loopVar && i < cursorLine - 1) {
        delete types[popped.loopVar];
      }
      continue;
    }

    const forMatch = /^for\s+([A-Za-z_]\w*)\s+in\s+(.+)$/.exec(raw);
    if (forMatch) {
      const varName = forMatch[1];
      const iterType = inferExpressionType(forMatch[2], types);
      const elem = extractElementType(iterType);
      types[varName] = (elem as FinValueType) ?? 'any';
      blockStack.push({ kind: 'for', loopVar: varName });
      continue;
    }

    if (/^(if|while)\b/.test(raw)) {
      blockStack.push({ kind: raw.split(/\s+/)[0] });
      continue;
    }

    const fnMatch = /^fn\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/.exec(raw);
    if (fnMatch) {
      blockStack.push({ kind: 'fn' });
      const params = fnMatch[2].split(',').map((s) => s.trim()).filter(Boolean);
      for (const p of params) types[p] = 'any';
      continue;
    }

    const assignMatch = /^(?:(?:let|const)\s+)?([A-Za-z_]\w*)\s*=\s*(.+)$/.exec(raw);
    if (assignMatch) {
      const varName = assignMatch[1];
      const inferred = inferExpressionType(assignMatch[2], types);
      types[varName] = inferred;
    }
  }

  return types;
}

export interface CompletionCandidate {
  label: string;
  insertText: string;
  isSnippet?: boolean;
  detail: string;
  documentation: string;
  kind: 'field' | 'method' | 'function' | 'variable' | 'module' | 'keyword' | 'snippet' | 'value';
  sortPrefix?: string;
  replaceDotPrefix?: boolean;
}

/**
 * Computes context-aware completions for `textBeforeCursor` on `cursorLine`.
 * Handles:
 * 1) `expr.` -> record attributes, `[0].attr` shortcuts on record lists, vars/secrets keys, or type methods
 * 2) `listExpr.where("`, `.map("`, `.sortBy("`, `.sumBy("`, `.avgBy("`, `.unique("` -> record field names
 * 3) `balance("`, `account("`, `spend("`, `budget("`, `goal("`, `{ account: "` -> user ledger names
 * 4) Top-level identifier / function / keyword / snippet completions
 */
export function getCompletionsAtPosition(
  source: string,
  cursorLine: number,
  lineTextBeforeCursor: string,
  ctx: FinScriptRuntimeContext = {}
): CompletionCandidate[] {
  const envTypes = inferVariableTypesAtLine(source, cursorLine);

  // 1. Inside record-field string argument: accounts.where("  OR map(accounts, "
  const methodFieldMatch = /([A-Za-z_]\w*(?:\([^()]*\)|\[[^\]]*\])*)\.(?:where|map|sortBy|sumBy|avgBy|unique)\(\s*["']([^"']*)$/.exec(
    lineTextBeforeCursor
  );
  const funcFieldMatch = /\b(?:where|map|sortBy|sumBy|avgBy|unique)\(\s*([A-Za-z_]\w*(?:\([^()]*\)|\[[^\]]*\])*)\s*,\s*["']([^"']*)$/.exec(
    lineTextBeforeCursor
  );
  const fieldTargetExpr = methodFieldMatch?.[1] ?? funcFieldMatch?.[1];
  if (fieldTargetExpr) {
    const targetType = inferExpressionType(fieldTargetExpr, envTypes);
    const elem = extractElementType(targetType) ?? targetType;
    const fields = RECORD_SCHEMAS[elem];
    if (fields) {
      return fields.map((f, idx) => ({
        label: f.name,
        insertText: f.name,
        detail: `${elem}.${f.name}: ${f.type}`,
        documentation: f.description,
        kind: 'field',
        sortPrefix: `0_${String(idx).padStart(2, '0')}`,
      }));
    }
  }

  // 2. Inside string literal for account / budget / goal / loan / investment lookup
  const accountCallMatch = /\b(?:account|hasAccount|balance|spend|earn|transfer)\(\s*(?:[^)]*,\s*)?["']([^"']*)$/.exec(
    lineTextBeforeCursor
  );
  const accountPropMatch = /\baccount\s*:\s*["']([^"']*)$/.exec(lineTextBeforeCursor);
  if ((accountCallMatch || accountPropMatch) && ctx.accountNames?.length) {
    return ctx.accountNames.map((name, idx) => ({
      label: name,
      insertText: name,
      detail: 'Ledger account',
      documentation: `Account "${name}" from your Accounts list.`,
      kind: 'value',
      sortPrefix: `0_${String(idx).padStart(3, '0')}`,
    }));
  }

  const budgetCallMatch = /\bbudget\(\s*["']([^"']*)$/.exec(lineTextBeforeCursor);
  if (budgetCallMatch && ctx.budgetNames?.length) {
    return ctx.budgetNames.map((name, idx) => ({
      label: name,
      insertText: name,
      detail: 'Budget plan',
      documentation: `Budget plan "${name}".`,
      kind: 'value',
      sortPrefix: `0_${String(idx).padStart(3, '0')}`,
    }));
  }

  const goalCallMatch = /\b(?:goal|goalContribute)\(\s*["']([^"']*)$/.exec(lineTextBeforeCursor);
  if (goalCallMatch && ctx.goalNames?.length) {
    return ctx.goalNames.map((name, idx) => ({
      label: name,
      insertText: name,
      detail: 'Savings goal',
      documentation: `Savings goal "${name}".`,
      kind: 'value',
      sortPrefix: `0_${String(idx).padStart(3, '0')}`,
    }));
  }

  const loanCallMatch = /\bloan\(\s*["']([^"']*)$/.exec(lineTextBeforeCursor);
  if (loanCallMatch && ctx.loanNames?.length) {
    return ctx.loanNames.map((name, idx) => ({
      label: name,
      insertText: name,
      detail: 'Loan account',
      documentation: `Loan "${name}".`,
      kind: 'value',
      sortPrefix: `0_${String(idx).padStart(3, '0')}`,
    }));
  }

  const invCallMatch = /\binvestment\(\s*["']([^"']*)$/.exec(lineTextBeforeCursor);
  if (invCallMatch && ctx.investmentNames?.length) {
    return ctx.investmentNames.map((name, idx) => ({
      label: name,
      insertText: name,
      detail: 'Investment holding',
      documentation: `Holding "${name}".`,
      kind: 'value',
      sortPrefix: `0_${String(idx).padStart(3, '0')}`,
    }));
  }

  // 3. Dot completion: `targetExpr.partial`
  const dotMatch = /([A-Za-z_]\w*(?:\([^()]*\)|\[[^\]]*\])*(?:\.[A-Za-z_]\w*(?:\([^()]*\)|\[[^\]]*\])*)*)\.([A-Za-z_]\w*)?$/.exec(
    lineTextBeforeCursor
  );
  if (dotMatch) {
    const baseExpr = dotMatch[1];
    const baseType = inferExpressionType(baseExpr, envTypes);
    const items: CompletionCandidate[] = [];

    if (baseType === 'Vars') {
      const names = ctx.variableNames?.length ? ctx.variableNames : ['amountPaise', 'keepPaise'];
      names.forEach((v, idx) => {
        items.push({
          label: v,
          insertText: v,
          detail: 'vars.' + v,
          documentation: ctx.variableNames?.includes(v)
            ? `Defined automation variable "${v}".`
            : `Example variable "${v}". Add variables below the editor.`,
          kind: 'variable',
          sortPrefix: `0_${String(idx).padStart(2, '0')}`,
        });
      });
      return items;
    }

    if (baseType === 'Secrets') {
      const names = ctx.secretNames?.length ? ctx.secretNames : ['API_KEY'];
      names.forEach((s, idx) => {
        items.push({
          label: s,
          insertText: s,
          detail: 'secrets.' + s + ' (encrypted)',
          documentation: `Encrypted secret "${s}" injected at runtime. Never log() secrets.`,
          kind: 'variable',
          sortPrefix: `0_${String(idx).padStart(2, '0')}`,
        });
      });
      return items;
    }

    // Direct record fields: `a.balancePaise`, `accounts[0].name`, `netWorth().netWorthPaise`, `event.type`
    const recordFields = RECORD_SCHEMAS[baseType];
    if (recordFields) {
      recordFields.forEach((f, idx) => {
        items.push({
          label: f.name,
          insertText: f.name,
          detail: `${baseType}.${f.name}: ${f.type}`,
          documentation: f.description,
          kind: 'field',
          sortPrefix: `0_${String(idx).padStart(2, '0')}`,
        });
      });
      for (const m of FINSCRIPT_METHODS.filter((m) => m.appliesTo === 'record')) {
        items.push({
          label: m.signature,
          insertText: m.snippet,
          isSnippet: true,
          detail: `method · returns ${m.returns}`,
          documentation: m.description,
          kind: 'method',
          sortPrefix: `2_${m.name}`,
        });
      }
      return items;
    }

    // List of records (e.g. `accounts.`, `budgets.`, `cards.`): show list methods + direct `[0].attr` attribute hints!
    const elemType = extractElementType(baseType);
    if (elemType && RECORD_SCHEMAS[elemType]) {
      const elemFields = RECORD_SCHEMAS[elemType];
      // Show record attributes clearly with [0].attr replacement so `accounts.` immediately typehints Account attributes
      elemFields.forEach((f, idx) => {
        items.push({
          label: `[0].${f.name}`,
          insertText: `[0].${f.name}`,
          detail: `${elemType}.${f.name}: ${f.type} (first item attribute)`,
          documentation: `${f.description}\n\nTip: Loop with \`for x in ${baseExpr}\` and read \`x.${f.name}\`, or use \`${baseExpr}.map("${f.name}")\`.`,
          kind: 'field',
          sortPrefix: `1_${String(idx).padStart(2, '0')}`,
          replaceDotPrefix: true,
        });
      });

      const listMethods = FINSCRIPT_METHODS.filter((m) => m.appliesTo === 'list' || m.appliesTo === 'recordList');
      listMethods.forEach((m, idx) => {
        items.push({
          label: `${m.name}()`,
          insertText: m.snippet,
          isSnippet: true,
          detail: `${m.signature} -> ${m.returns}`,
          documentation: `${m.description}\n\n${elemType} fields: ${elemFields.map((f) => f.name).join(', ')}`,
          kind: 'method',
          sortPrefix: `0_${String(idx).padStart(2, '0')}`,
        });
      });
      return items;
    }

    // Generic list / number list methods
    if (baseType === 'list' || baseType.startsWith('list<')) {
      const isNumberList = baseType === 'list<number>';
      const listMethods = FINSCRIPT_METHODS.filter(
        (m) => m.appliesTo === 'list' || (isNumberList && m.appliesTo === 'numberList')
      );
      return listMethods.map((m, idx) => ({
        label: `${m.name}()`,
        insertText: m.snippet,
        isSnippet: true,
        detail: `${m.signature} -> ${m.returns}`,
        documentation: m.description,
        kind: 'method',
        sortPrefix: `0_${String(idx).padStart(2, '0')}`,
      }));
    }

    // Text methods
    if (baseType === 'text') {
      return FINSCRIPT_METHODS.filter((m) => m.appliesTo === 'text').map((m, idx) => ({
        label: `${m.name}()`,
        insertText: m.snippet,
        isSnippet: true,
        detail: `${m.signature} -> ${m.returns}`,
        documentation: m.description,
        kind: 'method',
        sortPrefix: `0_${String(idx).padStart(2, '0')}`,
      }));
    }

    return [];
  }

  // 4. General top-level completions (modules, local variables, functions, keywords, snippets)
  const items: CompletionCandidate[] = [];

  for (const mod of GLOBAL_MODULES) {
    items.push({
      label: mod.name,
      insertText: mod.name,
      detail: mod.type,
      documentation: mod.description,
      kind: 'module',
      sortPrefix: `0_${mod.name}`,
    });
  }

  for (const [varName, varType] of Object.entries(envTypes)) {
    if (GLOBAL_MODULES.some((m) => m.name === varName)) continue;
    items.push({
      label: varName,
      insertText: varName,
      detail: `local · ${varType}`,
      documentation: `Inferred type: ${varType}`,
      kind: 'variable',
      sortPrefix: `1_${varName}`,
    });
  }

  for (const fn of FINSCRIPT_FUNCTIONS) {
    items.push({
      label: fn.name,
      insertText: fn.snippet,
      isSnippet: true,
      detail: `${fn.signature} -> ${fn.returns}`,
      documentation: fn.example ? `${fn.description}\n\nExample: ${fn.example}` : fn.description,
      kind: 'function',
      sortPrefix: `2_${fn.name}`,
    });
  }

  for (const snip of SNIPPET_TEMPLATES) {
    items.push({
      label: snip.label,
      insertText: snip.insertText,
      isSnippet: true,
      detail: snip.detail,
      documentation: snip.insertText,
      kind: 'snippet',
      sortPrefix: `3_${snip.label}`,
    });
  }

  for (const kw of FINSCRIPT_KEYWORDS) {
    items.push({
      label: kw,
      insertText: kw,
      detail: 'keyword',
      documentation: `finScript keyword \`${kw}\``,
      kind: 'keyword',
      sortPrefix: `4_${kw}`,
    });
  }

  return items;
}

export function getHoverInfo(source: string, lineNumber: number, lineText: string, column: number): {
  title: string;
  body: string;
} | null {
  const before = lineText.slice(0, column - 1);
  const after = lineText.slice(column - 1);
  const leftWord = /([A-Za-z_]\w*)$/.exec(before)?.[1] ?? '';
  const rightWord = /^([A-Za-z_]\w*)/.exec(after)?.[1] ?? '';
  const word = `${leftWord}${rightWord}`;
  if (!word) return null;

  const envTypes = inferVariableTypesAtLine(source, lineNumber);

  // Dotted field hover: e.g. `a.balancePaise`
  const prefixBeforeWord = before.slice(0, before.length - leftWord.length);
  const dotted = /([A-Za-z_]\w*(?:\([^()]*\)|\[[^\]]*\])*)\.$/.exec(prefixBeforeWord);
  if (dotted) {
    const baseType = inferExpressionType(dotted[1], envTypes);
    const field = RECORD_SCHEMAS[baseType]?.find((f) => f.name === word);
    if (field) {
      return {
        title: `${baseType}.${field.name}: ${field.type}`,
        body: field.description,
      };
    }
    const method = FINSCRIPT_METHODS.find((m) => m.name === word);
    if (method) {
      return {
        title: `${method.signature} -> ${method.returns}`,
        body: method.description,
      };
    }
  }

  const mod = GLOBAL_MODULES.find((m) => m.name === word);
  if (mod) {
    const elem = extractElementType(mod.type);
    const fields = elem && RECORD_SCHEMAS[elem];
    const schemaLines = fields
      ? '\n\n**Attributes:** ' + fields.map((f) => `\`${f.name}\` (${f.type})`).join(', ')
      : '';
    return {
      title: `${mod.name}: ${mod.type}`,
      body: `${mod.description}${schemaLines}`,
    };
  }

  const fn = FINSCRIPT_FUNCTIONS.find((f) => f.name === word);
  if (fn) {
    return {
      title: `${fn.signature} -> ${fn.returns}`,
      body: fn.example ? `${fn.description}\n\nExample: \`${fn.example}\`` : fn.description,
    };
  }

  if (envTypes[word] && envTypes[word] !== 'any') {
    const type = envTypes[word];
    const fields = RECORD_SCHEMAS[type];
    const attrNote = fields
      ? '\n\n**Attributes:** ' + fields.map((f) => `\`${f.name}\` (${f.type})`).join(', ')
      : '';
    return {
      title: `${word}: ${type}`,
      body: `Inferred variable type in this scope.${attrNote}`,
    };
  }

  return null;
}

export interface DiagnosticMarker {
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
  message: string;
  severity: 'error' | 'warning';
}

/**
 * Fast client-side structural + type diagnostic check mirroring finscript.ts rules
 * so users see instant red/amber squiggles before running or saving.
 */
export function validateFinScriptDraft(source: string): DiagnosticMarker[] {
  const markers: DiagnosticMarker[] = [];
  const lines = source.split('\n');
  if (!source.trim()) return markers;

  // Rule 1: #finScript directive on first non-empty line
  const firstNonBlankIdx = lines.findIndex((l) => l.trim().length > 0);
  if (firstNonBlankIdx >= 0 && !lines[firstNonBlankIdx].trim().toLowerCase().startsWith('#finscript')) {
    markers.push({
      startLineNumber: 1,
      startColumn: 1,
      endLineNumber: 1,
      endColumn: Math.max(2, lines[0].length + 1),
      message: 'Start the script with #finScript on the first line.',
      severity: 'error',
    });
  }

  const blockStack: { keyword: string; line: number; col: number }[] = [];
  const envTypes: Record<string, FinValueType> = {};
  for (const mod of GLOBAL_MODULES) {
    envTypes[mod.name] = mod.type;
  }
  const envBlockStack: { kind: string; loopVar?: string }[] = [];
  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  const knownGlobals = new Set([
    ...GLOBAL_MODULES.map((m) => m.name),
    ...FINSCRIPT_FUNCTIONS.map((f) => f.name),
  ]);

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) continue;

    // Scan quotes & delimiters per line (strings do not span unclosed lines in finScript)
    let inString = false;
    let stringStartCol = 1;
    let codeOnly = '';
    for (let c = 0; c < rawLine.length; c++) {
      const ch = rawLine[c];
      if (!inString && ch === '/' && rawLine[c + 1] === '/') {
        break;
      }
      if (inString) {
        if (ch === '\\') {
          c += 1;
          continue;
        }
        if (ch === '"') {
          inString = false;
          codeOnly += ' ';
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
        stringStartCol = c + 1;
        codeOnly += '"';
        continue;
      }
      if (ch === '(') parenDepth++;
      else if (ch === ')') {
        if (parenDepth === 0) {
          markers.push({
            startLineNumber: lineNum,
            startColumn: c + 1,
            endLineNumber: lineNum,
            endColumn: c + 2,
            message: 'Unexpected closing ")".',
            severity: 'error',
          });
        } else {
          parenDepth--;
        }
      } else if (ch === '[') bracketDepth++;
      else if (ch === ']') {
        if (bracketDepth === 0) {
          markers.push({
            startLineNumber: lineNum,
            startColumn: c + 1,
            endLineNumber: lineNum,
            endColumn: c + 2,
            message: 'Unexpected closing "]".',
            severity: 'error',
          });
        } else {
          bracketDepth--;
        }
      } else if (ch === '{') braceDepth++;
      else if (ch === '}') {
        if (braceDepth === 0) {
          markers.push({
            startLineNumber: lineNum,
            startColumn: c + 1,
            endLineNumber: lineNum,
            endColumn: c + 2,
            message: 'Unexpected closing "}".',
            severity: 'error',
          });
        } else {
          braceDepth--;
        }
      }
      codeOnly += ch;
    }

    if (inString) {
      markers.push({
        startLineNumber: lineNum,
        startColumn: stringStartCol,
        endLineNumber: lineNum,
        endColumn: rawLine.length + 1,
        message: 'Unterminated string - close the quote with ".',
        severity: 'error',
      });
    }

    const codeTrim = codeOnly.trim();
    if (!codeTrim) continue;

    // Warn on common JS mistakes
    if (/^(?:function|var|import|export)\b/.test(codeTrim) || /=>/.test(codeTrim) || /;\s*$/.test(codeTrim)) {
      markers.push({
        startLineNumber: lineNum,
        startColumn: 1,
        endLineNumber: lineNum,
        endColumn: rawLine.length + 1,
        message: 'finScript has no semicolons, arrows or JS keywords - use fn / let / const / end.',
        severity: 'warning',
      });
    }

    // Track blocks (if / for / while / fn / else / end)
    const blockStart = /^(if|for|while|fn)\b/.exec(codeTrim);
    if (blockStart) {
      const col = rawLine.indexOf(blockStart[1]) + 1;
      blockStack.push({ keyword: blockStart[1], line: lineNum, col });
    } else if (/^else\b/.test(codeTrim)) {
      const top = blockStack[blockStack.length - 1];
      if (!top || top.keyword !== 'if') {
        markers.push({
          startLineNumber: lineNum,
          startColumn: 1,
          endLineNumber: lineNum,
          endColumn: Math.max(5, rawLine.length + 1),
          message: '"else" needs a matching "if" block.',
          severity: 'error',
        });
      }
    } else if (/^end\b/.test(codeTrim)) {
      if (blockStack.length === 0) {
        markers.push({
          startLineNumber: lineNum,
          startColumn: 1,
          endLineNumber: lineNum,
          endColumn: rawLine.length + 1,
          message: 'Unexpected "end" with no matching open block.',
          severity: 'error',
        });
      } else {
        blockStack.pop();
      }
    }

    // Incremental type inference matching inferVariableTypesAtLine(source, lineNum) in O(L) total time
    const envRaw = rawLine.replace(/\/\/.*$/, '').trim();
    let pendingEndLoopVar: string | undefined;
    if (envRaw && !envRaw.startsWith('#')) {
      if (/^end\b/.test(envRaw)) {
        pendingEndLoopVar = envBlockStack.pop()?.loopVar;
      } else {
        const forMatch = /^for\s+([A-Za-z_]\w*)\s+in\s+(.+)$/.exec(envRaw);
        if (forMatch) {
          const varName = forMatch[1];
          const iterType = inferExpressionType(forMatch[2], envTypes);
          const elem = extractElementType(iterType);
          envTypes[varName] = (elem as FinValueType) ?? 'any';
          envBlockStack.push({ kind: 'for', loopVar: varName });
        } else if (/^(if|while)\b/.test(envRaw)) {
          envBlockStack.push({ kind: envRaw.split(/\s+/)[0] });
        } else {
          const fnMatch = /^fn\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/.exec(envRaw);
          if (fnMatch) {
            envBlockStack.push({ kind: 'fn' });
            const params = fnMatch[2].split(',').map((s) => s.trim()).filter(Boolean);
            for (const p of params) envTypes[p] = 'any';
          } else {
            const assignMatch = /^(?:(?:let|const)\s+)?([A-Za-z_]\w*)\s*=\s*(.+)$/.exec(envRaw);
            if (assignMatch) {
              envTypes[assignMatch[1]] = inferExpressionType(assignMatch[2], envTypes);
            }
          }
        }
      }
    }

    // Check unknown dotted record field accesses on inferred types (helpful attribute check!)
    const envAtLine = envTypes;
    const dotAccessRegex = /\b([A-Za-z_]\w*)\.([A-Za-z_]\w*)\b(?!\s*\()/g;
    let match: RegExpExecArray | null;
    while ((match = dotAccessRegex.exec(codeOnly)) !== null) {
      const obj = match[1];
      const field = match[2];
      const objType = envAtLine[obj];
      if (!objType) continue;
      if (objType === 'Vars' || objType === 'Secrets' || !RECORD_SCHEMAS[objType]) {
        if (objType.startsWith('list<') && !['len', 'count'].includes(field) && !RECORD_SCHEMAS[objType]) {
          // Using list.len without () or unknown list attribute
          const elem = extractElementType(objType);
          markers.push({
            startLineNumber: lineNum,
            startColumn: match.index + obj.length + 2,
            endLineNumber: lineNum,
            endColumn: match.index + match[0].length + 1,
            message: `${obj} is a list${elem ? ` of ${elem}` : ''}. Loop with \`for x in ${obj}\`, index with \`${obj}[0].${field}\`, or call \`len(${obj})\` / \`.map("${field}")\`.`,
            severity: 'warning',
          });
        }
        continue;
      }
      const validFields = RECORD_SCHEMAS[objType];
      if (!validFields.some((f) => f.name === field)) {
        markers.push({
          startLineNumber: lineNum,
          startColumn: match.index + obj.length + 2,
          endLineNumber: lineNum,
          endColumn: match.index + match[0].length + 1,
          message: `${objType} has no attribute "${field}". Valid attributes: ${validFields.map((f) => f.name).join(', ')}.`,
          severity: 'warning',
        });
      }
    }

    // Detect `accounts.len` specifically (common mistake documented on /finscript)
    const listLenRegex = /\b(accounts|budgets|transactions|goals|loans|cards|investments|recurring)\.len\b(?!\s*\()/g;
    while ((match = listLenRegex.exec(codeOnly)) !== null) {
      void knownGlobals;
      markers.push({
        startLineNumber: lineNum,
        startColumn: match.index + 1,
        endLineNumber: lineNum,
        endColumn: match.index + match[0].length + 1,
        message: `Lists use len(${match[1]}) or ${match[1]}.len(), not ${match[1]}.len.`,
        severity: 'error',
      });
    }

    if (pendingEndLoopVar) {
      delete envTypes[pendingEndLoopVar];
    }
  }

  for (const unclosed of blockStack) {
    markers.push({
      startLineNumber: unclosed.line,
      startColumn: unclosed.col,
      endLineNumber: unclosed.line,
      endColumn: unclosed.col + unclosed.keyword.length,
      message: `Block "${unclosed.keyword}" needs a closing "end".`,
      severity: 'error',
    });
  }

  if (parenDepth > 0 || bracketDepth > 0 || braceDepth > 0) {
    const lastLine = Math.max(1, lines.length);
    markers.push({
      startLineNumber: lastLine,
      startColumn: 1,
      endLineNumber: lastLine,
      endColumn: Math.max(2, lines[lastLine - 1].length + 1),
      message: 'Unclosed "(", "[" or "{" bracket before end of script.',
      severity: 'error',
    });
  }

  return markers;
}
