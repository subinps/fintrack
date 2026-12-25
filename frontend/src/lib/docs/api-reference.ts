/*
 * The API reference, as content. Every path, field name and response shape here was
 * read from backend/src (routes, zod schemas, lib/serialize.ts) and is expected to
 * match it; the MCP tool list mirrors the 165 registrations exposed by /api/mcp/setup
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
    note: '165 tools: 77 read, 88 write.',
  },
  {
    id: 'mcp-tools',
    group: 'Assistant',
    title: 'Every MCP tool',
    intro: 'Read tools never change data. Write tools go through the same services as the REST API, and DRAFT tokens can only stage drafts or safe proposals (direct mutations like delete_transaction, approve_draft, or commit_statement_import require a DIRECT token).',
    rows: {
      head: ['Group', 'Tools'],
      body: [
        ['Accounts & categories (16)', 'list_categories · create_category · update_category · delete_category · get_account · list_accounts · get_account_balance · get_account_ledger · create_account · update_account · archive_account · restore_account · transfer_between_accounts · investment_portfolio · record_investment_trade · set_investment_price'],
        ['Transactions & drafts (14)', 'search_transactions · search · get_transaction · get_transaction_history · list_transaction_tags · list_transaction_sources · list_posting_days · list_drafts · quick_add_expense · create_transaction · update_transaction · delete_transaction · approve_draft · restore_transaction'],
        ['Attachments (6)', 'get_attachment_usage · list_attachments · get_attachment · upload_attachment · rename_attachment · delete_attachment'],
        ['Automations & finScript (11)', 'list_automations · get_automation · get_automation_templates · get_automation_settings · update_automation_settings · eval_finscript · create_automation · update_automation · delete_automation · run_automation_now · list_automation_runs'],
        ['Budgets (15)', 'list_budgets · get_budget · budget_status · budget_alerts · safe_to_spend · list_budget_templates · check_budget_plan_warnings · acknowledge_budget_warning · get_budget_weekly · set_budget_weekly · create_budget · update_budget · set_budget_lines · set_budget_limit · delete_budget'],
        ['Debts & market prices (7)', 'list_debts · list_credit_cards · loan_schedule · update_loan_terms · lookup_market_price · search_market_symbols · batch_market_prices'],
        ['Goals (8)', 'list_goals · get_goal · create_goal · update_goal · delete_goal · contribute_to_goal · schedule_goal_contribution · cancel_goal_contribution'],
        ['Imports & rules (12)', 'preview_statement_import · commit_statement_import · import_accounts_file · list_import_rules · create_import_rule · update_import_rule · delete_import_rule · test_import_rule · list_saved_views · create_saved_view · update_saved_view · delete_saved_view'],
        ['Notifications (8)', 'list_notifications · get_unread_notification_count · get_notification_preferences · update_notification_preferences · mark_notification_read · mark_all_notifications_read · delete_notification · clear_notifications'],
        ['Reconciliation (5)', 'get_reconciliation_lines · get_reconciliation_summary · get_reconciliation_adjustment · complete_reconciliation · undo_reconciliation'],
        ['Recurring (14)', 'list_recurring · create_recurring · create_recurring_from_transaction · update_recurring · pause_recurring · resume_recurring · delete_recurring · run_recurring_now · skip_next_recurring · recurring_forecast · recurring_suggestions · list_recurring_occurrences · update_recurring_occurrence · retry_recurring_occurrence'],
        ['Shared splits (25)', 'list_shared_groups · get_shared_group · list_split_people · list_split_invites · invite_to_shared_group · respond_to_split_invite · create_shared_group · update_shared_group · delete_shared_group · restore_shared_group · add_split_member · update_split_member · set_split_member_account · remove_split_member · set_split_post_account · add_shared_expense · delete_shared_expense · respond_to_split_expense · post_shared_expense_to_books · record_split_settlement · post_split_settlement_to_books · apply_cross_net_settlement · post_split_adjustment_to_books · attach_receipts_to_split_expense · remove_receipt_from_split_expense'],
        ['Reports, tax, net worth & account (24)', 'get_net_worth · net_worth_breakdown · net_worth_timeline · snapshot_net_worth · account_history · spending_by_category · cash_flow · monthly_summary · profit_loss · balance_sheet · trial_balance · get_analytics_overview · get_income_expense_analytics · get_bank_cashflow · get_liability_cycles · financial_insights · financial_digest · tax_summary · get_tax_profile · update_tax_profile · capital_gains_statement · get_user_profile · update_user_preferences · get_storage_status'],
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

/* Mirrors backend/src/lib/error-codes.ts; backend/tests/docs-parity.test.ts fails on drift. */
export const ERROR_CODES: { code: string; status: number; meaning: string }[] = [
  { code: 'ACCOUNT_ARCHIVED', status: 409, meaning: 'The account is archived; restore it before posting or editing.' },
  { code: 'ACCOUNT_EXISTS', status: 409, meaning: 'An account with that name and type already exists.' },
  { code: 'ACCOUNT_FORBIDDEN', status: 403, meaning: 'Access denied. You do not own one or more accounts involved in this transaction.' },
  { code: 'ACCOUNT_HARD_DELETED', status: 409, meaning: 'The account was permanently deleted and cannot be restored or used.' },
  { code: 'ACCOUNT_HAS_TRANSACTIONS', status: 409, meaning: 'The account has ledger entries, so it cannot be deleted outright; archive it or use the confirmed hard-delete flow.' },
  { code: 'ACCOUNT_NAME_TAKEN', status: 409, meaning: 'An active account with that name and type already exists.' },
  { code: 'ACCOUNT_NOT_ARCHIVED', status: 409, meaning: 'The account is not archived, so there is nothing to restore.' },
  { code: 'ACCOUNT_NOT_FOUND', status: 400, meaning: 'No such account for this user (400 on writes that name an account, 404 on lookups).' },
  { code: 'ACCOUNT_PROTECTED', status: 409, meaning: 'The opening-balance equity account cannot be archived or deleted while it carries opening balances.' },
  { code: 'ACCOUNT_REQUIRED', status: 400, meaning: 'Choose the account this file belongs to.' },
  { code: 'ACCOUNT_SUSPENDED', status: 403, meaning: 'This account is suspended.' },
  { code: 'ACCOUNT_TYPE_LOCKED', status: 409, meaning: 'The account type cannot change once the account has ledger entries.' },
  { code: 'ADJUSTMENT_NOT_FOUND', status: 404, meaning: 'That cross-net adjustment was not found.' },
  { code: 'ALLOCATION_EXCEEDS_TOTAL', status: 400, meaning: 'Fixed shares add up to more than the amount to post.' },
  { code: 'ALLOCATION_INCOMPLETE', status: 400, meaning: 'Give every account a share, or mark one of them as the rest.' },
  { code: 'ALLOCATION_INVALID', status: 400, meaning: 'Fixed shares cannot be negative.' },
  { code: 'ALLOCATION_UNKNOWN_ACCOUNT', status: 400, meaning: 'Every distribution row must name a debit account of the entry.' },
  { code: 'ALL_ZERO_TRANSACTION', status: 400, meaning: 'Every split is zero; a transaction must move money.' },
  { code: 'ALREADY_MEMBER', status: 409, meaning: 'That person is already in this group.' },
  { code: 'ALREADY_POSTED', status: 409, meaning: 'This share is already in the ledger.' },
  { code: 'APPROVE_REQUIRES_FYND_USERS', status: 400, meaning: 'Approve-first mode only supports registered fynd.money users. Switch to Draft or Auto-post mode to add offline or unregistered people.' },
  { code: 'ATTACHMENT_NOT_FOUND', status: 404, meaning: 'One or more selected receipts were not found.' },
  { code: 'AUTOMATION_NOT_FOUND', status: 404, meaning: 'Automation not found.' },
  { code: 'AUTOMATION_PAUSED', status: 409, meaning: 'Automation is paused.' },
  { code: 'BAD_ACCOUNT', status: 400, meaning: 'Account id is not valid.' },
  { code: 'BAD_QUERY', status: 400, meaning: 'A query parameter is malformed; the message names it.' },
  { code: 'BAD_SPLIT_ID', status: 400, meaning: 'A split id does not belong to this account and statement.' },
  { code: 'BAD_SPLIT_IDS', status: 400, meaning: 'The split id list is malformed or longer than the allowed maximum.' },
  { code: 'BUDGET_NOT_FOUND', status: 404, meaning: 'Budget not found.' },
  { code: 'CANNOT_REMOVE_OWNER', status: 400, meaning: 'The group owner cannot be removed.' },
  { code: 'CATEGORY_ACCOUNT_REQUIRED', status: 400, meaning: 'Choose which account to book this share into.' },
  { code: 'CATEGORY_EXISTS', status: 409, meaning: 'A category with that type and name already exists.' },
  { code: 'CATEGORY_LOCKED', status: 409, meaning: 'The category belongs to a feature; the message names it. Rename or remove it there instead.' },
  { code: 'CATEGORY_TYPE_CHANGE_CONFIRMATION_REQUIRED', status: 409, meaning: 'Accounts use this category; changing its type reclassifies them and needs confirmTypeChange.' },
  { code: 'CONFIRMATION_MISMATCH', status: 400, meaning: 'The typed confirmation does not match the account name exactly.' },
  { code: 'CROSS_NET_DISABLED', status: 400, meaning: 'Enable cross-net settlement in group settings first.' },
  { code: 'DUPLICATE_CATEGORY', status: 409, meaning: 'That category already exists.' },
  { code: 'DUPLICATE_MEMBER', status: 400, meaning: 'Each member can appear at most once in shares.' },
  { code: 'EMAIL_NOT_VERIFIED', status: 403, meaning: 'Account email is not verified yet and SMTP is not configured; ask the admin to verify it.' },
  { code: 'EMAIL_SEND_FAILED', status: 503, meaning: 'The verification email could not be sent; retry shortly.' },
  { code: 'EMPTY', status: 400, meaning: 'Nothing to export.' },
  { code: 'EMPTY_FILE', status: 400, meaning: 'That file has no rows under its header.' },
  { code: 'EMPTY_TRANSACTION', status: 400, meaning: 'A transaction needs at least one split.' },
  { code: 'EVAL_FAILED', status: 500, meaning: 'Could not run the script.' },
  { code: 'EXPENSE_IN_ADJUSTMENT', status: 409, meaning: 'This expense is part of a cross-net adjustment and cannot be deleted.' },
  { code: 'EXPENSE_NOT_FOUND', status: 404, meaning: 'That expense is not in this group.' },
  { code: 'EXPENSE_POSTED', status: 409, meaning: 'A share of this is already in a ledger - delete that transaction first.' },
  { code: 'FILE_REQUIRED', status: 400, meaning: 'Choose a file to import.' },
  { code: 'FORBIDDEN', status: 403, meaning: 'Admin access required.' },
  { code: 'FROM_ACCOUNT_REQUIRED', status: 400, meaning: 'Choose the account the money comes from.' },
  { code: 'GOAL_ACCOUNT_SHARED', status: 409, meaning: 'Another active goal already tracks this account.' },
  { code: 'GOAL_CONTRIBUTION_FAILED', status: 400, meaning: 'A goal contribution failed; the message carries the underlying reason and its status is preserved.' },
  { code: 'GOAL_NOT_FOUND', status: 404, meaning: 'Goal not found.' },
  { code: 'GOAL_NOT_LINKED', status: 400, meaning: 'A dated contribution needs a linked savings account; link one, or contribute without a date to update the total.' },
  { code: 'GOAL_NO_ACCOUNT', status: 400, meaning: 'Link a savings account before scheduling contributions.' },
  { code: 'GROUP_NOT_DELETED', status: 409, meaning: 'The group is not deleted, so there is nothing to restore.' },
  { code: 'GROUP_NOT_FOUND', status: 404, meaning: 'That split group does not exist.' },
  { code: 'INVALID_ACCOUNT_ID', status: 400, meaning: 'accountId must be a positive integer.' },
  { code: 'INVALID_AMOUNT', status: 400, meaning: 'That amount is not a number.' },
  { code: 'INVALID_CURSOR', status: 400, meaning: 'cursor is not valid.' },
  { code: 'INVALID_DATE', status: 400, meaning: 'Invalid date on row.' },
  { code: 'INVALID_JSON', status: 400, meaning: 'Invalid JSON request body.' },
  { code: 'INVALID_LIMIT', status: 400, meaning: 'limit must be a number.' },
  { code: 'INVALID_OTP_FORMAT', status: 400, meaning: 'Enter the 6-digit verification code sent to your email.' },
  { code: 'INVALID_PASSWORD', status: 400, meaning: 'The password supplied for verification is incorrect.' },
  { code: 'INVALID_RANGE', status: 400, meaning: 'from and to must span between 1 and 366 days.' },
  { code: 'INVALID_SCRIPT', status: 400, meaning: 'The FinScript source does not parse; the message names the problem.' },
  { code: 'INVALID_SOURCE', status: 400, meaning: 'Pick a different budget to copy from.' },
  { code: 'INVALID_SPLIT', status: 400, meaning: 'Every split needs an accountId that is a positive whole number.' },
  { code: 'INVALID_STATUS', status: 400, meaning: 'status must be one of COMPLETED, DRAFT, VOIDED or ALL.' },
  { code: 'INVALID_TEMPLATE', status: 400, meaning: 'Every template line needs an accountId.' },
  { code: 'INVALID_TRIGGER', status: 400, meaning: 'The automation trigger is not valid; the message names the field.' },
  { code: 'INVALID_TYPE', status: 400, meaning: 'type must be income, expense, transfer, or all.' },
  { code: 'INVALID_WEIGHTS', status: 400, meaning: 'Split weights must add up to a positive number.' },
  { code: 'INVITE_NOT_FOUND', status: 404, meaning: 'No pending invitation for that group.' },
  { code: 'IP_NOT_ALLOWED', status: 403, meaning: 'Admin access is restricted to allowed networks.' },
  { code: 'ITEM_NOT_FOUND', status: 404, meaning: 'Budget category not found.' },
  { code: 'LARGE_AMOUNT_CONFIRMATION_REQUIRED', status: 409, meaning: 'A line is Rs 10 lakh or more; re-send with confirmLargeAmount to post it.' },
  { code: 'LAST_ADMIN', status: 409, meaning: 'You cannot suspend the only admin.' },
  { code: 'LINE_NOT_FOUND', status: 404, meaning: 'Line not found.' },
  { code: 'LOAN_NOT_FOUND', status: 404, meaning: 'Loan not found.' },
  { code: 'LOCKED', status: 429, meaning: 'Too many failed attempts. Try again in a few minutes.' },
  { code: 'MAINTENANCE_MODE', status: 503, meaning: 'fynd.money is in maintenance mode. Please check back shortly.' },
  { code: 'MEMBER_HAS_FOOTPRINT', status: 409, meaning: 'The member has shares, payments or settlements in this group and cannot be removed.' },
  { code: 'MEMBER_HAS_POSTED_SHARES', status: 409, meaning: 'The member has shares already posted to a ledger, so their linked user cannot change.' },
  { code: 'MEMBER_NOT_ACTIVE', status: 400, meaning: 'Both settlement parties must be active members of the group.' },
  { code: 'MEMBER_NOT_FOUND', status: 404, meaning: 'That member is not in one of your groups.' },
  { code: 'MODEL_NOT_CHAT_CAPABLE', status: 400, meaning: 'The selected model cannot serve chat completions (embedding, transcription, image or moderation model). Choose a chat model.' },
  { code: 'NAME_COLUMN_REQUIRED', status: 400, meaning: 'Add a column called "Name" or "Account" to the file.' },
  { code: 'NEGATIVE_SHARE', status: 400, meaning: 'Shares cannot be negative.' },
  { code: 'NOT_ALLOWED', status: 403, meaning: 'Only the owner or whoever paid can delete this expense.' },
  { code: 'NOT_AN_APPROVER', status: 403, meaning: 'You do not approve expenses in this group.' },
  { code: 'NOT_APPROVED', status: 409, meaning: 'This expense is waiting for approval.' },
  { code: 'NOT_A_MEMBER', status: 403, meaning: 'You are not an active member of this group.' },
  { code: 'NOT_FINSCRIPT', status: 400, meaning: 'Start the script with a #finScript line.' },
  { code: 'NOT_FOUND', status: 404, meaning: 'Not found.' },
  { code: 'NOT_INVOLVED', status: 400, meaning: 'You have no share in this entry (400 or 403 depending on the surface).' },
  { code: 'NOT_PENDING', status: 409, meaning: 'This expense has already been decided.' },
  { code: 'NOT_WEBHOOK_TRIGGER', status: 400, meaning: 'Only webhook-triggered automations have a webhook secret.' },
  { code: 'NO_ACCOUNT', status: 400, meaning: 'Choose the account this bill was paid from.' },
  { code: 'NO_ATTACHMENTS', status: 400, meaning: 'Choose at least one receipt to attach.' },
  { code: 'NO_EXPENSE_ACCOUNT', status: 400, meaning: 'Add an account (Expense, Asset, Liability, or Income) before posting.' },
  { code: 'NO_LINES', status: 400, meaning: 'Select at least one line to reconcile.' },
  { code: 'NO_PARTICIPANTS', status: 400, meaning: 'Pick at least one person to split with.' },
  { code: 'NO_PASSWORD_SET', status: 400, meaning: 'This account signs in with Google and has no password yet.' },
  { code: 'OCCURRENCE_NOT_FAILED', status: 409, meaning: 'Only a failed occurrence can be retried.' },
  { code: 'OCCURRENCE_NOT_FOUND', status: 404, meaning: 'Occurrence not found.' },
  { code: 'OTP_CHALLENGE_MISSING', status: 400, meaning: 'Request a verification code first.' },
  { code: 'OTP_EXPIRED', status: 400, meaning: 'Verification code expired. Request a new code.' },
  { code: 'OTP_INVALID', status: 400, meaning: 'Invalid verification challenge. Request a new code.' },
  { code: 'OTP_MISMATCH', status: 400, meaning: 'Incorrect verification code. Please check your email and try again.' },
  { code: 'OTP_TOO_MANY_ATTEMPTS', status: 429, meaning: 'Too many wrong codes. Request a new verification code.' },
  { code: 'OTP_USED', status: 400, meaning: 'Verification code has already been used. Request a new code.' },
  { code: 'OVERDRAFT_CONFIRMATION_REQUIRED', status: 409, meaning: 'This entry takes a cash or wallet account below zero; re-send with confirmOverdraft to post it.' },
  { code: 'PARENT_CYCLE', status: 400, meaning: 'That parent would make the budget item its own ancestor.' },
  { code: 'PARENT_NOT_FOUND', status: 400, meaning: 'Parent category must belong to the same budget.' },
  { code: 'PARSE_ERROR', status: 400, meaning: 'The FinScript source does not parse; the message names the problem.' },
  { code: 'PAYLOAD_TOO_LARGE', status: 413, meaning: 'Request payload too large.' },
  { code: 'PLAN_NOT_FOUND', status: 404, meaning: 'Plan not found.' },
  { code: 'QUERY_CREDENTIAL_FORBIDDEN', status: 400, meaning: 'Credentials must not travel in the query string.' },
  { code: 'QUEUE_ERROR', status: 500, meaning: 'Failed to enqueue job.' },
  { code: 'QUEUE_NOT_RUNNING', status: 409, meaning: 'Job queue worker is not running in this process.' },
  { code: 'PROVIDER_UNREACHABLE', status: 400, meaning: 'The configured AI provider could not be reached or rejected the settings; the response carries providerHealth detail.' },
  { code: 'PUSH_TOKEN_OWNED', status: 409, meaning: 'This push token is registered to another account; sign out there or use a different device token.' },
  { code: 'RATE_LIMITED', status: 429, meaning: 'Too many requests. Please slow down.' },
  { code: 'RECONCILED_TRANSACTION_LOCKED', status: 409, meaning: 'The transaction is reconciled; unreconcile it or re-send with allowReconciledEdit.' },
  { code: 'REFRESH_TOKEN_REUSE', status: 401, meaning: 'A rotated-out refresh token was replayed; the session family was revoked. Sign in again.' },
  { code: 'RULE_NOT_FOUND', status: 404, meaning: 'Recurring rule not found.' },
  { code: 'SAME_ACCOUNT', status: 400, meaning: 'Choose two different accounts.' },
  { code: 'SAME_MEMBER', status: 400, meaning: 'A settlement needs two different people.' },
  { code: 'SELF_ACCOUNT', status: 400, meaning: 'Pick another person in the group to link.' },
  { code: 'SELF_ACTION', status: 400, meaning: 'You cannot suspend your own account.' },
  { code: 'SELF_INVITE', status: 400, meaning: 'You already own this group.' },
  { code: 'SERVER_ERROR', status: 500, meaning: 'Server error.' },
  { code: 'SERVICE_UNAVAILABLE', status: 503, meaning: 'Service temporarily unavailable; retry shortly.' },
  { code: 'SETTLEMENT_NOT_FOUND', status: 404, meaning: 'That settlement was not found.' },
  { code: 'SETTLEMENT_NOT_PARTY', status: 403, meaning: 'Only a party to the settlement or the group owner can record it.' },
  { code: 'SHARES_DO_NOT_ADD_UP', status: 400, meaning: 'Shares do not add up to the expense amount.' },
  { code: 'SMTP_NOT_CONFIGURED', status: 503, meaning: 'Outgoing email (SMTP) is not configured on this server; verify via admin panel or reset password via CLI.' },
  { code: 'SPLIT_ALREADY_REPOSTED', status: 409, meaning: 'A split share was already re-posted, so the voided transaction cannot be restored over it.' },
  { code: 'STEP_UP_FAILED', status: 403, meaning: 'That password or code is not correct.' },
  { code: 'STEP_UP_REQUIRED', status: 403, meaning: 'Confirm your identity again to continue.' },
  { code: 'STEP_UP_USE_OTP', status: 400, meaning: 'This account signs in with Google. Use the emailed code instead.' },
  { code: 'TARGET_IS_ADMIN', status: 409, meaning: 'Admins cannot be deleted from the panel. Demote first.' },
  { code: 'TEMPLATE_NOT_FOUND', status: 400, meaning: 'Unknown budget template.' },
  { code: 'TOKEN_NOT_FOUND', status: 404, meaning: 'Token not found.' },
  { code: 'TOKEN_REVOKED', status: 400, meaning: 'Revoked keys cannot be edited.' },
  { code: 'TOOL_NOT_FOUND', status: 404, meaning: 'That MCP tool is not enabled or exposed on the active access token.' },
  { code: 'TOO_LARGE', status: 400, meaning: 'That report has too many lines to export at once.' },
  { code: 'TOO_MANY_ATTACHMENTS', status: 400, meaning: 'You can attach up to 10 receipts per shared expense.' },
  { code: 'TOO_MANY_LINES', status: 400, meaning: 'The entry or id list exceeds the maximum number of lines.' },
  { code: 'TRANSACTION_NOT_FOUND', status: 404, meaning: 'Transaction not found.' },
  { code: 'TRANSACTION_NOT_VOIDED', status: 409, meaning: 'Only voided transactions can be restored.' },
  { code: 'TRANSACTION_STATE_CHANGED', status: 409, meaning: 'The transaction changed state concurrently; reload and retry.' },
  { code: 'TRANSACTION_VOIDED', status: 409, meaning: 'A voided transaction cannot be edited. Restore it first.' },
  { code: 'UNAUTHORIZED', status: 401, meaning: 'Access denied. No token provided.' },
  { code: 'UNBALANCED_ADJUSTMENT', status: 500, meaning: 'Cross-net adjustment legs did not balance to zero.' },
  { code: 'UNBALANCED_TEMPLATE', status: 400, meaning: 'Recurring template splits must sum to zero.' },
  { code: 'UNBALANCED_TRANSACTION', status: 400, meaning: 'Transaction splits must sum to zero.' },
  { code: 'UNKNOWN_MEMBER', status: 400, meaning: 'A share belongs to someone outside this group.' },
  { code: 'UNKNOWN_PAYER', status: 400, meaning: 'Whoever paid must be a member of this group.' },
  { code: 'UNSAFE_REGEX', status: 400, meaning: 'The pattern was rejected as unsafe to run.' },
  { code: 'USER_NOT_FOUND', status: 404, meaning: 'No such user.' },
  { code: 'VALIDATION_ERROR', status: 400, meaning: 'A field is missing or the wrong shape; the message and details name the field.' },
  { code: 'VERIFICATION_REQUIRED', status: 400, meaning: 'Confirm your identity (password or emailed code) to continue.' },
  { code: 'VERSION_CONFLICT', status: 409, meaning: 'This plan changed elsewhere. Reload and try again.' },
  { code: 'WARNING_NOT_FOUND', status: 404, meaning: 'Warning not found.' },
  { code: 'WEBHOOK_NOT_FOUND', status: 404, meaning: 'Webhook not found.' },
];
