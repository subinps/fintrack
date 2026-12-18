/*
 * The API reference, as content. Every path, field name and response shape here was
 * read from backend/src (routes, zod schemas, lib/serialize.ts) and is expected to
 * match it; the MCP tool list is the same 68 registrations the /api/mcp/setup
 * endpoint reports.
 */

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface Endpoint {
  method: Method;
  path: string;
  note: string;
  auth?: string;
  request?: { label: string; code: string };
  response?: { label: string; code: string };
}

export interface ApiSection {
  id: string;
  group: string;
  title: string;
  intro?: string;
  paragraphs?: string[];
  endpoints?: Endpoint[];
  code?: { label: string; code: string };
  rows?: { head: string[]; body: string[][] };
  note?: string;
}

export const API_SECTIONS: ApiSection[] = [
  {
    id: 'conventions',
    group: 'Getting started',
    title: 'Conventions',
    intro:
      'One JSON REST API behind the web dashboard, the phone app and the MCP server. Every call is scoped to the signed-in user; there is no tenant header and no ambient admin.',
    rows: {
      head: ['Convention', 'Rule'],
      body: [
        ['Base path', '/api - for example GET /api/accounts'],
        ['Money', 'Integer paise, passed as a string: "248000" is ₹2,480.00. Never a float.'],
        ['Dates', 'Calendar dates are YYYY-MM-DD; timestamps are ISO 8601 in UTC.'],
        ['Lists', 'Page based: ?page=1&limit=50. Responses carry pagination with total, page, limit and totalPages.'],
        ['Errors', '{ "error": "message", "code": "MACHINE_CODE" } with a 4xx or 5xx status.'],
        ['Rate limits', '900 reads and 300 writes per 15 minutes per user; 60 uploads per hour.'],
        ['Idempotency', 'Writes are safe to retry by idempotency key on imports and recurring runs.'],
      ],
    },
    code: {
      label: 'envelope',
      code: `{
  "data": [ ... ],
  "pagination": {
    "total": 812,
    "page": 1,
    "limit": 50,
    "totalPages": 17,
    "truncated": false
  }
}`,
    },
  },
  {
    id: 'authentication',
    group: 'Getting started',
    title: 'Authentication',
    paragraphs: [
      'Sign in and you get a short-lived access token (15 minutes) plus a refresh token. The refresh token is also set as an httpOnly cookie; send it as a Bearer token or from the cookie to rotate.',
      'Passwords are hashed with bcrypt at cost 12, refresh tokens are stored hashed, one row per session, and rotating a refresh token invalidates the previous one. Unknown emails cost the same work as known ones.',
    ],
    endpoints: [
      {
        method: 'POST',
        path: '/api/auth/login',
        note: 'Trade an email and secret for a session. The credentials file is a JSON body with your email and secret.',
        auth: 'none',
        request: {
          label: 'shell',
          code: `TOKEN=$(curl -s -X POST https://your-host/api/auth/login \\
  -H "Content-Type: application/json" \\
  -d @credentials.json | jq -r .accessToken)`,
        },
        response: {
          label: '200',
          code: `{
  "accessToken": "eyJhbGciOiJIUzI1NiI…",
  "refreshToken": "eyJhbGciOiJIUzI1NiI…",
  "expiresIn": 900,
  "user": { "id": 4, "name": "Meera Iyer", "email": "meera@example.com" }
}`,
        },
      },
      { method: 'POST', path: '/api/auth/register', note: 'Create an account; the default chart of accounts and system categories are seeded for it.', auth: 'none' },
      { method: 'POST', path: '/api/auth/refresh', note: 'Rotate the pair. The old refresh token stops working.', auth: 'refresh token' },
      { method: 'GET', path: '/api/auth/me', note: 'The current user, with preferences and onboarding state.' },
      { method: 'PUT', path: '/api/auth/me', note: 'Name, currency and display preferences.' },
      {
        method: 'GET',
        path: '/api/auth/sessions',
        note: 'Devices signed in to this account, each with its own refresh row. Delete one, or all others.',
        response: {
          label: '200',
          code: `{
  "data": [
    { "id": "f0c1…", "device": "Chrome · macOS", "lastUsedAt": "2026-12-05T09:31:02.104Z", "current": true }
  ]
}`,
        },
      },
      { method: 'POST', path: '/api/auth/logout', note: 'Revoke this session and clear the refresh cookie.' },
      { method: 'GET', path: '/api/auth/google/status', note: 'Whether Google sign-in is configured, and its client id for the redirect.' },
      { method: 'POST', path: '/api/auth/google/exchange', note: 'Exchange a Google one-time code for a session (used by the phone app’s deep link).', auth: 'none' },
    ],
  },
  {
    id: 'accounts',
    group: 'Money',
    title: 'Accounts',
    intro:
      'An account is any place value sits: a bank account, a card, a mutual fund, a loan, or a category. The five types are ASSET, LIABILITY, INCOME, EXPENSE and EQUITY.',
    endpoints: [
      {
        method: 'GET',
        path: '/api/accounts',
        note: 'Every account with its balance, grouped by type. Balances are derived from postings plus opening balances.',
      },
      {
        method: 'POST',
        path: '/api/accounts',
        note: 'Create an account. subType is a category label; for investments it carries units and symbol.',
        request: {
          label: 'body',
          code: `{
  "name": "HDFC Savings",
  "type": "ASSET",
  "subType": "Bank",
  "openingBalance": "125000"
}`,
        },
        response: {
          label: '201',
          code: `{
  "id": 12,
  "name": "HDFC Savings",
  "type": "ASSET",
  "subType": "Bank",
  "balancePaise": "125000",
  "categoryKey": null
}`,
        },
      },
      { method: 'PUT', path: '/api/accounts/:id', note: 'Rename, retype or retire an account. Locked system categories refuse.' },
      { method: 'PATCH', path: '/api/accounts/:id/price', note: 'Set the latest unit price on an investment account (also POST /api/investments/:accountId/price).' },
      { method: 'GET', path: '/api/accounts/:id/ledger', note: 'Postings with running balance, windowed to the newest 200 (limit up to 1000, beforeId walks older). A truncated window starts with an Opening Balance row carrying the balance from before it.' },
      { method: 'GET', path: '/api/accounts/:id/export', note: 'CSV of the account’s entries for a range.' },
      { method: 'DELETE', path: '/api/accounts/:id', note: 'Delete an account that has no postings; otherwise archive it.' },
    ],
  },
  {
    id: 'categories',
    group: 'Money',
    title: 'Categories',
    paragraphs: [
      'Features read categories by key, not by display name: investments are held in investment categories, cards in the credit-card category, and a locked category is owned by the feature that depends on it. A locked row answers 409 CATEGORY_LOCKED and names the owner.',
    ],
    endpoints: [
      { method: 'GET', path: '/api/categories', note: 'Every category with key, type, locked flag and owning feature.' },
      { method: 'POST', path: '/api/categories', note: 'Create one. A duplicate key answers 409 DUPLICATE_CATEGORY.' },
      { method: 'PATCH', path: '/api/categories/:id', note: 'Rename or re-type a user category.' },
      { method: 'DELETE', path: '/api/categories/:id', note: 'Delete a user category with no postings.' },
    ],
    code: {
      label: 'GET /api/categories',
      code: `{
  "data": [
    { "id": 31, "name": "Mutual funds", "key": "mutual-fund", "type": "ASSET", "locked": true, "feature": "Investments" },
    { "id": 44, "name": "Credit card", "key": "credit-card", "type": "LIABILITY", "locked": true, "feature": "Cards" },
    { "id": 57, "name": "Travel", "key": "travel", "type": "EXPENSE", "locked": false, "feature": null }
  ]
}`,
    },
  },
  {
    id: 'transactions',
    group: 'Money',
    title: 'Transactions',
    intro:
      'A transaction is a date, a description and two or more splits. Splits are signed integer paise: positive on one side, negative on the other, summing to zero. The service refuses a set of lines that does not balance, and the database refuses it again.',
    endpoints: [
      {
        method: 'GET',
        path: '/api/transactions',
        note: 'Filter by q, from, to, accountId, category, status, type and tag; paginate with page and limit.',
      },
      {
        method: 'POST',
        path: '/api/transactions',
        note: 'Post an entry. status DRAFT keeps it out of totals until approved.',
        request: {
          label: 'body',
          code: `{
  "date": "2026-12-05",
  "description": "Dinner at Toit, split four ways",
  "status": "POSTED",
  "tags": ["dining", "goa"],
  "splits": [
    { "accountId": 8,  "amount": "248000" },
    { "accountId": 12, "amount": "-186000" },
    { "accountId": 21, "amount": "-62000" }
  ]
}`,
        },
        response: {
          label: '201',
          code: `{
  "id": 9182,
  "date": "2026-12-05",
  "description": "Dinner at Toit, split four ways",
  "status": "POSTED",
  "tags": ["dining", "goa"],
  "splits": [
    { "id": 40112, "accountId": 8,  "amount": "248000",  "units": null, "account": { "id": 8,  "name": "Dining out", "type": "EXPENSE" } },
    { "id": 40113, "accountId": 12, "amount": "-186000", "units": null, "account": { "id": 12, "name": "HDFC Card", "type": "LIABILITY" } },
    { "id": 40114, "accountId": 21, "amount": "-62000",  "units": null, "account": { "id": 21, "name": "Receivable · Aarav", "type": "ASSET" } }
  ]
}`,
        },
      },
      { method: 'GET', path: '/api/transactions/:id', note: 'One entry with its splits and attachments.' },
      { method: 'PUT', path: '/api/transactions/:id', note: 'Edit an entry; the ledger stores a reversal plus a repost.' },
      { method: 'DELETE', path: '/api/transactions/:id', note: 'Void an entry. It stays visible in Trash and can be restored.' },
      { method: 'POST', path: '/api/transactions/:id/restore', note: 'Restore a voided entry - a new posting, same original.' },
      { method: 'POST', path: '/api/transactions/bulk', note: 'Tag, categorise, approve or void many entries at once.' },
      { method: 'PUT', path: '/api/transactions/:id/approve', note: 'Promote a DRAFT to POSTED (this is what an assistant’s draft waits for).' },
      { method: 'GET', path: '/api/transactions/tags', note: 'Tags in use, with counts.' },
      { method: 'GET', path: '/api/transactions/:id/history', note: 'The audit trail of edits for one entry.' },
    ],
  },
  {
    id: 'budget-plans',
    group: 'Money',
    title: 'Budget plans',
    paragraphs: [
      'A plan is a month of intentions: income, a set of lines that group expense accounts, and a type - FIXED, PERCENT_INCOME, ZERO_BASED or ENVELOPE. The plan is the budget; the lines are what you actually cap.',
    ],
    endpoints: [
      { method: 'GET', path: '/api/budget-plans', note: 'Plans with their lines, spend and health.' },
      { method: 'POST', path: '/api/budget-plans', note: 'Create a plan for a month with its line set.' },
      { method: 'GET', path: '/api/budget-plans/:id', note: 'One plan, with each line’s limit, spent, remaining and pace.' },
      { method: 'PUT', path: '/api/budget-plans/:id/lines', note: 'Replace the line set in one call - the editor’s save.' },
      { method: 'PATCH', path: '/api/budget-plans/:id/lines/:lineId', note: 'Change one line’s limit.' },
      { method: 'GET', path: '/api/budget-plans/:id/weekly', note: 'The weekly spine: what each week’s share is, and what was actually spent.' },
      { method: 'GET', path: '/api/budget-plans/:id/summary', note: 'Rollup: planned, spent, remaining, days left, projected overspend.' },
      { method: 'POST', path: '/api/budget-plans/:id/check-warnings', note: 'Re-evaluate pace warnings and return those raised.' },
      { method: 'GET', path: '/api/budget-plans/billing/overview', note: 'Everything due this cycle, grouped by account, for the billing panel.' },
    ],
    code: {
      label: 'PATCH /api/budget-plans/:id/lines/:lineId',
      code: `{
  "limitPaise": "55000",
  "accountIds": [8, 9, 14]
}

200 OK
{
  "id": "ln_88",
  "name": "Monthly essentials",
  "limitPaise": "55000",
  "spentPaise": "41240",
  "remainingPaise": "13760",
  "percentUsed": 74.9,
  "pace": "WATCH"
}`,
    },
  },
  {
    id: 'budgets',
    group: 'Money',
    title: 'Budgets',
    paragraphs: [
      'The classic monthly budget: a limit per category, with the same alerts and safe-to-spend answer the dashboard shows. Budgets are the simple surface; plans are the detailed one.',
    ],
    endpoints: [
      { method: 'GET', path: '/api/budgets', note: 'Every budget with spent, limit and percent used.' },
      { method: 'POST', path: '/api/budgets', note: 'Create a monthly budget for a category.' },
      { method: 'PATCH', path: '/api/budgets/:id/items/:itemId', note: 'Set or change one limit without touching the rest.' },
      { method: 'GET', path: '/api/budgets/alerts', note: 'Budgets past their warning threshold, ready for the bell.' },
      { method: 'GET', path: '/api/budgets/safe-to-spend', note: 'What is left after committed bills and remaining budget.' },
      { method: 'DELETE', path: '/api/budgets/:id', note: 'Delete a budget; the postings stay.' },
    ],
  },
  {
    id: 'goals',
    group: 'Money',
    title: 'Goals',
    paragraphs: [
      'A goal is a target, an optional target date and an optional linked asset account. Progress comes from dated contributions, so the projection - months left, required monthly amount, the date at your current pace - is arithmetic over real movements.',
    ],
    endpoints: [
      { method: 'GET', path: '/api/goals', note: 'All goals with saved, target and progress.' },
      { method: 'GET', path: '/api/goals/:id', note: 'One goal with its contribution history, pace and projection.' },
      { method: 'POST', path: '/api/goals', note: 'Create a goal; targetAmountPaise is integer paise as a string.' },
      { method: 'PATCH', path: '/api/goals/:id', note: 'Rename, retarget, change the date or the linked account.' },
      { method: 'POST', path: '/api/goals/:id/contribute', note: 'Add a contribution. With a linked account, this posts a ledger transfer.' },
      { method: 'POST', path: '/api/goals/:id/auto-contribute', note: 'Schedule a recurring contribution rule.' },
      { method: 'DELETE', path: '/api/goals/:id/auto-contribute', note: 'Stop the schedule; contributions already made stay.' },
    ],
    code: {
      label: 'POST /api/goals/:id/contribute',
      code: `{ "amountPaise": "250000", "date": "2026-12-05", "note": "December top-up" }

200 OK
{
  "id": 3,
  "name": "Japan, April",
  "targetAmountPaise": "25000000",
  "savedPaise": "14200000",
  "progress": 56.8,
  "monthsLeft": 4,
  "requiredMonthlyPaise": "2700000",
  "projectedDate": "2027-05-18"
}`,
    },
  },
  {
    id: 'investments',
    group: 'Portfolio',
    title: 'Investments',
    paragraphs: [
      'Holdings are accounts whose category is an investment category - mutual funds, equities, gold, fixed deposits and the rest of the catalog. Value is units × latest price; return is XIRR over the account’s postings, not a stored percentage.',
    ],
    endpoints: [
      { method: 'GET', path: '/api/investments/analytics', note: 'Portfolio value, allocation by category, XIRR and per-holding gain.' },
      { method: 'POST', path: '/api/investments/:accountId/price', note: 'Record a price for a holding; the previous price is kept as history.' },
      { method: 'GET', path: '/api/price/:symbol', note: 'Latest cached price for a symbol.' },
      { method: 'POST', path: '/api/price/batch', note: 'Refresh several symbols at once.' },
      { method: 'GET', path: '/api/price/lookup/:symbol', note: 'Search the price source for a symbol before adding it.' },
      { method: 'GET', path: '/api/analytics/net-worth-history', note: 'Net worth per day or per month over a range.' },
      { method: 'GET', path: '/api/analytics/balance-history/:accountId', note: 'One account’s balance curve.' },
    ],
    code: {
      label: 'GET /api/investments/analytics',
      code: `{
  "totalPaise": "74218000",
  "investedPaise": "59640000",
  "xirr": 18.4,
  "allocation": [
    { "key": "mutual-fund", "label": "Mutual funds", "percent": 46, "valuePaise": "34140000" },
    { "key": "equity", "label": "Equities", "percent": 31, "valuePaise": "23000000" },
    { "key": "gold", "label": "Gold", "percent": 14, "valuePaise": "10380000" },
    { "key": "fd", "label": "Fixed deposits", "percent": 9, "valuePaise": "6698000" }
  ]
}`,
    },
  },
  {
    id: 'debts',
    group: 'Portfolio',
    title: 'Debts and cards',
    paragraphs: [
      'Loans and credit cards are liability accounts with terms: interest rate, EMI, due day and limit. The schedule is computed, not stored - so paying early changes the remaining term immediately.',
    ],
    endpoints: [
      { method: 'GET', path: '/api/loans', note: 'Every loan with outstanding, EMI and next due date.' },
      { method: 'GET', path: '/api/loans/cards', note: 'Cards with limit, utilisation, statement and due date.' },
      { method: 'GET', path: '/api/loans/:accountId/schedule', note: 'Month-by-month amortisation with the interest and principal split.' },
      { method: 'PATCH', path: '/api/loans/:accountId', note: 'Change rate, EMI, tenure or due day.' },
    ],
  },
  {
    id: 'splits',
    group: 'Ledger',
    title: 'Shared splits',
    paragraphs: [
      'A group holds people, expenses and settlements. An expense creates a receivable from each person who owes a share; a settlement posts two lines, one against the person and one against the account the money moved through. Balances therefore always reconcile with the ledger.',
    ],
    endpoints: [
      { method: 'GET', path: '/api/splits/groups', note: 'Groups with balances per person.' },
      { method: 'POST', path: '/api/splits/groups', note: 'Create a group with its members.' },
      { method: 'GET', path: '/api/splits/groups/:id', note: 'One group: members, balances and recent expenses.' },
      { method: 'POST', path: '/api/splits/groups/:id/expenses', note: 'Record a shared expense and how it is divided.' },
      { method: 'POST', path: '/api/splits/groups/:id/expenses/:expenseId/respond', note: 'Accept or decline a share someone put on you.' },
      { method: 'POST', path: '/api/splits/groups/:id/settlements', note: 'Settle: a payment from or to a person, posted to the ledger.' },
      { method: 'GET', path: '/api/splits/people', note: 'People you share with, with net balance each.' },
      { method: 'DELETE', path: '/api/splits/groups/:id/expenses/:expenseId', note: 'Remove a shared expense and its receivable.' },
    ],
    code: {
      label: 'POST /api/splits/groups/:id/settlements',
      code: `{ "personId": 7, "accountId": 12, "amountPaise": "620000", "date": "2026-12-05" }

200 OK
{
  "person": "Aarav",
  "settledPaise": "620000",
  "remainingPaise": "0",
  "transactionId": 9190
}`,
    },
  },
  {
    id: 'recurring',
    group: 'Ledger',
    title: 'Recurring',
    paragraphs: [
      'A rule describes money that repeats: a rent debit, a salary credit, a card bill. The forecast is the rules projected forward; the sweep posts what is due. Rules can pause, resume and run on demand.',
    ],
    endpoints: [
      { method: 'GET', path: '/api/recurring', note: 'Rules with next run, amount and status.' },
      { method: 'POST', path: '/api/recurring', note: 'Create a rule with its splits and cadence.' },
      { method: 'GET', path: '/api/recurring/forecast', note: 'Projected postings for the coming weeks.' },
      { method: 'GET', path: '/api/recurring/suggestions', note: 'Candidates detected from repeated similar postings.' },
      { method: 'POST', path: '/api/recurring/:id/run-now', note: 'Post the rule now.' },
      { method: 'POST', path: '/api/recurring/:id/pause', note: 'Pause without deleting; occurrences already posted stay.' },
      { method: 'GET', path: '/api/recurring/:id/occurrences', note: 'Every posting this rule has produced.' },
    ],
  },
  {
    id: 'reports',
    group: 'Books',
    title: 'Reports',
    paragraphs: [
      'Every report answers a range question over postings: from, to and an optional compare window. Amounts come back in paise as strings, with a display string alongside where the UI needs one.',
    ],
    endpoints: [
      { method: 'GET', path: '/api/reports/pnl', note: 'Income and expense for the range, as account lines and grouped totals.' },
      { method: 'GET', path: '/api/reports/balance-sheet', note: 'Assets, liabilities and equity at a date, with the balancing equity line.' },
      { method: 'GET', path: '/api/reports/cash-flow', note: 'Money in and out by month, with the net line.' },
      { method: 'GET', path: '/api/reports/trial-balance', note: 'Every account’s debit and credit totals - the proof that the book balances.' },
      { method: 'POST', path: '/api/reports/export-csv', note: 'CSV of the profit and loss for the same range; export-xlsx gives the workbook.' },
    ],
    code: {
      label: 'GET /api/reports/pnl?from=2026-04-01&to=2026-12-31',
      code: `{
  "from": "2026-04-01",
  "to": "2026-12-31",
  "income": [
    { "accountId": 41, "name": "Salary", "type": "INCOME", "amountPaise": "79200000" }
  ],
  "expenses": [
    { "accountId": 52, "name": "Rent", "type": "EXPENSE", "amountPaise": "16200000" }
  ],
  "totalIncome": "79200000",
  "totalExpenses": "51286000",
  "netProfit": "27914000",
  "marginPercent": 35.25,
  "prior": null
}`,
    },
  },
  {
    id: 'tax',
    group: 'Books',
    title: 'Tax',
    paragraphs: [
      'The tax view reads income and deduction accounts for a financial year and compares the old and new regimes. Deductions arrive from the profile; advance tax from postings tagged as such.',
    ],
    endpoints: [
      { method: 'GET', path: '/api/tax/profile', note: 'Regime, deductions and the financial year in force.' },
      { method: 'PUT', path: '/api/tax/profile', note: 'Save deductions and choose a regime.' },
      { method: 'GET', path: '/api/tax/summary', note: 'Taxable income, tax under both regimes, and the difference.' },
      { method: 'GET', path: '/api/tax/capital-gains', note: 'Realised gains from investment postings for the year.' },
    ],
  },
  {
    id: 'analytics',
    group: 'Books',
    title: 'Net worth, insights and search',
    endpoints: [
      { method: 'GET', path: '/api/networth', note: 'Current net worth with assets and liabilities split by account.' },
      { method: 'GET', path: '/api/networth/breakdown', note: 'Per-account balances in paise and ₹, for the drill-in.' },
      { method: 'GET', path: '/api/networth/timeline', note: 'Month-end net worth rebuilt from the ledger, with asset and liability lines.' },
      { method: 'POST', path: '/api/networth/recompute', note: 'Rebuild cached figures after a bulk change.' },
      { method: 'GET', path: '/api/insights', note: 'Savings rate, runway, anomalies and month-over-month movement.' },
      { method: 'GET', path: '/api/insights/digest', note: 'The short monthly summary the dashboard shows.' },
      { method: 'GET', path: '/api/search', note: 'Search across accounts, postings, people and settings.' },
    ],
  },
  {
    id: 'imports',
    group: 'Books',
    title: 'Imports',
    paragraphs: [
      'An import is a two-step: preview maps a statement onto accounts and categories and shows what would post, then commit writes the rows you approve. Matching is by date, amount and description, and a rule can remember the mapping.',
    ],
    endpoints: [
      { method: 'POST', path: '/api/import/preview', note: 'Upload a CSV or bank export; get rows, matches and warnings.' },
      { method: 'POST', path: '/api/import/commit', note: 'Post the approved rows. Duplicates already matched are skipped.' },
      { method: 'GET', path: '/api/import/template.xlsx', note: 'The spreadsheet template with the expected columns.' },
      { method: 'GET', path: '/api/import/rules', note: 'Mapping rules, and the test endpoint that previews one against a row.' },
      { method: 'GET', path: '/api/import/views', note: 'Saved import views (a source plus its column mapping).' },
      { method: 'POST', path: '/api/import/accounts', note: 'Accounts an import can post to.' },
    ],
  },
  {
    id: 'mcp',
    group: 'Assistant',
    title: 'MCP server',
    paragraphs: [
      'The API also speaks Model Context Protocol at POST /mcp (streamable HTTP). Keys are created in Connect AI: a name, scopes, a write mode, optional expiry and an account allow-list. Writes create drafts unless the key is allowed to post directly, and every call is written to the audit log.',
    ],
    endpoints: [
      { method: 'GET', path: '/api/mcp/setup', note: 'Endpoint, tool catalog, client snippets and your key state - read off the live server, so it cannot drift.' },
      { method: 'GET', path: '/api/mcp/tokens', note: 'Keys you have created: name, scopes, last use.' },
      { method: 'POST', path: '/api/mcp/tokens', note: 'Create a key. The secret is returned once.', auth: 'Bearer access token' },
      { method: 'DELETE', path: '/api/mcp/tokens/:id', note: 'Revoke immediately; sessions using it fail on the next tool call.' },
      { method: 'GET', path: '/api/mcp/audit', note: 'One row per tool call: tool, arguments, outcome and time.' },
      { method: 'POST', path: '{base}/mcp', note: 'The protocol endpoint itself: initialize, tools/list, tools/call. There is no page at this address - it speaks JSON-RPC over HTTP only.', auth: 'MCP key' },
    ],
    code: {
      label: 'client config',
      code: `{
  "mcpServers": {
    "fynd": {
      "type": "http",
      "url": "https://your-host/mcp",
      "headers": { "Authorization": "Bearer ftk_live_…" }
    }
  }
}`,
    },
    note: '68 tools: 38 read, 30 write.',
  },
  {
    id: 'mcp-tools',
    group: 'Assistant',
    title: 'Every MCP tool',
    intro: 'Read tools never change data. Write tools go through the same services as the REST API, and land as drafts unless the key may post directly.',
    rows: {
      head: ['Group', 'Tools'],
      body: [
        ['Accounts & categories', 'list_accounts · get_account · get_account_balance · account_history · create_account · update_account · list_categories · create_category'],
        ['Transactions', 'search_transactions · search · get_transaction · create_transaction · update_transaction · delete_transaction · quick_add_expense · list_drafts · transfer_between_accounts'],
        ['Budgets', 'list_budgets · get_budget · budget_status · budget_alerts · safe_to_spend · create_budget · update_budget · delete_budget · set_budget_lines · set_budget_limit'],
        ['Goals', 'list_goals · get_goal · create_goal · update_goal · delete_goal · contribute_to_goal · schedule_goal_contribution · cancel_goal_contribution'],
        ['Portfolio & debts', 'investment_portfolio · record_investment_trade · set_investment_price · list_debts · loan_schedule'],
        ['Recurring', 'list_recurring · create_recurring · update_recurring · delete_recurring · pause_recurring · resume_recurring · run_recurring_now · list_recurring_occurrences · recurring_forecast · recurring_suggestions'],
        ['Shared', 'create_shared_group · get_shared_group · list_shared_groups · add_shared_expense · record_split_settlement · list_split_people'],
        ['Reports', 'spending_by_category · monthly_summary · financial_digest · financial_insights · profit_loss · balance_sheet · trial_balance · cash_flow · tax_summary'],
        ['Net worth', 'get_net_worth · net_worth_breakdown · net_worth_timeline'],
      ],
    },
  },
  {
    id: 'automations',
    group: 'Assistant',
    title: 'Automations and finScript',
    paragraphs: [
      'An automation is a finScript program plus a trigger: a schedule, an event or an inbound webhook. Run records keep each execution’s output and errors, and a version history lets you restore a previous script.',
    ],
    endpoints: [
      { method: 'GET', path: '/api/automations', note: 'Automations with trigger, status and last result.' },
      { method: 'POST', path: '/api/automations', note: 'Create one from a template or a script.' },
      { method: 'POST', path: '/api/automations/finscript/eval', note: 'Run a script against your data without saving it - the manual’s sandbox.' },
      { method: 'GET', path: '/api/automations/templates', note: 'Starting points, each with its code and description.' },
      { method: 'POST', path: '/api/automations/:id/run', note: 'Run now and return the log.' },
      { method: 'GET', path: '/api/automations/:id/runs', note: 'Execution history with output, duration and errors.' },
      { method: 'POST', path: '/api/automations/hooks/:id', note: 'Inbound webhook trigger; the key is in the automation settings.', auth: 'hook key' },
      { method: 'GET', path: '/api/automations/settings', note: 'Sweep interval, timezone and notification defaults.' },
    ],
  },
  {
    id: 'account',
    group: 'Account',
    title: 'Notifications, attachments and your data',
    endpoints: [
      { method: 'GET', path: '/api/notifications', note: 'Alerts and reminders, newest first.' },
      { method: 'GET', path: '/api/notifications/unread-count', note: 'The number on the bell.' },
      { method: 'POST', path: '/api/notifications/read', note: 'Mark everything read.' },
      { method: 'DELETE', path: '/api/notifications', note: 'Clear all notifications.' },
      { method: 'POST', path: '/api/attachments', note: 'Upload a receipt (multipart); returns an id to attach to an entry.' },
      { method: 'GET', path: '/api/attachments/:id/file', note: 'Download the file; access is scoped to its owner.' },
      { method: 'GET', path: '/api/user/export', note: 'Everything you own, as JSON: accounts, postings, budgets, goals, rules, settings.' },
      { method: 'POST', path: '/api/user/import', note: 'Restore an export into an empty account.' },
      { method: 'GET', path: '/api/health', note: 'Liveness and readiness, unauthenticated.', auth: 'none' },
    ],
  },
];

