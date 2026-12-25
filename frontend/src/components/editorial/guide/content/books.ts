import type { GuideFeature } from '../types';

export const BOOKS_FEATURES: GuideFeature[] = [
  {
    id: 'investments',
    title: 'Investments: holdings, trades and returns',
    group: 'Wealth and debt',
    eyebrow: 'Shares, mutual funds and more',
    intro: [
      'An investment account tracks what you own, stocks, mutual funds, ETFs, gold, fixed deposits, separate from the bank account that pays for them. Each time you buy or sell, Fynd.Money records the trade, the quantity and the price, and keeps the right cost and current value.',
      'Prices are refreshed in the background for symbols it can look up, and you can enter or update a price yourself for anything it cannot. The portfolio view brings together value, what you paid and the gain or loss, by holding and overall.',
      'Because investments are assets in the same books as everything else, net worth and your balance sheet include them automatically. Selling at a gain or loss also feeds the capital-gains view used by the tax helper.',
    ],
    example:
      'Nikhil adds an Investments account called "Zerodha". He buys 20 units of a mutual fund at ₹45 each for ₹900. The holding shows quantity 20, cost ₹900. When the price updates to ₹52, its value is ₹1,040 and the unrealised gain is ₹140. Later he sells 5 units at ₹52; the realised gain appears for tax and the remaining 15 units stay.',
    requirement: 'An investment account. For automatic prices, the symbol must match the provider’s naming (for example an NSE ticker with the exchange suffix where needed).',
    illustration: 'investments-fifo',
    facts: [
      { label: 'Trade types & computed avg price', value: 'Buy, sell, bonus, or split adjustments. Enter total amount and unit quantity in Quick Entry or Investments and average purchase price computes automatically (amount ÷ quantity).' },
      { label: 'Cost basis', value: 'Shows average cost and total invested per holding.' },
      { label: 'Prices', value: 'A daily background job refreshes quotes for known symbols; manual updates are always possible.' },
      { label: 'Returns', value: 'Unrealised gain (value minus cost) and realised gain from sales; portfolio totals and allocation by asset type.' },
      { label: 'Net worth', value: 'Investment value counts as an asset; the cash spent on it moved from another account, not lost.' },
      { label: 'Where the accounts live', value: 'Investment ledgers sit under the predefined Stock, Mutual Fund, ETF, Bond, Gold, Crypto or Other Investment categories.' },
      { label: 'Cash leg', value: 'A buy can take money from a bank ledger (cash leaves the bank, units arrive); a sell puts the sale amount back into a ledger and realises the gain.' },
    ],
    platforms: {
      web: {
        available: true,
        steps: [
          {
            title: 'Step 1, Add the investment account (ledger)',
            detail: 'Open Accounts and choose Add account. Pick type Investment and the category that fits, Stock, Mutual Fund, ETF, Bond, Gold, Crypto or Other Investment, name it after your broker (“Zerodha”, “Groww MF”) and enter the current value as the opening balance (or ₹0 if you will record the buys next).',
            links: [{ label: 'Ledgers and categories explained', id: 'accounts-categories' }],
          },
          {
            title: 'Step 2, Record a buy',
            detail: 'Open Investments, choose the account and choose Buy. Enter the symbol or fund name (for example a ticker, or the fund’s name if prices are entered by hand), quantity, price per unit, date and any charges. If you want the cash side recorded, pick the bank ledger it was paid from.',
            see: 'The holding appears with its quantity and cost (quantity × price + charges). The bank ledger balance drops by the amount paid; the investment ledger rises by the same value.',
          },
          {
            title: 'Step 3, Check prices and value',
            detail: 'The daily price job fills prices for symbols it recognises. For anything it cannot find, open the holding and type the current price by hand from your broker or fund page. The holding value, invested amount and unrealised gain refresh immediately.',
          },
          {
            title: 'Step 4, Record a sell',
            detail: 'Choose Sell on the holding, enter quantity, price and date, and choose the ledger that receives the money. Fynd.Money reduces the quantity, computes the realised gain or loss against your cost, and leaves the remaining units in place.',
          },
          {
            title: 'Step 5, Record bonus or split events',
            detail: 'Use the other movement types to adjust quantity without cash (for example a bonus issue or unit split) so the average cost and quantity stay right.',
          },
          {
            title: 'Step 6, Review the portfolio',
            detail: 'The portfolio view shows total value, total invested, unrealised and realised gains, and the split by asset type. Check that each holding’s value looks like your broker app before relying on the numbers.',
          },
        ],
        after:
          'Gains from selling are shown in the Tax helper’s capital-gains section. Consult a chartered accountant before acting on them; the helper is an estimate.',
      },
      mobile: {
        available: true,
        steps: [
          {
            title: 'Open the Investments tab',
            detail: 'Add a holding or trade; the Portfolio view shows current value and gains.',
          },
          {
            title: 'Add an investment from Accounts',
            detail: 'Use Add investment to create the account and first trade in one flow.',
          },
        ],
      },
    },
    troubleshooting: [
      { problem: 'The price is not updating automatically', fix: 'Check the symbol format. If the provider does not cover it, enter the price manually from your broker or fund page.' },
      { problem: 'My gain looks wrong after a partial sale', fix: 'Check the sell trade’s price and date. Capital gains use the recorded cost lots, so a missing buy trade changes the average.' },
      { problem: 'My net worth dropped after buying shares', fix: 'The bank ledger went down, but the investment ledger should have gone up by the same amount, check the buy linked a cash ledger and that its value is recorded. If the buy was entered with no cost, edit it.' },
    ],
    faq: [
      { question: 'Do I have to record the bank side of each trade?', answer: 'It is best, so your bank balance matches reality. You can also record the buy without a cash ledger and enter the ledger movement separately.' },
      { question: 'What symbol should I type?', answer: 'Use the exact symbol your broker or the quote source uses. For Indian shares that usually includes the exchange suffix such as .NS or .BO. If unsure, add it with a manual price, it always works.' },
    ],
    related: [
      { label: 'Net worth', id: 'networth' },
      { label: 'Tax helper and capital gains', id: 'tax' },
      { label: 'Ledgers and categories', id: 'accounts-categories' },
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
      'For a car loan or home loan, add the loan account and record each EMI as a payment from your bank to the loan. Fynd.Money splits it the way the lender does: part reduces the principal and part is interest expense. Credit cards work similarly, spending adds to what you owe, and paying the bill reduces it.',
      'A debt overview shows every money you owe in one place, with upcoming due dates and total interest still to pay.',
    ],
    example:
      'Sneha has a ₹2,40,000 car loan at 9.5% for four years. Her EMI is ₹6,030 on the 5th of each month. She adds the loan, marks it recurring, and each payment reduces the outstanding balance. The debt panel shows ₹1,18,000 left after two years and a projected payoff month.',
    requirement: 'The loan amount, interest rate, start date and tenure (or the EMI amount) from your lender’s statement.',
    illustration: 'debts-emi',
    facts: [
      { label: 'Loans', value: 'Track principal, rate, tenure, EMI, due day and the amortisation schedule.' },
      { label: 'Credit cards', value: 'Track outstanding, credit limit, statement day and due date. Card spending goes to expense categories; the bill payment only clears the debt.' },
      { label: 'EMI split', value: 'Each payment can split into principal (reduces what you owe) and interest (an expense), so reports show the real cost of borrowing.' },
      { label: 'Prepayment', value: 'Add an extra payment and see the loan close earlier or the EMI drop, depending on your lender.' },
      { label: 'Due reminders', value: 'Upcoming due dates show in the forecast and send notifications.' },
      { label: 'Locked categories', value: 'Loan and Mortgage sit under the predefined Loan/Mortgage categories, and Credit Card under the predefined Credit Card category, so net worth reads them correctly.' },
    ],
    platforms: {
      web: {
        available: true,
        steps: [
          {
            title: 'Step 1, Add the debt account',
            detail: 'Open Debts (or Accounts) and choose Add loan or Add credit card. For a loan pick Loan or Mortgage; for a card pick Credit Card.',
          },
          {
            title: 'Step 2, Enter the terms',
            detail: 'For a loan: original amount, interest rate, start date, tenure in months or the EMI amount, and the due day of the month. For a credit card: credit limit, statement day, due day and the current outstanding balance.',
            see: 'The loan shows its outstanding amount, the next due date and the monthly EMI. The card shows what you owe and how much limit is free.',
          },
          {
            title: 'Step 3, Record an EMI payment',
            detail: 'Choose Pay on the debt (or add a transaction of the right type). Pick the bank ledger the EMI leaves from. Fynd.Money splits the payment into interest (an expense category such as Interest) and principal (reduces what you owe).',
            links: [{ label: 'Why both sides are recorded', id: 'what-is-fynd-money' }],
          },
          {
            title: 'Step 4, Make it automatic',
            detail: 'Turn on recurring for the EMI on its due day so each month is recorded without retyping; or add a draft-confirm rule if the amount varies.',
            links: [{ label: 'Recurring rules', id: 'recurring' }],
          },
          {
            title: 'Step 5, Pay extra (prepayment)',
            detail: 'Choose Prepay (or add an extra payment) and enter the amount. The schedule updates to show an earlier payoff; some lenders reduce the EMI instead, the panel tells you which assumption it uses.',
          },
          {
            title: 'Step 6, Spend and pay with a credit card',
            detail: 'Record card purchases as ordinary expenses from the card ledger to the category. When the bill arrives, pay from your bank ledger to the card ledger, that payment is a transfer that clears debt, not a second expense.',
          },
        ],
        after:
          'The debt overview lists every loan and card with outstanding amounts, due dates and the interest still to pay. Due dates also appear in the forecast.',
      },
      mobile: {
        available: true,
        steps: [
          {
            title: 'Open the Debts tab',
            detail: 'See loans and cards with outstanding amounts; tap one to pay, prepay or check the schedule.',
          },
        ],
      },
    },
    troubleshooting: [
      { problem: 'My credit card spending shows up as debt and expense, is that double counting?', fix: 'No. The expense is the purchase, and the card balance is what you owe. Paying the card moves money from your bank to clear the debt and is not a second expense.' },
      { problem: 'The loan balance does not match the bank app', fix: 'Check the interest rate and start date. Adjust the opening balance or record a small adjustment for the difference.' },
      { problem: 'My EMI is showing entirely as interest (or principal)', fix: 'Check the payment was recorded with the Pay action on the debt so the split is calculated; a plain transfer from the bank to the loan account reduces only the balance.' },
    ],
    faq: [
      { question: 'What is principal vs interest?', answer: 'Principal is the money you borrowed; interest is the lender’s charge. Each EMI contains some of each, early EMIs are mostly interest, later ones mostly principal.' },
      { question: 'Can I track a friend’s loan I lent out?', answer: 'A loan you gave to someone is money owed to you, record it under the Receivable category, or as a split with that person.' },
    ],
    related: [
      { label: 'Net worth', id: 'networth' },
      { label: 'Recurring rules', id: 'recurring' },
      { label: 'Ledgers and categories', id: 'accounts-categories' },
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
      'Fynd.Money takes a daily snapshot in the background so the trend has history even on days you do not open the app. Every card and chart is interactive: tap Assets or Net Worth to see exact contributing ledgers, and tap Cash Flow to inspect underlying transactions directly.',
      'Cards on the dashboard can be reordered and hidden so the numbers you check most are first.',
    ],
    illustration: 'networth-drilldown',
    example:
      'On 1 December: bank balances ₹84,000, investments ₹1,12,000, cash ₹1,500, minus credit card ₹6,200 and car loan ₹2,40,000 = a net worth of −₹48,700. By 31 December the loan is ₹2,34,000 after the EMI and the bank balance has grown, so the trend line rises even though a big expense happened mid-month.',
    facts: [
      { label: 'Snapshot job', value: 'Stores one net worth value per day so the chart has history.' },
      { label: 'Breakdown', value: 'Assets (bank, cash, investments, property) and liabilities (cards, loans) listed separately.' },
      { label: 'Overview cards', value: 'Monthly income and spending, budget progress, upcoming bills, goals and recent transactions.' },
      { label: 'Customise', value: 'Show, hide and reorder the overview cards; the layout is remembered per user.' },
      { label: 'Date range', value: 'Switch the trend between recent months and the whole history.' },
      { label: 'What is counted', value: 'Asset ledgers add, liability ledgers subtract; income and expense ledgers are not part of net worth themselves, only their effect on assets.' },
    ],
    platforms: {
      web: {
        available: true,
        steps: [
          {
            title: 'Read the top of the Overview',
            detail: 'After sign-in the Home/Overview screen shows net worth with its trend line. Click the number to open the breakdown: every asset and liability ledger with its balance.',
          },
          {
            title: 'See the month at a glance',
            detail: 'Cards below show this month’s income and spending, budget bars, what is safe to spend, upcoming recurring bills, goal progress and recent transactions.',
          },
          {
            title: 'Reorder or hide cards',
            detail: 'Use the customise control on the overview to drag cards into the order you like or hide ones you do not use. The layout is saved for your account.',
          },
          {
            title: 'Change the time range',
            detail: 'Switch the net-worth trend between recent months and the whole history to see the direction over time.',
          },
        ],
      },
      mobile: {
        available: true,
        steps: [
          {
            title: 'Open the Home tab',
            detail: 'Net worth, safe to spend, budget bars and recent activity are on one scrollable screen. Tap net worth to see the breakdown.',
          },
        ],
      },
    },
    troubleshooting: [
      { problem: 'Net worth jumped or dropped suddenly', fix: 'Open the breakdown and compare with the day before. Usually a big transfer, a new loan, or an account was added with an opening balance on that day.' },
      { problem: 'The trend chart is empty for earlier months', fix: 'Snapshots only exist from when the account started (and from when the daily job first ran). History builds one day at a time.' },
    ],
    faq: [
      { question: 'Is my car or house included?', answer: 'Only if you create a Property or Vehicle asset ledger and enter its value. Fynd.Money does not guess values for physical things.' },
      { question: 'Does spending reduce net worth?', answer: 'Yes: an expense lowers a bank or cash ledger, so assets fall. A transfer between your own ledgers does not change net worth.' },
    ],
    related: [
      { label: 'Investments', id: 'investments' },
      { label: 'Debts, loans and credit cards', id: 'debts' },
      { label: 'Balance sheet report', id: 'reports' },
    ],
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
    requirement: 'A statement file, CSV, XLSX (Excel), or OFX. Legacy .xls must first be saved as .xlsx or CSV. Each row needs a date and an amount.',
    illustration: 'import-reconcile',
    examples: [
      {
        label: 'A simple CSV with debit and credit columns (save as october.csv)',
        code: `date,description,debit,credit,balance
2026-10-01,Opening Balance,,48200.00
2026-10-01,UPI/SWIGGY,320.00,47880.00
2026-10-02,NEFT/SALARY,85000.00,132880.00
2026-10-03,ATM WITHDRAWAL,2000.00,130880.00
2026-10-05,RENT PAYMENT,18000.00,112880.00`,
      },
      {
        label: 'The same rows on the phone (on-device account CSV format)',
        code: `Name,Group,Type,Opening balance
HDFC Salary,Savings,Asset,48200
SBI Savings,Savings,Asset,15000
Pocket Cash,Cash,Asset,1200`,
      },
    ],
    facts: [
      { label: 'Formats', value: 'CSV, XLSX and OFX are read. The app also offers a template spreadsheet.' },
      { label: 'Column mapping', value: 'Match your bank’s column names to date, description, amount or separate debit/credit columns.' },
      { label: 'Duplicate protection', value: 'Rows that match an existing transaction, or repeat in the same file, are flagged and skipped by default.' },
      { label: 'Ignored rows', value: 'Mark rows to skip, for example opening-balance lines or reversed entries.' },
      { label: 'Rules', value: 'Save rules that categorise and tag rows by matching the description, then reuse them on the next statement.' },
      { label: 'Large files', value: 'A row limit applies per statement for safety; split very large files or import month by month.' },
      { label: 'Reconciliation built in', value: 'The same preview can match statement rows to transactions you already recorded instead of creating duplicates.' },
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
          {
            title: 'Step 1, Download the statement from your bank',
            detail: 'In your bank or card app or net-banking site, open the account statement and choose Download as CSV, Excel or OFX for the period you want (for example one month). Save it on the computer.',
            see: 'The file usually has columns such as Date, Narration/Description, Withdrawal (debit), Deposit (credit) and Balance.',
          },
          {
            title: 'Step 2, Open Import and pick the account',
            detail: 'In the transactions area choose Import. Upload the file and choose the ledger (for example “HDFC Salary”) the statement belongs to.',
          },
          {
            title: 'Step 3, Map the columns',
            detail: 'For each required field, choose the column from your file: date, description and either a single amount or separate debit and credit columns. If the dates are ambiguous (for example 03/04/2026), pick the day/month order so March 4 is read correctly. Save the mapping for this bank if you will import again.',
            see: 'The preview table shows the first rows as they will be imported. Amounts in the debit column should become money out and credit money in.',
          },
          {
            title: 'Step 4, Add rules to categorise in bulk',
            detail: 'Create rules such as: description contains “SWIGGY” → category Food, ledger Zomato, tag Food-delivery; description contains “SALARY” → income category Salary. Rules apply to matching rows in the preview and are remembered for the next statement.',
          },
          {
            title: 'Step 5, Review the preview',
            detail: 'Check categories, unmark any row you want skipped (for example Opening Balance or a reversed entry), and confirm that duplicates are excluded, the screen shows how many matched existing transactions or repeat inside the file.',
          },
          {
            title: 'Step 6, Confirm',
            detail: 'Choose Confirm import. The summary reports how many transactions were created, matched and skipped. Open the account to check the closing balance matches the statement.',
            links: [
              { label: 'Reconciliation next steps', id: 'reconciliation' },
              { label: 'Statement import via the MCP tools', id: 'mcp' },
            ],
          },
        ],
        after:
          'If a statement has both debit and credit columns, map them separately so money out and money in get the right sign. On a credit card statement, purchases are treated as spending (you owe more) and payments as reducing the debt.',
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
      { problem: 'The imported balance does not match the bank', fix: 'Check the opening balance line was ignored and that a debit/credit file was not mapped into a single amount column. Add a missing opening balance on the ledger if needed, then reconcile.' },
    ],
    faq: [
      { question: 'Will importing the same statement twice double my spending?', answer: 'No. Rows that match transactions already in the book are flagged as duplicates and skipped by default.' },
      { question: 'Can I import a credit card statement?', answer: 'Yes. Choose the card ledger. Purchases increase what you owe (counted as your spending in the categories rules give them), and a payment to the card reduces the debt.' },
      { question: 'How do I fix a wrong category after import?', answer: 'Search the description, select the rows and recategorise, or create a rule and re-import next month. You can also edit each transaction.' },
    ],
    related: [
      { label: 'Reconciliation', id: 'reconciliation' },
      { label: 'Recording transactions', id: 'transactions' },
      { label: 'Connect AI tools with MCP', id: 'mcp' },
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
      'Reconciliation is a simple check: compare Fynd.Money’s balance for an account with the balance your bank shows. If they match, you are done. If not, the gap is usually a missing transaction, a cash withdrawal you forgot, a bank fee, or a payment you typed twice.',
      'Open Reconciliation, choose the account and enter the bank’s balance and date. Fynd.Money shows your balance, the difference, and the uncleared or unmatched items since the last check. Match bank-statement lines to your entries, add what is missing, and finish when the difference reaches zero.',
      'You can import the statement in the same flow or before it; reconciliation then helps you match those statement rows against what you already recorded.',
    ],
    example:
      'At month-end Ravi’s bank shows ₹61,240 but Fynd.Money shows ₹61,490, a difference of ₹250. He opens Reconciliation and sees ₹250 was a late pizza order he never entered. He adds the expense, the difference becomes zero, and he ticks off and saves the reconciliation.',
    requirement: 'An account with a recent statement or app balance to compare against. Do this monthly, ideally when the statement arrives.',
    facts: [
      { label: 'Difference meter', value: 'Shows your ledger balance minus the bank balance, and updates as you match or add items.' },
      { label: 'Statement matching', value: 'Statement rows line up next to your entries so you can confirm which ones correspond.' },
      { label: 'Adjustments', value: 'Add a missing expense, fee or adjustment directly from the reconcile screen.' },
      { label: 'History', value: 'Saved reconciliations record the date and balance you checked, so you can see when an account was last proven.' },
      { label: 'Does not change your records', value: 'Reconciliation only checks and records. It never silently edits transactions; you choose what to add or match.' },
      { label: 'Undo', value: 'A saved reconciliation can be undone if you need to correct it.' },
    ],
    platforms: {
      web: {
        available: true,
        steps: [
          {
            title: 'Step 1, Open Reconcile',
            detail: 'Open Reconciliation and choose the bank, cash or card ledger you want to check, and the statement date (for example the last day of the month).',
          },
          {
            title: 'Step 2, Enter the bank balance',
            detail: 'Open your bank app or statement and copy the balance on that date into “Bank balance”. Fynd.Money shows its own balance and the difference immediately.',
            see: 'Example: books show ₹61,490 and the bank says ₹61,240, so the difference reads −₹250.',
          },
          {
            title: 'Step 3, Match statement rows to your entries',
            detail: 'If you imported or have the statement lines, tick the ones that match your existing transactions. Matched entries are marked as cleared and drop out of the difference.',
          },
          {
            title: 'Step 4, Add what is missing',
            detail: 'For each unexplained gap, use Add on the reconcile screen to record the missing expense, income, fee or adjustment straight into the right category. In the example Ravi adds the ₹250 pizza expense and the difference becomes ₹0.',
          },
          {
            title: 'Step 5, Finish at zero',
            detail: 'When the difference is zero, save the reconciliation. It is recorded with today’s date and the matched balance so future statements start from here.',
          },
        ],
        after:
          'You can undo the last reconciliation if it was saved by mistake. Reconciling monthly takes a minute and stops small errors from piling up.',
      },
      mobile: {
        available: true,
        steps: [
          { title: 'Use Reconcile from the account', detail: 'Open the account, choose the reconcile option, enter the bank balance and fix differences on the phone.' },
        ],
      },
    },
    troubleshooting: [
      { problem: 'A small difference remains', fix: 'Look for bank charges (SMS fee, GST on charges) that you did not record, or a rounding or duplicate entry.' },
      { problem: 'I cannot find the matching bank line', fix: 'Check the date range and that the account is the same one, a transfer between two of your accounts posts on both sides.' },
      { problem: 'My balance changed after I added one missing item', fix: 'Adding a missing transaction always moves the difference by its amount; continue until the meter reaches zero.' },
    ],
    faq: [
      { question: 'How often should I reconcile?', answer: 'Once a month per active bank account and card, as soon as the statement arrives. Do it after each statement import.' },
      { question: 'Do I need to import the statement first?', answer: 'No. Many people reconcile by entering the bank’s closing balance and adding missing entries. Importing the statement first gives you the statement rows to match against.' },
    ],
    related: [
      { label: 'Statement import', id: 'imports' },
      { label: 'Recording transactions', id: 'transactions' },
      { label: 'Trial balance report', id: 'reports' },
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
      'Because the books are double-entry, Fynd.Money can show real financial statements, profit and loss, balance sheet, cash flow and trial balance, not just pie charts. On mobile, reports group by category first with expandable accordions so you can tap any category subtotal to see every ledger inside it.',
    ],
    illustration: 'reports-tax',
    example:
      'For April to December, the profit-and-loss report shows salary income of ₹7,92,000, rent and living expenses of ₹5,12,860, and a net surplus of ₹2,79,140 (35% margin). Compared with the previous year, eating out rose by 22%, which prompts a look at the Food category.',
    facts: [
      { label: 'Profit and loss', value: 'Income minus expenses for the range, by category group, compared with the prior period if chosen.' },
      { label: 'Balance sheet', value: 'Assets, liabilities and equity on a chosen date; assets always equal liabilities plus equity.' },
      { label: 'Cash flow', value: 'Money in and out by month with a net line, helpful for irregular income.' },
      { label: 'Trial balance', value: 'Debit and credit totals for every account; equal totals prove the book is balanced.' },
      { label: 'Income vs expense', value: 'A monthly bar view and breakdown by category.' },
      { label: 'Exports', value: 'Download CSV or XLSX for any statement; print-friendly views are available too.' },
    ],
    platforms: {
      web: {
        available: true,
        steps: [
          {
            title: 'Step 1, Open Reports and choose a range',
            detail: 'Open Reports and pick the date range or a shortcut such as This month or This year. Every report below uses the same range.',
          },
          {
            title: 'Step 2, Read each statement',
            detail: 'Use the tabs: Profit and loss shows income minus expenses and your surplus; Balance sheet shows assets, liabilities and equity on the end date; Cash flow shows money in and out by month; Trial balance shows debit and credit totals for every ledger.',
          },
          {
            title: 'Step 3, Turn on comparison',
            detail: 'Tick Compare with previous period to see what rose or fell, in rupees and percent. Use it to spot a category that grew.',
          },
          {
            title: 'Step 4, Export',
            detail: 'Choose CSV for spreadsheets or XLSX for an Excel workbook. The file downloads, and the print view gives a clean page for a folder or an accountant.',
          },
        ],
        after:
          'Income and expense categories appear on the profit-and-loss statement; asset, liability and equity ledgers appear on the balance sheet, not the P&L.',
      },
      mobile: {
        available: true,
        steps: [{ title: 'Open Insights › Reports', detail: 'View monthly income and expense breakdowns and category trends on the phone.' }],
      },
    },
    troubleshooting: [
      { problem: 'A category is missing from the P&L', fix: 'It may have no postings in the range, or it is an asset/liability category which belongs on the balance sheet.' },
      { problem: 'The trial balance shows unbalanced totals', fix: 'Very rare, it indicates a failed write. Check the Trash or recent failed imports and report it with the range and dates.' },
      { problem: 'My export opens with amounts shown as text', fix: 'Use the XLSX option for Excel; in CSV, amounts are plain numbers and may need the column set to number format.' },
    ],
    faq: [
      { question: 'What is the difference between profit and cash flow?', answer: 'Profit counts money earned and spent in the period; cash flow counts money actually arriving in and leaving your ledgers. A loan repayment lowers cash but is not an expense.' },
      { question: 'Why do assets equal liabilities plus equity on the balance sheet?', answer: 'Because every transaction was recorded on two sides. It is the test that the books are complete.' },
    ],
    related: [
      { label: 'How Fynd.Money keeps books', id: 'what-is-fynd-money' },
      { label: 'Insights and search', id: 'insights-search' },
      { label: 'Tax helper', id: 'tax' },
      { label: 'Backups, export and restore', id: 'backup' },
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
      'If you have configured an AI provider, the assistant can also summarise insights in plain sentences, that is covered in the AI assistant section.',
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
      web: {
        available: true,
        steps: [
          {
            title: 'Step 1, Open Insights',
            detail: 'Open Insights, pick a period (this month, last 6 months, this year) and optionally a category to see the trend, top merchants and average month.',
          },
          {
            title: 'Step 2, Search for one thing',
            detail: 'Open Search or press Ctrl + K (⌘ + K on Mac) and type a word from the note, a merchant, a tag or an amount. Add filters for date range, account, type or category to narrow down.',
          },
          {
            title: 'Step 3, Act on a result',
            detail: 'Click a result to open the transaction, edit it or see its history. Use the tag shown to search for the same group again.',
          },
        ],
      },
      mobile: {
        available: true,
        steps: [
          { title: 'Open the Insights tab or the search bar', detail: 'Search the transaction list by text and filter by category.' },
        ],
      },
    },
    troubleshooting: [
      { problem: 'Search finds nothing for a merchant name', fix: 'Search looks at notes, categories and tags. If you did not type the shop’s name on the transaction, the import description may hold it, try a shorter part of the word.' },
      { problem: 'Top merchants look noisy', fix: 'Merchants come from transaction notes. Keep notes short and consistent (“Swiggy lunch”, “BigBasket”) to get cleaner totals.' },
    ],
    faq: [
      { question: 'Does Insights include drafts?', answer: 'No. Like reports and budgets, it reads posted transactions only.' },
    ],
    related: [
      { label: 'Reports and exports', id: 'reports' },
      { label: 'Search, shortcuts and privacy mask', id: 'shortcuts-privacy' },
      { label: 'The built-in AI assistant', id: 'ai-assistant' },
    ],
    developer: {
      endpoints: ['GET /api/search', 'GET /api/insights', 'GET /api/insights/digest', 'GET /api/analytics/overview'],
      files: ['backend/src/routes/insights.ts', 'backend/src/routes/analytics.ts', 'frontend/src/components/InsightsTab.tsx', 'frontend/src/components/editorial/guide/GuideShell.tsx'],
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
          {
            title: 'Step 1, Record income for the year',
            detail: 'Make sure salary, freelance or business income is recorded as Income transactions into your bank ledger using income categories (Salary, Freelance, Business, Interest, Dividend and so on). The Tax view reads those postings for April to March.',
            links: [{ label: 'Income transactions', id: 'transactions' }],
          },
          {
            title: 'Step 2, Open Tax and choose the financial year',
            detail: 'Open Tax and pick the financial year (for example 2026–27, which runs 1 April 2026 to 31 March 2027).',
          },
          {
            title: 'Step 3, Fill your tax profile',
            detail: 'Enter the deduction amounts you have proof for, 80C investments, health insurance premium (80D), home-loan interest (24), education loan, NPS, donations, and save. Choose a regime to see it highlighted.',
          },
          {
            title: 'Step 4, Read the comparison',
            detail: 'The page shows taxable income and estimated tax under both the old and the new regime side by side, with the difference, plus your realised capital gains from investment sales for the year.',
            links: [{ label: 'Recording sells and cost', id: 'investments' }],
          },
          {
            title: 'Step 5, Plan, do not file',
            detail: 'Use the estimate to decide how much to set aside each month. When filing, give your accountant your exported reports and the official documents, the page does not file and nothing is sent to any tax authority.',
          },
        ],
      },
      mobile: {
        available: true,
        steps: [{ title: 'Open Settings › Tax', detail: 'View the same estimate for the year.' }],
      },
    },
    troubleshooting: [
      { problem: 'My income is much higher than the statement shows', fix: 'Check the income was recorded as Income transactions (not transfers or opening balances) in the right financial-year dates, with income categories.' },
      { problem: 'Deductions I entered are not reducing the tax', fix: 'Some deductions are allowed only in the old regime. Check which regime is selected and read the note by the field.' },
    ],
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
