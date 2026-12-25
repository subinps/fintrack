import type { GuideFeature } from '../types';

export const MONEY_FEATURES: GuideFeature[] = [
  {
    id: 'budgets',
    title: 'Budgets: give every rupee a limit',
    group: 'Everyday money',
    eyebrow: 'Spending limits that watch themselves',
    intro: [
      'A budget is a limit you set for a category or specific ledgers over a period, usually a month, for example ₹12,000 for Food. When you select a category, tracking is dynamic: any new ledger added under that category is tracked automatically, so a new “Zomato” ledger under Food counts towards the Food budget without editing anything.',
      'Unlike a note in a diary, a budget updates itself from your transactions. It also knows whether you are spending faster than the month is passing: by the 15th of a 30-day month you should be near half, not 90%.',
      'Budgets can roll over unused money to the next period, warn you at a chosen percentage, and appear as alerts in the notification bell, as push notifications on the phone and by email when your server has email settings.',
      'A budget is only as good as its category: if it does not change when you record a spend, check you are posting to an expense category that the budget covers, and that the transaction is posted rather than a draft.',
    ],
    example:
      'Food budget: ₹12,000 for December, alerts at the default 50%, 80% and 100%. By 18 December Meera has spent ₹7,800, 65% used while 58% of the month has passed. At ₹9,600 (80%) Fynd.Money sends a budget alert; she switches from eating out to cooking for the last week and finishes ₹400 under budget.',
    requirement: 'At least one expense category and some transactions in it. Budgets look at posted transactions only, not drafts.',
    facts: [
      { label: 'Period', value: 'Weekly, Monthly (the default), Quarterly, Yearly or a Custom date range.' },
      { label: 'Alert thresholds', value: 'Up to six percentages where an alert should fire; the defaults are 50%, 80% and 100% of the limit.' },
      { label: 'Rollover', value: 'Optionally carry what is left (or what went over) into the next period.' },
      { label: 'Progress at a glance', value: 'The card shows spent, remaining, percent used and how far through the period you are.' },
      { label: 'Notifications', value: 'In-app bell, push on the phone, and email through the background budget-alert job when email is configured on your server.' },
      { label: 'Safe to spend', value: 'The overview combines your remaining budgets with upcoming recurring bills to show what is genuinely free to spend.' },
      { label: 'What counts', value: 'Only posted Expense transactions on categories (or ledgers inside them) that the budget covers. Transfers and income never count.' },
    ],
    diagram: {
      title: 'How a budget reacts to one transaction',
      caption: 'Set the limit once; the rest happens as you record spending.',
      nodes: [
        { label: 'Limit set: Food ₹12,000', detail: 'Category Food · month of December · alert at 80%' },
        { label: 'Transaction: ₹320 groceries', detail: 'Posted to Food from your bank account' },
        { label: 'Spent becomes ₹7,800', detail: '38% left · bar turns amber near the threshold' },
        { label: 'Crossing 80% or 100%', detail: 'In-app, push and (if configured) email alerts' },
      ],
    },
    platforms: {
      web: {
        available: true,
        headline: 'On the web',
        steps: [
          {
            title: 'Step 1, Open Budgets and start a budget',
            detail: 'Open Budgets from the main navigation and choose Add budget. A form opens with the current month already selected.',
          },
          {
            title: 'Step 2, Pick what the budget covers',
            detail: 'Choose a category, for example Food. Every ledger under Food (including any Zomato or Swiggy ledger you added) is counted. If you prefer a single ledger inside a category, pick that ledger instead.',
            links: [{ label: 'How categories group ledgers', id: 'accounts-categories' }],
          },
          {
            title: 'Step 3, Enter the monthly limit',
            detail: 'Type the amount, for example 12000 for Food. The budget card previews how much you have already spent this month against that number.',
          },
          {
            title: 'Step 4, Set the alert thresholds',
            detail: 'Choose the percentages at which you want an alert: the defaults are 50%, 80% and 100%, and you can keep up to six. Leave them as they are if you do not care to tune them.',
          },
          {
            title: 'Step 5, Decide about rollover',
            detail: 'Turn Rollover on if unspent money should carry into next month (and overspending should reduce next month’s allowance). Leave it off for a simple fresh monthly limit.',
          },
          {
            title: 'Step 6, Save and watch the period',
            detail: 'Save. The card shows spent, remaining, percentage and pace for the chosen month. Use the period selector to switch months or the weekly view to see the last 7 days.',
            see: 'The bar is green when you are on pace, amber near the threshold and red when over. Each new posted expense in the category updates it immediately.',
          },
          {
            title: 'Step 7, Edit or remove later',
            detail: 'Open a budget and choose Edit to change the limit, threshold or rollover. Deleting a budget stops tracking from that point; the transactions themselves are untouched.',
          },
        ],
        after:
          'Budgets that cover several categories with income awareness are Budget plans. For a single category, this simple budget is all you need.',
      },
      mobile: {
        available: true,
        headline: 'On the phone',
        steps: [
          {
            title: 'Open the Plan tab',
            detail: 'Budgets are listed with progress bars. Tap one to see spent, remaining and what is left for the rest of the period.',
          },
          {
            title: 'Add a budget',
            detail: 'Tap +, choose the category and type the limit. Tap Save. Alerts arrive as push notifications once you allow notifications.',
          },
          {
            title: 'Change or pause a budget',
            detail: 'Tap a budget to edit its limit or alert percentage; swipe or use the menu to remove it.',
          },
        ],
      },
    },
    troubleshooting: [
      { problem: 'The budget shows spending that is not mine this month', fix: 'Check the period selector. A transaction dated in another month belongs there; rollover can also carry a balance in.' },
      { problem: 'No alert arrived', fix: 'Alerts appear in the notification bell first. Push needs notification permission on the phone; email needs SMTP settings on your server.' },
      { problem: 'Budget is not changing as I add expenses', fix: 'Only posted transactions count. Drafts do not affect budgets until you post them. Also check the expense’s category is the one the budget covers.' },
      { problem: 'A new bank ledger is not counted in my budget', fix: 'A budget on a category tracks every ledger under that category. A budget on one specific ledger only tracks that ledger, switch the budget to the category if you want all of them.' },
    ],
    faq: [
      { question: 'Can one budget cover several categories?', answer: 'Budget plans group budgets (for example all Transport categories) under one income-aware plan; a simple budget targets one category.' },
      { question: 'What happens if I go over?', answer: 'The bar turns red and you can see the overshoot. If rollover is on, the overspend reduces the next period’s allowance.' },
      { question: 'Does a refund count against my budget?', answer: 'A refund recorded as Income under Refund does not reduce the category’s spending. If you want to net it, edit or delete the original expense instead.' },
      { question: 'What does “safe to spend” mean?', answer: 'It is your money left after remaining budget allowances and upcoming recurring bills are set aside, roughly what you can spend today without breaking a plan.' },
    ],
    related: [
      { label: 'Budget plans', id: 'budget-plans' },
      { label: 'Recurring bills and the forecast', id: 'recurring' },
      { label: 'Ledgers and categories', id: 'accounts-categories' },
      { label: 'Notifications', id: 'notifications' },
    ],
    developer: {
      endpoints: ['GET /api/budgets', 'POST /api/budgets', 'PATCH /api/budgets/:id', 'GET /api/budgets/summary'],
      files: ['backend/src/routes/budgets.ts', 'backend/src/jobs/budget-alerts.ts', 'frontend/src/components/BudgetsTab.tsx'],
    },
    keywords: ['budget', 'limit', 'alert', 'rollover', 'envelope', 'spending'],
  },
  {
    id: 'budget-plans',
    title: 'Budget plans: divide your income into lines',
    group: 'Everyday money',
    eyebrow: 'Income-aware budgeting',
    intro: [
      'A budget plan looks at your income for a period and divides it into lines, a line for Rent, a line for Food, a line for Savings. Where a simple budget gives one category a limit, a plan shows the whole month at once: what is earned, what is planned for each line, what has been spent so far and what is left.',
      'You choose a mode: Percent (each line is a share of income), Fixed (each line a rupee target), or Hybrid (some lines as a percentage, others fixed). Lines can be grouped under a parent line (for example Needs → Rent, Groceries, Bills) and each line can carry its own rollover setting with an optional cap.',
      'A plan is live: its numbers come from the posted transactions in the plan window, so there is nothing to apply. A background check raises a warning when a line crosses a threshold and shows it in the plan; you can also acknowledge a warning once you have dealt with it.',
    ],
    example:
      'Kavya earns about ₹80,000 a month. She makes a Percent plan for January with a parent line “Needs” and children Rent 25%, Groceries 15%, Bills 10%; a line “Wants, eating out” at 10%; and “Savings” at 20%. Small totals show ₹56,000 of ₹80,000 planned and ₹24,000 still unallocated. On the 20th the eating-out line is at 115% of its share, so the plan flags a warning for that line while Rent and Groceries stay green.',
    requirement: 'No transactions are needed to build the plan; its status fills in as you spend. A monthly income figure from your books makes the suggested amounts more useful.',
    facts: [
      { label: 'Modes', value: 'Percent (line = % of income), Fixed (line = rupee target), Hybrid (each line can be either).' },
      { label: 'Periods', value: 'Weekly, Monthly, Yearly or a Custom start and end date. Anchored to a month (for example 2026-01) so previous periods are kept for comparison.' },
      { label: 'A line', value: 'A name, one or more expense categories or accounts it covers, and either a percentage or a rupee target. Up to 100 lines; lines can be nested under a parent.' },
      { label: 'Rollover', value: 'A plan default and per-line setting; a line may cap how much can carry over.' },
      { label: 'Comparison with past months', value: 'Shows how far through the period you are and how much of the income is allocated; the plan dial shows spent, target and remaining.' },
      { label: 'Warnings', value: 'Raised per line and month when a line crosses its warning levels (for example 80% and 100%). Acknowledge a warning to mark it as handled.' },
      { label: 'Weekly spine', value: 'If you are paid weekly, enter each week’s take-home and the plan spreads it across the weeks of the month.' },
      { label: 'Webhooks', value: 'A signed budget.threshold webhook can be configured and test-sent to your own HTTPS address. Warning-triggered delivery is not active yet, so do not rely on it for alerts.' },
      { label: 'Not the same as Budgets', value: 'Simple budgets (Budgets) track one category with a limit and alerts. A plan is a bigger, income-based view of all lines together. You can use both.' },
    ],
    platforms: {
      web: {
        available: true,
        steps: [
          {
            title: 'Step 1, Create the plan',
            detail: 'In the Budgets area choose the plan view and New plan. Give it a name (for example “Monthly plan”), pick the period (Monthly is the default) and the mode: Percent, Fixed or Hybrid. The anchor month decides the first month the plan applies to.',
            links: [{ label: 'When to use a simple budget instead', id: 'budgets' }],
          },
          {
            title: 'Step 2, Add your lines',
            detail: 'Add a line for each part of your budget: name it, choose the categories or accounts it covers, then enter its share as a percentage (for Percent/Hybrid) or its rupee target (Fixed/Hybrid). For example “Rent” → category Rent → 25% of income.',
            see: 'The header updates live: income, planned total, spent, remaining and the share of income allocated.',
          },
          {
            title: 'Step 3, Group lines under parents (optional)',
            detail:
              'Click “Add sub-line” on any top-level line to split it into smaller caps (for example Food & Dining → Groceries ₹9,000 + Dining Out ₹6,000). A parent can either be folder-only (no accounts selected — leave its target at ₹0 to auto-sum its sub-lines) or track a broad category/account list. When a parent already tracks specific accounts or categories, its sub-line picker defaults to showing only those accounts (with a “Show all” toggle if you want to pick outside it). Spending rolls up automatically with no double-counting, and only top-level lines count toward 100% of your income.',
          },
          {
            title: 'Step 3b, Using multiple budget plans',
            detail:
              'You can create more than one plan (for example a Monthly household plan, a Travel budget, or a Yearly fixed-costs plan). Whenever you have two or more plans, a plan switcher bar appears above the plan dial on both web and mobile so you can switch freely between them.',
          },
          {
            title: 'Step 4, Set rollover and caps',
            detail: 'Choose the default rollover in the plan settings and adjust individual lines. A line with a cap does not carry more than that cap into the next period.',
          },
          {
            title: 'Step 5, Weekly take-home (only if paid weekly)',
            detail: 'Open the weekly spine and enter each week’s take-home amount. The plan spreads the income across the weeks of the month so the share per week is visible.',
          },
          {
            title: 'Step 6, Watch the plan as you spend',
            detail: 'The plan shows each line with its target, what is spent, the percentage and a warning level. When a line crosses a warning level, a warning appears in the plan. Open the warning and acknowledge it once handled.',
          },
          {
            title: 'Step 7, Configure a webhook (optional, test delivery only)',
            detail: 'In the plan’s webhook settings add an HTTPS address and use Test to send a signed sample budget.threshold request (headers x-fynd-event, x-fynd-event-id, x-fynd-timestamp, x-fynd-signature; HMAC-SHA256 of timestamp + "." + body). Warning-triggered delivery is not active yet.',
            links: [{ label: 'Request and signing details', id: 'automations' }],
          },
        ],
        after:
          'A plan is edited in place, changes apply from the current period on and previous months keep their snapshot. To adjust only one category’s simple limit, edit that budget in Budgets instead.',
      },
      mobile: {
        available: true,
        steps: [
          {
            title: 'Open the Plan tab and create a plan',
            detail: 'Choose the period and mode, add lines with their categories and percentages or fixed targets, then save.',
          },
          {
            title: 'Check the plan during the month',
            detail: 'The Plan tab shows the dial with spent vs target and each line’s status. Warnings appear on the plan; open one to see the line and mark it handled.',
          },
        ],
      },
    },
    troubleshooting: [
      { problem: 'The planned total is less than my income', fix: 'That is the unallocated amount on purpose. Add lines for the remainder, for example Savings or emergency fund, until the unallocated figure is what you intend.' },
      { problem: 'A line does not change as I record spending', fix: 'Check the line covers the category or account your expense used, and that the expense is posted (not a draft) with a date inside the plan’s period.' },
      { problem: 'Warnings keep appearing for the same line', fix: 'Each warning is per line, month and level; acknowledge it. A new level (for example 100% after 80%) creates a new warning.' },
      { problem: 'The weekly amounts do not add to my monthly income', fix: 'Check the weekly spine entries for every week in the month and that the plan period is Monthly.' },
      { problem: 'My webhook is never called', fix: 'Warning-triggered delivery is not active yet; only the Test button sends a sample. The URL must be https and publicly reachable for the test to succeed.' },
    ],
    faq: [
      { question: 'Which mode should I start with?', answer: 'Percent if you think in shares of income (like 50/30/20); Fixed if you know your rupee limits; Hybrid if some lines are fixed EMI-style amounts and others are shares.' },
      { question: 'Can I have multiple budget plans at once?', answer: 'Yes. Create as many plans as you need (e.g. Monthly household, Travel, Yearly). When you have more than one plan, a switcher bar appears at the top of Budget plans (web) and the Plan tab (mobile) so you can toggle between them anytime.' },
      { question: 'Why can a sub-line pick accounts even if the parent is empty?', answer: 'A parent line can be a folder-only heading (no accounts attached, ₹0 limit to auto-sum its sub-lines). If the parent DOES track specific accounts or categories, the sub-line picker defaults to only those parent accounts, with a “Show all” option when you need something outside it. Spending never double-counts.' },
      { question: 'What happens if my sub-lines exceed the group limit?', answer: 'The plan editor shows an amber warning comparing the sub-line sum to the group limit so you can adjust either the group cap or the sub-limits.' },
      { question: 'Do I still need simple budgets?', answer: 'No, but they are handy for a single category and give you a one-glance bar in the Budgets tab. A plan covers the whole income picture.' },
      { question: 'What does the webhook receive?', answer: 'The test delivery sends a JSON body { "event": "budget.threshold", "payload": { "test": true } }, signed with x-fynd-signature. Warning-triggered delivery with line and level details is not active yet.' },
      { question: 'Can I delete a plan?', answer: 'Yes; deleting keeps the plan out of the list and stops warnings. Your transactions are untouched.' },
    ],
    related: [
      { label: 'Budgets', id: 'budgets' },
      { label: 'Savings goals', id: 'goals' },
      { label: 'Recurring bills and the forecast', id: 'recurring' },
      { label: 'Automations and webhooks', id: 'automations' },
    ],
    developer: {
      endpoints: ['GET /api/budget-plans', 'POST /api/budget-plans', 'PUT /api/budget-plans/:id/lines', 'GET /api/budget-plans/:id/summary', 'POST /api/budget-plans/:id/check-warnings', 'GET /api/budget-plans/webhooks'],
      files: ['backend/src/services/budget-plans.ts', 'backend/src/routes/budget-plans.ts', 'frontend/src/components/BudgetsTab.tsx'],
      notes: ['Webhook headers: x-fynd-event, x-fynd-event-id, x-fynd-timestamp, x-fynd-signature (HMAC-SHA256 of timestamp + "." + body). Only the https scheme is accepted and private addresses are refused.'],
    },
    keywords: ['budget plan', '50/30/20', 'percent', 'fixed', 'hybrid', 'income', 'lines', 'rollover', 'warning', 'webhook'],
  },
  {
    id: 'goals',
    title: 'Savings goals: fund the things you want',
    group: 'Everyday money',
    eyebrow: 'Progress you can see',
    intro: [
      'A goal is a target amount you are saving for, an emergency fund, a laptop, a trip, with an optional target date. You add money whenever you put some aside, and Fynd.Money shows how far along you are and whether you are on track to reach the date.',
      'Goals can be linked to an account (ledger) where the money actually sits, such as a recurring deposit or a separate savings account. That way the balance and the goal progress stay honest. You can also tell Fynd.Money to suggest or make automatic contributions from your regular budget.',
    ],
    example:
      'Veena wants ₹1,50,000 by 30 June for a wedding fund. She opens a separate bank account for it and links the goal. Every month-end she adds ₹15,000. After five months the goal shows 50% complete and a straight-line forecast of ₹1,80,000 by June, she can slow down or stop early.',
    requirement: 'A name and a target amount. Linking an account and a date are optional but make progress more useful.',
    facts: [
      { label: 'Target and date', value: 'Set the amount you need and, optionally, when you need it.' },
      { label: 'Linked account', value: 'Point the goal at the account holding the money; contributions can move money there as a transfer.' },
      { label: 'Contributions', value: 'Add any amount at any time, with a date and optional note.' },
      { label: 'Forecast', value: 'Shows whether current contributions will reach the target and how much to save each month to finish on time.' },
      { label: 'Shared budgets', value: 'A goal can sit alongside your budgets so saving is visible in the same monthly plan.' },
      { label: 'Archive completed goals', value: 'Once funded, mark it complete or archive it to keep the list uncluttered.' },
    ],
    platforms: {
      web: {
        available: true,
        steps: [
          {
            title: 'Step 1, Create the goal',
            detail: 'Open Goals and choose New goal. Give it a clear name (“Emergency fund”, “Laptop”), enter the target amount and, if you have one, the target date.',
            see: 'The goal appears with 0% progress and the monthly amount needed to reach the date.',
          },
          {
            title: 'Step 2, Link the ledger that holds the money (optional)',
            detail: 'In the goal form choose the bank, cash or investment ledger where this money actually sits. If the money is in a separate savings account, add that account first in Accounts and then link it here.',
            links: [{ label: 'Adding a savings ledger', id: 'accounts-categories' }],
          },
          {
            title: 'Step 3, Add your first contribution',
            detail: 'Open the goal and choose Contribute. Enter the amount (for example ₹15,000), the date and a note. Tick the option to record a transfer from your main ledger to the linked ledger so the money movement is in your books too.',
            see: 'The progress bar moves and the contribution appears in the goal’s history. If a transfer was recorded, both ledger balances change.',
          },
          {
            title: 'Step 4, Check the forecast',
            detail: 'The goal shows whether your current monthly contribution reaches the target by the date, and what monthly amount would be needed to finish on time. Use that number to adjust your contribution or the date.',
          },
          {
            title: 'Step 5, Finish or archive',
            detail: 'When the target is reached, mark the goal complete, or archive it to keep the list short without deleting its history. You can reopen it later if needed.',
          },
        ],
        after:
          'If you contribute without ticking the transfer option, the goal is just a tracker and the money is not moved in your ledgers. Use the transfer option whenever the goal is backed by a real account.',
      },
      mobile: {
        available: true,
        steps: [
          {
            title: 'Open Plan › Goals',
            detail: 'Create a goal with a name, target and date; link an account if you want.',
          },
          {
            title: 'Tap a goal to contribute',
            detail: 'Tap the goal and choose Add money. Enter the amount and save; the progress bar updates on the Plan and Home screens.',
          },
        ],
      },
    },
    troubleshooting: [
      { problem: 'The goal progress and account balance disagree', fix: 'They are separate unless you contribute through the goal with a linked account. Check for manual transfers that did not go through the goal.' },
      { problem: 'The forecast says I will miss the date', fix: 'The gap is divided by the months remaining. Raise the monthly amount or push the date back in the goal’s settings.' },
      { problem: 'I contributed twice by mistake', fix: 'Open the goal’s contribution history and delete the extra contribution. If it also recorded a transfer, delete that transfer too, it goes to Trash.' },
    ],
    faq: [
      { question: 'Does a goal need its own bank account?', answer: 'No. You can track any goal without linking anything. Linking a separate account is more honest because the app can compare saved vs held.' },
      { question: 'Can two goals share one savings account?', answer: 'Yes, both can point at the same linked ledger; each goal keeps its own contribution history and target.' },
    ],
    related: [
      { label: 'Budgets', id: 'budgets' },
      { label: 'Recurring rules for automatic saving', id: 'recurring' },
      { label: 'Net worth', id: 'networth' },
    ],
    developer: {
      endpoints: ['GET /api/goals', 'POST /api/goals', 'POST /api/goals/:id/contribute', 'PATCH /api/goals/:id'],
      files: ['backend/src/routes/goals.ts', 'frontend/src/components/GoalsTab.tsx'],
    },
    keywords: ['goal', 'saving', 'target', 'emergency fund', 'contribute', 'forecast'],
  },
  {
    id: 'recurring',
    title: 'Recurring bills, salary and subscriptions',
    group: 'Everyday money',
    eyebrow: 'Set it once, Fynd.Money remembers',
    intro: [
      'Rent, mobile bills, subscriptions, EMIs and your salary happen every month. A recurring rule stores the details once and records them on schedule, so you do not retype the same entries.',
      'Recurring items also power the forecast: Fynd.Money looks ahead at bills due before payday so you know what is already promised, and the overview’s safe-to-spend figure stays realistic.',
      'You stay in control: pause a rule while a subscription is cancelled, skip one occurrence for a holiday, or run one immediately if the date moved.',
    ],
    example:
      'Every month on the 2nd, rent of ₹18,000 leaves Arjun’s bank account. On the 28th, his ₹85,000 salary arrives. Both are recurring rules. When the landlord changes the rent to ₹19,000, Arjun edits the rule once; future months use the new amount and past months stay as they were.',
    requirement: 'An account to post from or to, an amount, and a frequency. Choose the category so budgets see it.',
    facts: [
      { label: 'Frequencies', value: 'Daily, weekly, monthly, yearly, or a custom interval such as every two weeks.' },
      { label: 'Dates', value: 'Pick the start date and, for monthly rules, the day of the month. End dates and a number of occurrences are optional.' },
      { label: 'Pause, resume, skip, run now', value: 'Pause stops future occurrences, skip skips the next one, run now posts it today.' },
      { label: 'Confirmation mode', value: 'Choose whether occurrences post automatically or wait as drafts for you to confirm.' },
      { label: 'Missed days', value: 'If the server was off, the next run catches up on due occurrences in order rather than losing them.' },
      { label: 'Forecast', value: 'A look-ahead lists upcoming bills and income by date, plus the net effect on each account.' },
    ],
    platforms: {
      web: {
        available: true,
        steps: [
          {
            title: 'Step 1, Start a rule',
            detail: 'Open Recurring and choose Add. Pick the kind: Expense (rent, bill, EMI), Income (salary) or Transfer (monthly saving into another account).',
          },
          {
            title: 'Step 2, Enter amount and ledgers',
            detail: 'For an expense type the amount, choose the ledger the money leaves from and the category (for example Rent under Home or Rent). For income choose the ledger that receives the money and an income category such as Salary. For a transfer choose both ledgers.',
            links: [{ label: 'Why a transfer is not spending', id: 'what-is-fynd-money' }],
          },
          {
            title: 'Step 3, Set the frequency and dates',
            detail: 'Choose Daily, Weekly, Monthly, Yearly or Custom (for example every 2 weeks). For monthly, pick the day (for example the 2nd for rent on the 2nd). Add an end date or number of occurrences if the rule should stop by itself.',
          },
          {
            title: 'Step 4, Choose confirmation mode',
            detail: 'Automatic posts each occurrence on its date. “Draft for confirmation” instead leaves it as a draft so you check the amount before posting, useful for variable bills like electricity.',
            links: [{ label: 'Drafts, Trash and undo', id: 'drafts-trash' }],
          },
          {
            title: 'Step 5, Save and review the forecast',
            detail: 'Save. The upcoming list shows the next occurrences in date order with the net effect on each ledger. Open the forecast to see bills and income before your next salary.',
            see: 'The rule appears in the Recurring list with its next date and state (active or paused).',
          },
          {
            title: 'Step 6, Manage a rule day to day',
            detail: 'Use the row actions: Pause stops future runs, Resume restarts them, Skip next occurrence passes over one date (for example a cancelled month), Run now posts this occurrence immediately, and Edit changes amount, date or ledger for the future.',
          },
        ],
        after:
          'If a rule ran while you had already recorded the same bill by hand, delete the duplicate, it goes to Trash. Consider pausing a subscription rule the day you cancel it.',
      },
      mobile: {
        available: true,
        steps: [
          {
            title: 'Open Plan › Recurring',
            detail: 'Add a rule with the same choices: type, amount, ledger, category, frequency and next date.',
          },
          {
            title: 'Check Home for reminders',
            detail: 'Bills due soon appear on the home screen so you can pay them and mark them done. Tap a reminder to open the rule or the draft it created.',
          },
        ],
      },
    },
    troubleshooting: [
      { problem: 'A bill was posted twice', fix: 'If you also recorded it by hand, delete the duplicate, it goes to Trash. Recurring rules avoid duplicates by tracking which occurrence each entry belongs to.' },
      { problem: 'My monthly bill lands on the wrong day', fix: 'Edit the rule’s next date. If the month is shorter than the chosen day (for example the 31st), it uses the last day of that month.' },
      { problem: 'I paused a rule but it ran', fix: 'Pause applies to future scheduled runs. If a run was already due and posted, delete that transaction and check the rule is paused.' },
      { problem: 'Salary arrived early one month', fix: 'Use Run now to post this occurrence on the real date, then skip the scheduled one, or edit the next date for the following month.' },
    ],
    faq: [
      { question: 'What happens when I change a recurring rule?', answer: 'Changes apply to future occurrences. Already-posted transactions stay as they were; edit them directly if they were wrong.' },
      { question: 'Can a rule move money into a savings goal?', answer: 'Create a Transfer rule from your salary ledger to the goal’s linked ledger, then add the contribution to the goal when it arrives, or let the goal’s linked balance show the growth.' },
    ],
    related: [
      { label: 'Automations with FinScript', id: 'automations' },
      { label: 'Budgets and safe to spend', id: 'budgets' },
      { label: 'Savings goals', id: 'goals' },
    ],
    developer: {
      endpoints: ['GET /api/recurring', 'POST /api/recurring', 'POST /api/recurring/:id/run-now', 'POST /api/recurring/:id/skip-next', 'POST /api/recurring/:id/pause', 'POST /api/recurring/:id/resume'],
      files: ['backend/src/routes/recurring.ts', 'backend/src/jobs/index.ts', 'frontend/src/components/RecurringTab.tsx'],
    },
    keywords: ['recurring', 'subscription', 'rent', 'salary', 'emi', 'forecast', 'scheduled'],
  },
  {
    id: 'splits',
    title: 'Shared bills and split groups',
    group: 'Everyday money',
    eyebrow: 'Who owes whom, settled',
    intro: [
      'When friends share a trip or a dinner, somebody pays first and everyone squares up later. A split group keeps those shared expenses and tells you who owes whom at any moment, instead of chasing it in a group chat.',
      'Each group has members. Add an expense paid by one person on behalf of everyone or a subset, and Fynd.Money divides it by equal shares or by the amounts you enter. Settlements record repayments.',
      'When you want the shared spending in your own books too, a group expense can be posted to your ledger, only your true share becomes your spending.',
    ],
    example:
      'Four friends, Asha, Ben, Cara and Dev, go to Goa. Asha pays ₹4,000 for a cab shared by all four (₹1,000 each). Ben pays ₹8,000 for the hotel shared by all four (₹2,000 each). Cara pays ₹2,400 for dinner for three, Asha, Cara and Dev (₹800 each; Ben skipped). Totals: Asha owes 1,000+2,000+800 = ₹3,800 of ₹4,000 paid, so she is owed ₹200. Ben owes ₹3,000 of ₹8,000 paid, so he is owed ₹5,000. Cara owes ₹3,800 of ₹2,400 paid, so she owes ₹1,400. Dev owes ₹3,800 and paid nothing. Fynd.Money shows these four balances; Dev pays Ben ₹3,800 and Cara pays Ben ₹1,200 and Asha ₹200, and the group is settled.',
    requirement: 'A group with at least two members. Members do not need Fynd.Money accounts to be tracked on your side; the person inviting others can share by link or code where the app supports it.',
    facts: [
      { label: 'Equal or exact shares', value: 'Split equally among selected members, or enter each person’s share so the parts add up to the total.' },
      { label: 'Settlements', value: 'Record a repayment by one member to another. The balances update and the debt shrinks.' },
      { label: 'Cross-net adjustments', value: 'Make a manual correction between members when the real-life arrangement differs from the calculated shares.' },
      { label: 'Post to my ledger', value: 'Optionally record only your share as an expense in your own accounts, so budgets and reports are accurate without counting money you will get back.' },
      { label: 'Member permissions', value: 'Group owners manage the group; a member sees the group’s expenses they are part of.' },
      { label: 'Receivables', value: 'Money owed to you by a split group is tracked under the Receivable category, so it shows up in net worth as an asset.' },
    ],
    diagram: {
      title: 'From a shared bill to a single settlement',
      caption: 'Fynd.Money subtracts what each person paid from what each person owes.',
      nodes: [
        { label: 'Cara pays ₹2,400 dinner', detail: 'Shared by Asha, Cara and Dev → ₹800 each' },
        { label: 'Balances shift', detail: 'Cara is owed ₹1,600 for this bill; the others owe ₹800 each' },
        { label: 'Other expenses net out', detail: 'The group page shows one number per person' },
        { label: 'Settlement recorded', detail: 'A payment from a member to the person owed clears the share' },
      ],
    },
    platforms: {
      web: {
        available: true,
        headline: 'On the web',
        steps: [
          {
            title: 'Step 1, Create a group',
            detail: 'Open Splits and choose New group. Name it (“Goa trip”, “Flat 402”), add each member by name, and save. You can add or rename members later.',
          },
          {
            title: 'Step 2, Add a shared expense',
            detail: 'In the group choose Add expense. Enter who paid, the amount and a note (what it was). Mark who shares it, tick only the members involved, then choose Equal to divide evenly, or Exact to type each person’s share. The shares must add up to the total.',
            see: 'The expense appears in the group’s list, and each member’s balance moves: the payer is owed, the others owe.',
          },
          {
            title: 'Step 3, Read the balances',
            detail: 'The group page shows one net number per person: green means they are owed money, red means they owe. This is paid minus share across every expense and settlement, so you do not chase individual bills.',
          },
          {
            title: 'Step 4, Record a settlement',
            detail: 'When someone pays, choose Settle up (or Add settlement), pick who paid whom and the amount, for example Dev paid Ben ₹3,800. Save.',
            see: 'The two balances move closer to zero; a fully settled group shows ₹0 for everyone.',
          },
          {
            title: 'Step 5, Fix an unusual arrangement (optional)',
            detail: 'If real life differed from the math, a discount, someone paying for another, add a cross-net adjustment between two members with a note explaining it.',
          },
          {
            title: 'Step 6, Post your share to your own ledger',
            detail: 'When adding an expense, tick Post to my ledger and choose your ledger and category. Only your share (not the whole bill) is recorded as your expense, so budgets and reports stay true.',
            links: [
              { label: 'Why only your share', id: 'what-is-fynd-money' },
              { label: 'Recording transactions', id: 'transactions' },
            ],
          },
        ],
        after:
          'Groups are for people; sharing one bill within your own transactions (for example one shop receipt across two categories) is Split lines, see Recording transactions.',
      },
      mobile: {
        available: true,
        steps: [
          {
            title: 'Open Splits',
            detail: 'Create a group, add members, then add an expense: who paid, amount, who shares, equal or exact.',
          },
          {
            title: 'Settle from the phone',
            detail: 'Open the group, tap Settle up, choose the payer and receiver, and save. You can post your share to your ledger in the same form.',
          },
        ],
      },
    },
    troubleshooting: [
      { problem: 'My balances do not match what we agreed', fix: 'Check who each expense says paid, and the shares for each member. Use a cross-net adjustment with a note for anything unusual.' },
      { problem: 'My budget jumped after a split', fix: 'If you posted the whole bill as your expense, edit the ledger entry to your share, or use the post-to-ledger option on the split instead.' },
      { problem: 'Someone paid me back but the balance did not move', fix: 'Record the repayment as a Settlement in the group, not as a plain transaction, plain transactions do not change the group’s balances.' },
    ],
    faq: [
      { question: 'Do my friends need Fynd.Money accounts?', answer: 'No. A group can track people by name on your side. If members do have accounts, they can be added so each can see the group where the app supports it.' },
      { question: 'Equal split for a bill where someone joined late?', answer: 'Untick the member who did not share the bill and split among the rest. In the example above the dinner was split three ways, not four.' },
    ],
    related: [
      { label: 'Recording transactions', id: 'transactions' },
      { label: 'How Fynd.Money keeps books', id: 'what-is-fynd-money' },
      { label: 'Net worth', id: 'networth' },
    ],
    developer: {
      endpoints: ['GET /api/splits/groups', 'POST /api/splits/groups', 'POST /api/splits/groups/:id/expenses', 'POST /api/splits/groups/:id/settlements', 'POST /api/splits/groups/:id/cross-net/apply'],
      files: ['backend/src/routes/splits.ts', 'backend/src/services/splits.ts', 'frontend/src/components/SplitsTab.tsx'],
    },
    keywords: ['split', 'group', 'shared', 'settle', 'owe', 'trip', 'roommates'],
  },
];
