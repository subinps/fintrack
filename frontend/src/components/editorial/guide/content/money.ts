import type { GuideFeature } from '../types';

export const MONEY_FEATURES: GuideFeature[] = [
  {
    id: 'budgets',
    title: 'Budgets: give every rupee a limit',
    group: 'Everyday money',
    eyebrow: 'Spending limits that watch themselves',
    intro: [
      'A budget is a limit you set for a category or specific accounts over a period, usually a month — for example ₹12,000 for Food. When you select a category, tracking is dynamic: any new account added under that category is tracked automatically.',
      'Unlike a note in a diary, a budget updates itself from your transactions. It also knows whether you are spending faster than the month is passing: by the 15th of a 30-day month you should be near half, not 90%.',
      'Budgets can roll over unused money to the next period, warn you at a chosen percentage, and appear as alerts in the notification bell and by email.',
    ],
    example:
      'Food budget: ₹12,000 for December. By 18 December Meera has spent ₹7,800 — about 65% used while 58% of the month has passed, so the bar is amber. When it reaches ₹10,800 (90%), Fynd.Money sends a budget alert. She switches from eating out to cooking for the last week and finishes ₹400 under budget.',
    requirement: 'At least one expense category and some transactions in it. Budgets look at posted transactions only, not drafts.',
    facts: [
      { label: 'Period', value: 'Monthly by default. You can look at a weekly view and previous periods to compare.' },
      { label: 'Alert threshold', value: 'Choose the percentage used at which to warn you (default 80%). Alerts also fire at the full limit.' },
      { label: 'Rollover', value: 'Optionally carry what is left (or what went over) into the next period.' },
      { label: 'Pace warnings', value: 'Shows whether you are ahead of or behind a steady pace for the period.' },
      { label: 'Notifications', value: 'In-app bell, push on the phone, and email through the background budget-alert job when email is configured on your server.' },
      { label: 'Safe to spend', value: 'The overview combines your remaining budgets with upcoming recurring bills to show what is genuinely free to spend.' },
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
          { title: 'Open Budgets', detail: 'Choose Add budget.' },
          { title: 'Pick a category and limit', detail: 'Enter the monthly amount, for example ₹12,000 for Food. Add more categories one by one or from a budget plan.' },
          { title: 'Tune alerts and rollover', detail: 'Set the warning percentage and whether unused money rolls over.' },
          { title: 'Watch the period', detail: 'The budget cards show spent, remaining, percentage and pace for the chosen month; switch months with the period selector.' },
        ],
      },
      mobile: {
        available: true,
        headline: 'On the phone',
        steps: [
          { title: 'Open the Plan tab', detail: 'Budgets are listed with progress bars.' },
          { title: 'Add or edit a budget', detail: 'Tap + for a new budget, or tap one to change its limit.' },
        ],
      },
    },
    troubleshooting: [
      { problem: 'The budget shows spending that is not mine this month', fix: 'Check the period selector. A transaction dated in another month belongs there; rollover can also carry a balance in.' },
      { problem: 'No alert arrived', fix: 'Alerts appear in the notification bell first. Push needs notification permission on the phone; email needs SMTP settings on your server.' },
      { problem: 'Budget is not changing as I add expenses', fix: 'Only posted transactions count. Drafts do not affect budgets until you post them.' },
    ],
    faq: [
      { question: 'Can one budget cover several categories?', answer: 'Budget plans group budgets (for example all Transport categories) under one income-aware plan; a simple budget targets one category.' },
      { question: 'What happens if I go over?', answer: 'The bar turns red and you can see the overshoot. If rollover is on, the overspend reduces the next period’s allowance.' },
    ],
    developer: {
      endpoints: ['GET /api/budgets', 'POST /api/budgets', 'PATCH /api/budgets/:id', 'GET /api/budgets/summary'],
      files: ['backend/src/routes/budgets.ts', 'backend/src/jobs/budget-alerts.ts', 'frontend/src/components/BudgetsTab.tsx'],
    },
    keywords: ['budget', 'limit', 'alert', 'rollover', 'envelope', 'spending'],
  },
  {
    id: 'budget-plans',
    title: 'Budget plans: build next month from your income',
    group: 'Everyday money',
    eyebrow: 'Income-aware budgeting',
    intro: [
      'A budget plan starts from what you earn and divides it into categories before the month begins. Instead of guessing limits one by one, you choose a method, the plan suggests amounts from your income history, and you adjust the numbers you care about.',
      'Four methods are supported: fixed amounts, a percentage of income, zero-based (every rupee assigned), and envelope-style. A plan can also preview how spending is going for the current period and show which categories are at risk.',
      'When you are happy with a plan you apply it, and it becomes the budgets that track the month.',
    ],
    example:
      'After a raise, Kavya sets a 50/30/20 percentage plan: 50% of income for needs (rent, groceries, bills), 30% for wants (eating out, shopping), 20% for savings and investments. Fynd.Money proposes rupee amounts from her average income. She lowers the wants share to 25% and raises savings to 25%, then applies it to January.',
    requirement: 'At least one income transaction so the plan can estimate your income. You can also simply type the income figure yourself.',
    facts: [
      { label: 'Fixed plan', value: 'You set each category’s rupee limit directly.' },
      { label: 'Percentage of income plan', value: 'Each category is a share of period income — ideal for 50/30/20 style plans.' },
      { label: 'Zero-based plan', value: 'Every rupee of income is assigned to a category or to savings, so the plan totals your income.' },
      { label: 'Envelope plan', value: 'Cash-style envelopes per category, where unspent amounts can carry forward.' },
      { label: 'Billing cycle', value: 'Plans can follow calendar months or your own cycle, such as salary day to salary day.' },
      { label: 'Apply when ready', value: 'A plan is a preview until applied; applying it creates or updates the budgets.' },
    ],
    platforms: {
      web: {
        available: true,
        steps: [
          { title: 'Open Budget plans', detail: 'From the Budgets area of the web app.' },
          { title: 'Pick a method', detail: 'Fixed, percentage of income, zero-based or envelope, and choose the billing cycle.' },
          { title: 'Fill the categories', detail: 'Start from the suggested amounts based on your history and edit them. The remaining amount updates as you go.' },
          { title: 'Review and apply', detail: 'Check the summary and apply the plan to turn it into live budgets for the month.' },
        ],
      },
      mobile: { available: true, steps: [{ title: 'Open Plan › Budget plans', detail: 'Create a plan with the same methods and apply it to the month.' }] },
    },
    troubleshooting: [
      { problem: 'The suggested amounts look too high or low', fix: 'Suggestions come from your recent income. Type your real expected income for the month or edit each amount directly.' },
      { problem: 'The plan does not add up to my income', fix: 'In a zero-based plan, the unassigned amount must reach zero before applying. In percentage plans the shares should total 100%.' },
    ],
    developer: {
      endpoints: ['GET /api/budget-plans', 'POST /api/budget-plans', 'POST /api/budget-plans/:id/apply', 'GET /api/budget-plans/overview'],
      files: ['backend/src/services/budget-plans.ts', 'backend/src/routes/budget-plans.ts', 'frontend/src/components/BudgetsTab.tsx'],
    },
    keywords: ['budget plan', '50/30/20', 'zero based', 'envelope', 'income', 'billing cycle'],
  },
  {
    id: 'goals',
    title: 'Savings goals: fund the things you want',
    group: 'Everyday money',
    eyebrow: 'Progress you can see',
    intro: [
      'A goal is a target amount you are saving for — an emergency fund, a laptop, a trip — with an optional target date. You add money whenever you put some aside, and Fynd.Money shows how far along you are and whether you are on track to reach the date.',
      'Goals can be linked to an account where the money actually sits, such as a recurring deposit or a separate savings account. That way the balance and the goal progress stay honest. You can also tell Fynd.Money to suggest or make automatic contributions from your regular budget.',
    ],
    example:
      'Veena wants ₹1,50,000 by 30 June for a wedding fund. She opens a separate bank account for it and links the goal. Every month-end she adds ₹15,000. After five months the goal shows 50% complete and a straight-line forecast of ₹1,80,000 by June — she can slow down or stop early.',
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
          { title: 'Open Goals and choose New goal', detail: 'Name it and enter the target amount and date.' },
          { title: 'Link an account (optional)', detail: 'Choose the bank or investment account that holds this money.' },
          { title: 'Add contributions', detail: 'Record each amount you put aside. Use the contribute action so the transaction is also in your ledger if you wish.' },
        ],
      },
      mobile: { available: true, steps: [{ title: 'Open Plan › Goals', detail: 'Create a goal and tap it to add contributions.' }] },
    },
    troubleshooting: [
      { problem: 'The goal progress and account balance disagree', fix: 'They are separate unless you contribute through the goal with a linked account. Check for manual transfers that did not go through the goal.' },
      { problem: 'The forecast says I will miss the date', fix: 'The gap is divided by the months remaining. Raise the monthly amount or push the date back in the goal’s settings.' },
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
          { title: 'Open Recurring and choose Add', detail: 'Pick Income, Expense or Transfer.' },
          { title: 'Fill the schedule', detail: 'Amount, account, category, frequency and next date. Change the confirmation mode if you like to approve each one.' },
          { title: 'Review what is coming', detail: 'The upcoming list and forecast show the next bills and salary.' },
          { title: 'Manage an existing rule', detail: 'Use the row actions to pause, skip, run now or edit.' },
        ],
      },
      mobile: {
        available: true,
        steps: [
          { title: 'Open Plan › Recurring', detail: 'Add a rule with the same choices.' },
          { title: 'Check Home for reminders', detail: 'Bills due soon appear on the home screen so you can pay them and mark them done.' },
        ],
      },
    },
    troubleshooting: [
      { problem: 'A bill was posted twice', fix: 'If you also recorded it by hand, delete the duplicate — it goes to Trash. Recurring rules avoid duplicates by tracking which occurrence each entry belongs to.' },
      { problem: 'My monthly bill lands on the wrong day', fix: 'Edit the rule’s next date. If the month is shorter than the chosen day (for example the 31st), it uses the last day of that month.' },
      { problem: 'I paused a rule but it ran', fix: 'Pause applies to future scheduled runs. If a run was already due and posted, delete that transaction and check the rule is paused.' },
    ],
    developer: {
      endpoints: ['GET /api/recurring', 'POST /api/recurring', 'POST /api/recurring/:id/run', 'POST /api/recurring/:id/skip', 'POST /api/recurring/:id/pause'],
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
      'When friends share a flat, a trip or a dinner, somebody pays first and everyone squares up later. A split group keeps those shared expenses and tells you who owes whom at any moment, instead of chasing it in a group chat.',
      'Each group has members. Add an expense paid by one person on behalf of everyone or a subset, and Fynd.Money divides it by equal shares or by the amounts you enter. Settlements record repayments.',
      'When you want the shared spending in your own books too, a group expense can be posted to your ledger — only your true share becomes your spending.',
    ],
    example:
      'On a Goa trip four friends create a group. Asha pays ₹6,400 for a cab for all four; Ben pays ₹8,000 for the hotel for everyone; Cara pays ₹2,400 for dinner for three (Ben skipped). Fynd.Money nets it all: at the end Ben is owed ₹1,200 and Asha ₹1,600, and one ₹2,800 settlement squares the group.',
    requirement: 'A group with at least two members. Members do not need Fynd.Money accounts to be tracked on your side; the person inviting others can share by link or code where the app supports it.',
    facts: [
      { label: 'Equal or exact shares', value: 'Split equally among selected members, or enter each person’s share so the parts add up to the total.' },
      { label: 'Settlements', value: 'Record a repayment by one member to another. The balances update and the debt shrinks.' },
      { label: 'Cross-net adjustments', value: 'Make a manual correction between members when the real-life arrangement differs from the calculated shares.' },
      { label: 'Post to my ledger', value: 'Optionally record only your share as an expense in your own accounts, so budgets and reports are accurate without counting money you will get back.' },
      { label: 'Member permissions', value: 'Group owners manage the group; a member sees the group’s expenses they are part of.' },
    ],
    diagram: {
      title: 'From a shared bill to a single settlement',
      caption: 'Fynd.Money subtracts what each person paid from what each person owes.',
      nodes: [
        { label: 'Cara pays ₹2,400 dinner', detail: 'Shared by Asha, Ben and Cara → ₹800 each' },
        { label: 'Balances shift', detail: 'Cara is owed ₹1,600; Asha and Ben owe ₹800 each' },
        { label: 'Other expenses net out', detail: 'The group page shows one number per person' },
        { label: 'Settlement recorded', detail: 'A payment from Ben to Cara clears Ben’s share' },
      ],
    },
    platforms: {
      web: {
        available: true,
        headline: 'On the web',
        steps: [
          { title: 'Create a group', detail: 'Open Splits, choose New group, name it and add members.' },
          { title: 'Add a shared expense', detail: 'Enter who paid, the amount, who shares it, and whether the split is equal or exact.' },
          { title: 'Settle up', detail: 'The group page shows each person’s balance. Record a settlement when someone pays.' },
          { title: 'Post your share (optional)', detail: 'Tick the option to put your share into your ledger as an expense against the correct account and category.' },
        ],
      },
      mobile: { available: true, steps: [{ title: 'Open Splits', detail: 'Create a group, add expenses and record settlements from the phone.' }] },
    },
    troubleshooting: [
      { problem: 'My balances do not match what we agreed', fix: 'Check who each expense says paid, and the shares for each member. Use a cross-net adjustment with a note for anything unusual.' },
      { problem: 'My budget jumped after a split', fix: 'If you posted the whole bill as your expense, edit the ledger entry to your share, or use the post-to-ledger option on the split instead.' },
    ],
    developer: {
      endpoints: ['GET /api/splits/groups', 'POST /api/splits/groups', 'POST /api/splits/groups/:id/expenses', 'POST /api/splits/groups/:id/settlements', 'POST /api/splits/groups/:id/adjustments'],
      files: ['backend/src/routes/splits.ts', 'backend/src/services/splits.ts', 'frontend/src/components/SplitsTab.tsx'],
    },
    keywords: ['split', 'group', 'shared', 'settle', 'owe', 'trip', 'roommates'],
  },
];