export const API_GROUPS = ['Getting started', 'Money', 'Portfolio', 'Ledger', 'Books', 'Assistant', 'Account'];

export const ERROR_CODES: { code: string; status: number; meaning: string }[] = [
  { code: 'VALIDATION_FAILED', status: 400, meaning: 'A field is missing or the wrong shape; the message names the field.' },
  { code: 'INVALID_SPLIT', status: 400, meaning: 'A split is not a positive account id, or an amount is not integer paise.' },
  { code: 'UNBALANCED', status: 400, meaning: 'The splits do not sum to zero; nothing was written.' },
  { code: 'INSUFFICIENT_FUNDS', status: 400, meaning: 'A transfer or payment would take an account below its floor.' },
  { code: 'NOT_FOUND', status: 404, meaning: 'No such row for this user.' },
  { code: 'CATEGORY_LOCKED', status: 409, meaning: 'The category belongs to a feature; the message names it.' },
  { code: 'DUPLICATE_CATEGORY', status: 409, meaning: 'A category with that key already exists.' },
  { code: 'GOAL_NOT_LINKED', status: 400, meaning: 'A dated contribution needs a linked account to post against.' },
  { code: 'RATE_LIMITED', status: 429, meaning: 'Too many calls; retry after the window named in the response.' },
  { code: 'UNAUTHENTICATED', status: 401, meaning: 'No token, an expired access token, or a revoked key.' },
];
