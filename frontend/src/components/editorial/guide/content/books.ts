import type { GuideFeature } from '../types';

export const BOOKS_FEATURES: GuideFeature[] = [
  {
    id: 'investments',
    title: 'Investments: holdings, trades and returns',
    group: 'Wealth and debt',
    eyebrow: 'Shares, mutual funds and more',
    intro: [
      'An investment account tracks what you own — stocks, mutual funds, ETFs, gold, fixed deposits — separate from the bank account that pays for them. Each time you buy or sell, Fynd.Money records the trade, the quantity and the price, and keeps the right cost and current value.',
      'Prices are refreshed in the background for symbols it can look up, and you can enter or update a price yourself for anything it cannot. The portfolio view brings together value, what you paid and the gain or loss, by holding and overall.',
      'Because investments are assets in the same books as everything else, net worth and your balance sheet include them automatically. Selling at a gain or loss also feeds the capital-gains view used by the tax helper.',
    ],
    example:
      'Nikhil adds an Investments account called "Zerodha". He buys 20 units of a mutual fund at ₹45 each for ₹900. The holding shows quantity 20, cost ₹900. When the price updates to ₹52, its value is ₹1,040 and the unrealised gain is ₹140. Later he sells 5 units at ₹52; the realised gain appears for tax and the remaining 15 units stay.',
    requirement: 'An investment account. For automatic prices, the symbol must match the provider’s naming (for example an NSE ticker with the exchange suffix where needed).',
    facts: [
      { label: 'Trade types', value: 'Buy, sell and other movements such as bonus or split adjustments. Each trade links to the cash account it settled from or to.' },
      { label: 'Cost basis', value: 'Shows average cost and total invested per holding.' },
      { label: 'Prices', value: 'A daily background job refreshes quotes for known symbols; manual updates are always possible.' },
      { label: 'Returns', value: 'Unrealised gain (value minus cost) and realised gain from sales; portfolio totals and allocation by asset type.' },
      { label: 'Net worth', value: 'Investment value counts as an asset; the cash spent on it moved from another account, not lost.' },
    ],
    platforms: {
      web: {
        available: true,
        steps: [
          { title: 'Add an investment account', detail: 'Open Accounts and add one of type Investment, for example "Mutual funds – Groww".' },
          { title: 'Record a buy or sell', detail: 'Open Investments, choose the account, add the symbol or fund name, quantity, price and date.' },
          { title: 'Check the portfolio', detail: 'See holdings with value, invested amount and gain. Update a price manually where needed.' },
        ],
      },
      mobile: {
        available: true,
        steps: [
          { title: 'Open the Investments tab', detail: 'Add a holding or trade; the Portfolio view shows current value and gains.' },
          { title: 'Add an investment from Accounts', detail: 'Use Add investment to create the account and first trade in one flow.' },
        ],
      },
    },
    troubleshooting: [
      { problem: 'The price is not updating automatically', fix: 'Check the symbol format. If the provider does not cover it, enter the price manually from your broker or fund page.' },
      { problem: 'My gain looks wrong after a partial sale', fix: 'Check the sell trade’s price and date. Capital gains use the recorded cost lots, so a missing buy trade changes the average.' },
    ],
    developer: {
      endpoints: ['GET /api/investments/analytics', 'POST /api/investments/:accountId/price', 'GET /api/price/:symbol', 'POST /api/price/batch'],
      files: ['backend/src/routes/investments.ts', 'backend/src/routes/price.ts', 'backend/src/jobs/prices.ts', 'frontend/src/components/InvestmentsTab.tsx'],
    },
    keywords: ['investment', 'stocks', 'mutual fund', 'portfolio', 'trade', 'buy', 'sell', 'price'],
  },
  {
    id: 'debts',
    title: 'Debts, loans and credit cards',
    group: 'Wealth and debt',
    eyebrow: 'Know what you owe and when it is due',
    intro: [
      'Loans and credit cards are accounts where you owe money. Fynd.Money tracks the outstanding amount, the interest rate and the due dates, and can show a repayment schedule so you can see how much goes to interest and when the loan ends.',
      'For a car loan or home loan, add the loan account and record each EMI as a payment from your bank to the loan. Fynd.Money splits it the way the lender does: part reduces the principal and part is interest expense. Credit cards work similarly — spending adds to what you owe, and paying the bill reduces it.',
      'A debt overview shows every money you owe in one place, with upcoming due dates and total interest still to pay.',
    ],
    example:
      'Sneha has a ₹2,40,000 car loan at 9.5% for four years. Her EMI is ₹6,030 on the 5th of each month. She adds the loan, marks it recurring, and each payment reduces the outstanding balance. The debt panel shows ₹1,18,000 left after two years and a projected payoff month.',
    requirement: 'The loan amount, interest rate, start date and tenure (or the EMI amount) from your lender’s statement.',
    facts: [
      { label: 'Loans', value: 'Track principal, rate, tenure, EMI, due day and the amortisation schedule.' },
      { label: 'Credit cards', value: 'Track outstanding, credit limit, statement day and due date. Card spending goes to expense categories; the bill payment only clears the debt.' },
      { label: 'EMI split', value: 'Each payment can split into principal (reduces what you owe) and interest (an expense), so reports show the real cost of borrowing.' },
      { label: 'Prepayment', value: 'Add an extra payment and see the loan close earlier or the EMI drop, depending on your lender.' },
      { label: 'Due reminders', value: 'Upcoming due dates show in the forecast and send notifications.' },
    ],
    platforms: {
      web: {
        available: true,
        steps: [
          { title: 'Add a loan or credit card', detail: 'Open Debts or Accounts and choose the type.' },
          { title: 'Enter the terms', detail: 'Original amount, rate, start date and EMI or tenure for loans; limit and due day for cards.' },
          { title: 'Record payments', detail: 'Use the pay action so the principal and interest are split correctly, or set it up as recurring.' },
        ],
      },
      mobile: { available: true, steps: [{ title: 'Open the Debts tab', detail: 'See loans and cards with outstanding amounts; tap one to pay, prepay or check the schedule.' }] },
    },
    troubleshooting: [
      { problem: 'My credit card spending shows up as debt and expense — is that double counting?', fix: 'No. The expense is the purchase, and the card balance is what you owe. Paying the card moves money from your bank to clear the debt and is not a second expense.' },
      { problem: 'The loan balance does not match the bank app', fix: 'Check the interest rate and start date. Adjust the opening balance or record a small adjustment for the difference.' },
    ],
    developer: {
      endpoints: ['GET /api/loans', 'GET /api/loans/cards', 'GET /api/loans/:accountId/schedule', 'PATCH /api/loans/:accountId'],
      files: ['backend/src/routes/loans.ts', 'frontend/src/components/DebtsTab.tsx', 'frontend/src/components/LoansPanel.tsx'],
    },
    keywords: ['loan', 'emi', 'credit card', 'debt', 'interest', 'principal', 'due date'],
  },
  {
    id: 'networth',
    title: 'Net worth and the daily overview',
    group: 'Wealth and debt',
    eyebrow: 'Your whole picture on one screen',
    intro: [
      'Net worth is everything you own minus everything you owe. The Home or Overview screen puts it at the top as a single number and a trend line, alongside what you spent this month, how your budgets are doing and what is safe to spend.',
      'Fynd.Money takes a daily snapshot in the background so the trend has history even on days you do not open the app. The breakdown shows which accounts make up the assets and liabilities.',
      'Cards on the dashboard can be reordered and hidden so the numbers you check most are first.',
    ],
    example:
      'On 1 December: bank balances ₹84,000, investments ₹1,12,000, cash ₹1,500, minus credit card ₹6,200 and car loan ₹2,40,000 = a net worth of −₹48,700. By 31 December the loan is ₹2,34,000 after the EMI and the bank balance has grown, so the trend line rises even though a big expense happened mid-month.',
    facts: [
      { label: 'Snapshot job', value: 'Stores one net worth value per day so the chart has history.' },
      { label: 'Breakdown', value: 'Assets (bank, cash, investments, property) and liabilities (cards, loans) listed separately.' },
      { label: 'Overview cards', value: 'Monthly income and spending, budget progress, upcoming bills, goals and recent transactions.' },
      { label: 'Customise', value: 'Show, hide and reorder the overview cards; the layout is remembered per user.' },
      { label: 'Date range', value: 'Switch the trend between recent months and the whole history.' },
    ],
    platforms: {
      web: { available: true, steps: [{ title: 'Open the Overview', detail: 'The home screen after sign-in shows net worth, month totals and cards.' }, { title: 'Reorder cards', detail: 'Use the customise control on the overview to drag or hide cards.' }] },
      mobile: { available: true, steps: [{ title: 'Open the Home tab', detail: 'Net worth, safe to spend, budget bars and recent activity are on one scrollable screen.' }] },
    },
    developer: {
      endpoints: ['GET /api/networth', 'GET /api/networth/breakdown', 'GET /api/networth/timeline', 'POST /api/networth/recompute', 'GET /api/analytics/overview'],
      files: ['backend/src/routes/networth.ts', 'backend/src/jobs/networth.ts', 'frontend/src/components/OverviewTab.tsx'],
    },
    keywords: ['net worth', 'overview', 'dashboard', 'assets', 'liabilities', 'trend'],
  },
  {
    id: 'imports',
    title: 'Statement import: bring your history in',
    group: 'Books and tax',
    eyebrow: 'From a bank file to clean entries',
    intro: [
      'If you have months of spending in a bank or card statement, importing is much faster than typing. Download the statement from your bank as a spreadsheet or OFX file, upload it, check the preview, and Fynd.Money turns the rows into transactions.',
      'The import assistant lets you map the columns (date, description, amount, debit and credit), remembers your choices for next time, and skips rows that are already in the book or repeated within the file. You can tag and categorise in bulk from rules before committing.',
      'A downloadable template shows the expected columns if you want to tidy a file first. Nothing is saved until you press confirm.',
    ],
    example:
      'Riya downloads her October savings-account statement as CSV. She uploads it, maps Date, Narration and Withdrawal/Deposit to the matching columns, sets "Salary" as Income and "UPI/Swiggy" to Food via a quick rule, reviews the preview and imports 64 rows. Her expense report for October is instantly complete.',
    requirement: 'A statement file — CSV, XLSX (Excel), or OFX. Legacy .xls must first be saved as .xlsx or CSV. Each row needs a date and an amount.',
    facts: [
      { label: 'Formats', value: 'CSV, XLSX and OFX are read. The app also offers a template spreadsheet.' },
      { label: 'Column mapping', value: 'Match your bank’s column names to date, description, amount or separate debit/credit columns.' },
      { label: 'Duplicate protection', value: 'Rows that match an existing transaction, or repeat in the same file, are flagged and skipped by default.' },
      { label: 'Ignored rows', value: 'Mark rows to skip — for example opening-balance lines or reversed entries.' },
      { label: 'Rules', value: 'Save rules that categorise and tag rows by matching the description, then reuse them on the next statement.' },
      { label: 'Large files', value: 'A row limit applies per statement for safety; split very large files or import month by month.' },
    ],
    diagram: {
      title: 'Import in four checks',
      caption: 'Nothing reaches your ledger until you confirm the preview.',
      nodes: [
        { label: 'Upload the file', detail: 'CSV, XLSX or OFX from your bank' },
        { label: 'Map columns', detail: 'Date · description · amount or debit/credit' },
        { label: 'Preview and fix', detail: 'Duplicates skipped · rules applied · ignore rows' },
        { label: 'Confirm import', detail: 'Transactions created in one batch' },
      ],
    },
    platforms: {
      web: {
        available: true,
        steps: [
          { title: 'Open Import', detail: 'In the transactions area, choose Import and upload your statement file.' },
          { title: 'Map the columns', detail: 'Pick the date, description and amount (or debit and credit) columns. Save the mapping for this bank if you like.' },
          { title: 'Review the preview', detail: 'Check categories, skip ignored rows and confirm duplicates are excluded.' },
          { title: 'Confirm', detail: 'The rows are imported. Check the summary for how many were created and skipped.' },
        ],
      },
      mobile: {
        available: true,
        steps: [
          { title: 'Import from the transactions screen', detail: 'Choose a CSV file and map columns the same way.' },
          { title: 'On-device mode', detail: 'The on-device ledger supports CSV import with columns Name, Group, Type and Opening balance for accounts.' },
        ],
      },
    },
    troubleshooting: [
      { problem: 'The date column is not recognised', fix: 'Check the date format in the sample rows and pick the matching day/month order in the mapping.' },
      { problem: 'The total looks smaller than the file', fix: 'Look at the skipped count. Duplicate rows and rows marked ignore are left out; opening or closing balance lines should be ignored.' },
      { problem: '“Legacy .xls files are not supported”', fix: 'Open the file in Excel or Sheets and save it as .xlsx or CSV, then upload again.' },
    ],
    developer: {
      endpoints: ['POST /api/import/preview', 'POST /api/import/commit', 'GET /api/import/template.xlsx', 'GET /api/import/rules', 'GET /api/import/views'],
      files: ['backend/src/services/statements.ts', 'backend/src/routes/imports.ts', 'frontend/src/components/ReconcileTab.tsx'],
    },
    keywords: ['import', 'csv', 'xlsx', 'ofx', 'statement', 'bank', 'template', 'duplicates', 'rules'],
  },
  {
    id: 'reconciliation',
    title: 'Reconciliation: make your books match the bank',
    group: 'Books and tax',
    eyebrow: 'Catch what is missing',
    intro: [
      'Reconciliation is a simple check: compare Fynd.Money’s balance for an account with the balance your bank shows. If they match, you are done. If not, the gap is usually a missing transaction — a cash withdrawal you forgot, a bank fee, or a payment you typed twice.',
      'Open Reconciliation, choose the account and enter the bank’s balance and date. Fynd.Money shows your balance, the difference, and the uncleared or unmatched items since the last check. Match bank-statement lines to your entries, add what is missing, and finish when the difference reaches zero.',
      'You can import the statement in the same flow or before it; reconciliation then helps you match those statement rows against what you already recorded.',
    ],
    example:
      'At month-end Ravi’s bank shows ₹61,240 but Fynd.Money shows ₹61,490 — a difference of ₹250. He opens Reconciliation and sees ₹250 was a late pizza order he never entered. He adds the expense, the difference becomes zero, and he ticks off and saves the reconciliation.',
    requirement: 'An account with a recent statement or app balance to compare against. Do this monthly, ideally when the statement arrives.',
    facts: [
      { label: 'Difference meter', value: 'Shows your ledger balance minus the bank balance, and updates as you match or add items.' },
      { label: 'Statement matching', value: 'Statement rows line up next to your entries so you can confirm which ones correspond.' },
      { label: 'Adjustments', value: 'Add a missing expense, fee or adjustment directly from the reconcile screen.' },
      { label: 'History', value: 'Saved reconciliations record the date and balance you checked, so you can see when an account was last proven.' },
      { label: 'Does not change your records', value: 'Reconciliation only checks and records. It never silently edits transactions; you choose what to add or match.' },
    ],
    platforms: {
      web: {
        available: true,
        steps: [
          { title: 'Open Reconcile', detail: 'Choose the account and the statement date.' },
          { title: 'Enter the bank balance', detail: 'Copy the balance from your bank app or statement. The difference appears.' },
          { title: 'Match or add', detail: 'Tick the statement rows that match your entries, or add the missing ones.' },
          { title: 'Finish at zero', detail: 'When the difference is zero, save the reconciliation.' },
        ],
      },
      mobile: { available: true, steps: [{ title: 'Use Reconcile from the account', detail: 'Enter the bank balance and fix differences on the phone.' }] },
    },
    troubleshooting: [
      { problem: 'A small difference remains', fix: 'Look for bank charges (SMS fee, GST on charges) that you did not record, or a rounding or duplicate entry.' },
      { problem: 'I cannot find the matching bank line', fix: 'Check the date range and that the account is the same one — a transfer between two of your accounts posts on both sides.' },
    ],
    developer: {
      endpoints: ['GET /api/reconciliation/:accountId/summary', 'GET /api/reconciliation/:accountId/lines', 'POST /api/reconciliation/:accountId/complete', 'GET /api/reconciliation/:accountId/adjustment', 'POST /api/reconciliation/:accountId/undo'],
      files: ['backend/src/services/reconciliation.ts', 'backend/src/routes/reconciliation.ts', 'frontend/src/components/ReconcileTab.tsx'],
    },
    keywords: ['reconcile', 'reconciliation', 'match', 'bank balance', 'statement', 'difference'],
  },
  {
    id: 'reports',
    title: 'Reports and exports',
    group: 'Books and tax',
    eyebrow: 'Answers to “where did it go?” and “how am I doing?”',
    intro: [
      'Reports turn your transactions into answers. You pick a date range (this month, quarter, year or custom) and optionally compare it with the previous period. Every report can be downloaded as CSV or an Excel workbook so you can share it or keep it for your records.',
      'Because the books are double-entry, Fynd.Money can show real financial statements — profit and loss, balance sheet, cash flow and trial balance — not just pie charts. If the trial balance balances, the books are sound.',
    ],
    example:
      'For April to December, the profit-and-loss report shows salary income of ₹7,92,000, rent and living expenses of ₹5,12,860, and a net surplus of ₹2,79,140 (35% margin). Compared with the previous year, eating out rose by 22%, which prompts a look at the Food category.',
    facts: [
      { label: 'Profit and loss', value: 'Income minus expenses for the range, by category group, compared with the prior period if chosen.' },
      { label: 'Balance sheet', value: 'Assets, liabilities and equity on a chosen date; assets always equal liabilities plus equity.' },
      { label: 'Cash flow', value: 'Money in and out by month with a net line — helpful for irregular income.' },
      { label: 'Trial balance', value: 'Debit and credit totals for every account; equal totals prove the book is balanced.' },
      { label: 'Income vs expense', value: 'A monthly bar view and breakdown by category.' },
      { label: 'Exports', value: 'Download CSV or XLSX for any statement; print-friendly views are available too.' },
    ],
    platforms: {
      web: {
        available: true,
        steps: [
          { title: 'Open Reports', detail: 'Choose the date range or a shortcut such as This month or This year.' },
          { title: 'Switch between statements', detail: 'Use the tabs for profit and loss, balance sheet, cash flow and trial balance.' },
          { title: 'Turn on comparison', detail: 'Compare with the previous period to see what changed.' },
          { title: 'Export', detail: 'Choose CSV or XLSX and the file downloads.' },
        ],
      },
      mobile: { available: true, steps: [{ title: 'Open Insights › Reports', detail: 'View monthly income and expense breakdowns and category trends on the phone.' }] },
    },
    troubleshooting: [
      { problem: 'A category is missing from the P&L', fix: 'It may have no postings in the range, or it is an asset/liability category which belongs on the balance sheet.' },
      { problem: 'The trial balance shows unbalanced totals', fix: 'Very rare — it indicates a failed write. Check the Trash or recent failed imports and report it with the range and dates.' },
    ],
    developer: {
      endpoints: ['GET /api/reports/pnl', 'GET /api/reports/balance-sheet', 'GET /api/reports/cash-flow', 'GET /api/reports/trial-balance', 'POST /api/reports/export-csv', 'POST /api/reports/export-xlsx'],
      files: ['backend/src/routes/reports.ts', 'frontend/src/components/ReportsTab.tsx', 'frontend/src/components/IncomeExpenseTab.tsx'],
    },
    keywords: ['report', 'pnl', 'profit', 'balance sheet', 'cash flow', 'trial balance', 'export', 'excel', 'csv'],
  },
  {
    id: 'insights-search',
    title: 'Insights and search',
    group: 'Books and tax',
    eyebrow: 'Patterns without a spreadsheet',
    intro: [
      'The Insights tab looks across your history for helpful patterns: category trends month over month, where spending grew, your largest merchants, and what your average month looks like. It also shows net worth history and a breakdown by category.',
      'Search is the quick way to find one entry. Type part of a note, a category, a tag or an amount and filter by date, account or type. Results open the transaction directly so you can edit it.',
      'If you have configured an AI provider, the assistant can also summarise insights in plain sentences — that is covered in the AI assistant section.',
    ],
    example:
      'Before renewing a subscription, Divya searches for "Netflix" and sees it charged ₹649 on the 5th of every month for 14 months. One search turns into a decision to switch to a cheaper plan.',
    facts: [
      { label: 'Trends', value: 'Category comparisons across months, with the change in amount and percentage.' },
      { label: 'Top merchants', value: 'The notes or payees you spent the most with over the period.' },
      { label: 'Net worth history', value: 'The daily snapshot trend with the assets and liabilities that moved it most.' },
      { label: 'Search filters', value: 'Text, date range, account, type, category and tag.' },
      { label: 'From result to action', value: 'Click a result to open it; use the command palette for quick navigation.' },
    ],
    platforms: {
      web: { available: true, steps: [{ title: 'Open Insights', detail: 'Pick a period and a category to see trends.' }, { title: 'Use the search box or Ctrl/⌘ + K', detail: 'Type a word from the note, a tag or an amount.' }] },
      mobile: { available: true, steps: [{ title: 'Open Insights tab or the search bar', detail: 'Search the transaction list by text and filter by category.' }] },
    },
    developer: {
      endpoints: ['GET /api/search', 'GET /api/insights', 'GET /api/insights/digest', 'GET /api/analytics/overview'],
      files: ['backend/src/routes/insights.ts', 'backend/src/routes/analytics.ts', 'frontend/src/components/InsightsTab.tsx', 'frontend/src/pages/SearchPage.tsx'],
    },
    keywords: ['insights', 'analytics', 'trend', 'merchants', 'search', 'find'],
  },
  {
    id: 'tax',
    title: 'Tax helper: an estimate, not a filing',
    group: 'Books and tax',
    eyebrow: 'Old vs new regime, at a glance',
    intro: [
      'The Tax view reads your income and deduction accounts for an Indian financial year and estimates your income tax under both the old and new regimes. It uses versioned official slabs, the standard deduction and the rebate, and tells you which regime looks cheaper with the numbers you entered.',
      'You can fill in deductions in your tax profile (for example 80C investments, health insurance and home-loan interest) and choose a regime. Realised capital gains from investment sales are shown separately, and advance tax or TDS entries come from your postings.',
      'This is a planning estimate to help you set money aside. It does not file a return or replace a chartered accountant, and the rules can change between years.',
    ],
    example:
      'Anita earns ₹12,00,000 from salary and claims ₹1,50,000 under 80C and ₹25,000 for health insurance. For the financial year, the Tax page shows her taxable income under both regimes and an estimated saving from choosing the new regime. She also sees ₹12,000 of long-term capital gains from selling mutual funds in the year.',
    requirement: 'Income transactions tagged to income categories for the financial year, and your deduction figures. Nothing is sent anywhere; the page only calculates from your own data.',
    facts: [
      { label: 'Regimes', value: 'Compares old and new regimes side by side and shows the difference.' },
      { label: 'Financial year', value: 'April to March, matching Indian tax years.' },
      { label: 'Deductions', value: 'Saved in your tax profile and applied per regime; not every deduction is allowed in both.' },
      { label: 'Capital gains', value: 'Computed from investment sell trades and their cost; shown for the year.' },
      { label: 'Versioned rules', value: 'Slab tables are dated and documented so you can see which year’s rules were used.' },
      { label: 'Not filing', value: 'No returns are submitted and nothing is shared with any tax authority.' },
    ],
    platforms: {
      web: {
        available: true,
        steps: [
          { title: 'Open Tax', detail: 'Choose the financial year.' },
          { title: 'Fill your tax profile', detail: 'Enter deductions and pick a regime, then save.' },
          { title: 'Read the comparison', detail: 'See taxable income and estimated tax under both regimes, plus realised capital gains.' },
        ],
      },
      mobile: { available: true, steps: [{ title: 'Open Settings › Tax', detail: 'View the same estimate for the year.' }] },
    },
    faq: [
      { question: 'Can I file my return from here?', answer: 'No. Fynd.Money only estimates for planning. File with the official income-tax portal or your accountant.' },
      { question: 'Why is my estimate different from my accountant’s?', answer: 'The estimate uses simple account totals and the deductions you typed. Exemptions, perquisites, surcharge details and house-property rules are complex; use the estimate as a guide and your accountant’s number as final.' },
    ],
    developer: {
      summary: 'Tax tables and their sources are documented in docs/tax-governance.md and kept with the code so changes are reviewable.',
      endpoints: ['GET /api/tax/profile', 'PUT /api/tax/profile', 'GET /api/tax/summary', 'GET /api/tax/capital-gains'],
      files: ['backend/src/services/tax.ts', 'docs/tax-governance.md', 'frontend/src/components/TaxTab.tsx'],
    },
    keywords: ['tax', '80c', 'regime', 'slab', 'capital gains', 'deduction', 'estimate'],
  },
];
