/**
 * Demo seed — safe for shared dev/demo databases.
 *
 * Deletes ONLY the demo accounts (`demo@fynd.money` and `vijayan.demo@fynd.money`)
 * and recreates rich, realistic double-entry data synced with the latest schema
 * (canonical category keys, dynamic BudgetLine.categoryKeys, goals, recurring
 * rules, shared splits, FIFO investment lots, net worth history, notifications,
 * and a sample finScript automation).
 *
 * Never TRUNCATEs other users' data. Still requires explicit opt-in if run with
 * NODE_ENV=production so a known-password account is never added accidentally.
 *
 * Usage:
 *   cd backend
 *   node prisma/seed-demo.mjs
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

if (
  process.env.NODE_ENV === 'production' &&
  process.env.SEED_DEMO_I_UNDERSTAND_THIS_CREATES_DEMO_USER !== 'true'
) {
  console.error(
    'seed-demo: refusing to run with NODE_ENV=production. ' +
      'Set SEED_DEMO_I_UNDERSTAND_THIS_CREATES_DEMO_USER=true if you intend to create/reset the demo account.',
  );
  process.exit(1);
}

const prisma = new PrismaClient();
const EMAIL = 'demo@fynd.money';
const PASSWORD = process.env.DEMO_ACCOUNT_PASSWORD || 'Demo@1234';
const PEER_EMAIL = 'vijayan.demo@fynd.money';
const USER_TZ = 'Asia/Kolkata';

let seed = 20261224;
const rnd = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const between = (a, b) => Math.round(a + rnd() * (b - a));
const round100 = (n) => Math.round(n / 100) * 100;

const zonedParts = (date) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: USER_TZ,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type) => Number(parts.find((part) => part.type === type)?.value);
  return {
    year: get('year'), month: get('month'), day: get('day'),
    hour: get('hour'), minute: get('minute'),
  };
};

const zonedDayStart = (year, month, day) => {
  const wallClock = Date.UTC(year, month - 1, day);
  let instant = wallClock;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const local = zonedParts(new Date(instant));
    instant = wallClock - (Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute) - instant);
  }
  return new Date(instant);
};

const DEFAULT_CATEGORIES = [
  ['ASSET', 'savings', 'Savings', true],
  ['ASSET', 'current', 'Current', true],
  ['ASSET', 'wallet', 'Wallet', true],
  ['ASSET', 'cash', 'Cash', true],
  ['ASSET', 'stock', 'Stock', true],
  ['ASSET', 'mutual-fund', 'Mutual Fund', true],
  ['ASSET', 'crypto', 'Crypto', true],
  ['ASSET', 'etf', 'ETF', true],
  ['ASSET', 'bond', 'Bond', true],
  ['ASSET', 'gold', 'Gold', true],
  ['ASSET', 'other-investment', 'Other Investment', true],
  ['ASSET', 'receivable', 'Receivable', true],
  ['ASSET', 'property', 'Property', false],
  ['ASSET', 'vehicle', 'Vehicle', false],
  ['ASSET', 'other-asset', 'Other Asset', false],
  ['LIABILITY', 'credit-card', 'Credit Card', true],
  ['LIABILITY', 'loan', 'Loan', true],
  ['LIABILITY', 'mortgage', 'Mortgage', true],
  ['LIABILITY', 'payable', 'Payable', false],
  ['LIABILITY', 'overdraft', 'Overdraft', false],
  ['LIABILITY', 'other-liability', 'Other Liability', false],
  ['INCOME', 'salary', 'Salary', false],
  ['INCOME', 'freelance', 'Freelance', false],
  ['INCOME', 'business', 'Business', false],
  ['INCOME', 'dividend', 'Dividend', false],
  ['INCOME', 'interest', 'Interest', false],
  ['INCOME', 'rental', 'Rental', false],
  ['INCOME', 'refund', 'Refund', false],
  ['INCOME', 'gift', 'Gift', false],
  ['INCOME', 'bonus', 'Bonus', false],
  ['INCOME', 'grant', 'Grant', false],
  ['INCOME', 'other-income', 'Other Income', false],
  ['EXPENSE', 'food', 'Food', false],
  ['EXPENSE', 'groceries', 'Groceries', false],
  ['EXPENSE', 'rent', 'Rent', false],
  ['EXPENSE', 'utilities', 'Utilities', false],
  ['EXPENSE', 'transportation', 'Transportation', false],
  ['EXPENSE', 'entertainment', 'Entertainment', false],
  ['EXPENSE', 'health', 'Health', false],
  ['EXPENSE', 'shopping', 'Shopping', false],
  ['EXPENSE', 'travel', 'Travel', false],
  ['EXPENSE', 'education', 'Education', false],
  ['EXPENSE', 'insurance', 'Insurance', false],
  ['EXPENSE', 'tax', 'Tax', false],
  ['EXPENSE', 'donation', 'Donation', false],
  ['EXPENSE', 'subscriptions', 'Subscriptions', false],
  ['EXPENSE', 'personal-care', 'Personal Care', false],
  ['EXPENSE', 'home', 'Home', false],
  ['EXPENSE', 'kids', 'Kids', false],
  ['EXPENSE', 'pets', 'Pets', false],
  ['EXPENSE', 'other-expense', 'Other Expense', false],
  ['EQUITY', 'opening-balance', 'Opening Balance', true],
  ['EQUITY', 'capital', 'Capital', false],
  ['EQUITY', 'retained-earnings', 'Retained Earnings', false],
];

async function deleteExistingUser(email) {
  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (!existing) return;
  // TransactionSplit references Account without ON DELETE CASCADE, so delete splits/txs first.
  await prisma.transactionSplit.deleteMany({ where: { transaction: { userId: existing.id } } });
  await prisma.transaction.deleteMany({ where: { userId: existing.id } });
  await prisma.user.delete({ where: { id: existing.id } });
}

async function main() {
  await deleteExistingUser(EMAIL);
  await deleteExistingUser(PEER_EMAIL);

  const hash = await bcrypt.hash(PASSWORD, 12);
  const user = await prisma.user.create({
    data: {
      email: EMAIL,
      password: hash,
      hasPassword: true,
      name: 'Dasan',
      isVerified: true,
      role: 'USER',
      status: 'ACTIVE',
      timezone: USER_TZ,
      categoriesSeeded: true,
      signupSource: 'GOOGLE',
      feedbackPromptState: 'SUBMITTED',
    },
  });
  const peer = await prisma.user.create({
    data: {
      email: PEER_EMAIL,
      password: hash,
      hasPassword: true,
      name: 'Vijayan',
      isVerified: true,
      role: 'USER',
      status: 'ACTIVE',
      timezone: USER_TZ,
      categoriesSeeded: true,
      signupSource: 'FRIEND',
    },
  });
  const uid = user.id;

  await prisma.category.createMany({
    data: DEFAULT_CATEGORIES.map(([type, key, name, isSystem]) => ({
      userId: uid,
      type,
      key,
      name,
      isSystem,
    })),
    skipDuplicates: true,
  });

  const acc = async (name, type, subType, extra = {}) =>
    prisma.account.create({ data: { name, type, subType, userId: uid, ...extra } });

  const now = new Date();
  const today = zonedParts(now);

  // Assets
  const bank = await acc('HDFC Savings', 'ASSET', 'savings');
  const cash = await acc('Cash Wallet', 'ASSET', 'cash');
  const emergency = await acc('Emergency Fund FD', 'ASSET', 'current');
  const ppfcf = await acc('Parag Parikh Flexi Cap', 'ASSET', 'mutual-fund', {
    symbol: 'PPFCF',
    units: 170,
    lastMarketPrice: 882.4,
    lastMarketUpdate: now,
  });
  const nifty = await acc('Nifty 50 Index', 'ASSET', 'mutual-fund', {
    symbol: 'NIF50',
    units: 2656,
    lastMarketPrice: 279.15,
    lastMarketUpdate: now,
  });
  const tcs = await acc('TCS Equity', 'ASSET', 'stock', {
    symbol: 'TCS.NS',
    units: 25,
    lastMarketPrice: 4120.0,
    lastMarketUpdate: now,
  });
  const sgb = await acc('Sovereign Gold Bond', 'ASSET', 'gold', {
    symbol: 'SGB',
    units: 12,
    lastMarketPrice: 7850.0,
    lastMarketUpdate: now,
  });
  const vijayanReceivable = await acc('Vijayan (Split)', 'ASSET', 'receivable');

  // Liabilities
  const card = await acc('HDFC Millennia Card', 'LIABILITY', 'credit-card', {
    creditLimitPaise: 30000000n,
    statementDay: 18,
    dueDay: 5,
  });
  const homeLoan = await acc('Home Loan', 'LIABILITY', 'loan', {
    interestRate: 8.6,
    loanPrincipalPaise: 250000000n,
    tenureMonths: 180,
    emiPaise: 2850000n,
    dueDay: 5,
    dueDate: zonedDayStart(today.year, today.month + 1, 5),
  });
  const carLoan = await acc('Car Loan', 'LIABILITY', 'loan', {
    interestRate: 9.4,
    loanPrincipalPaise: 70000000n,
    tenureMonths: 60,
    emiPaise: 1140000n,
    dueDay: 10,
    dueDate: zonedDayStart(today.year, today.month + 1, 10),
  });

  // Expenses (canonical slugs from backend/src/lib/categories.ts)
  const expenseCats = {};
  for (const [name, sub] of [
    ['Rent', 'rent'],
    ['Groceries', 'groceries'],
    ['Dining & Cafes', 'food'],
    ['Transport & Fuel', 'transportation'],
    ['Utilities', 'utilities'],
    ['Shopping', 'shopping'],
    ['Health & Pharmacy', 'health'],
    ['Entertainment', 'entertainment'],
    ['Streaming & Apps', 'subscriptions'],
    ['Insurance', 'insurance'],
    ['Travel', 'travel'],
    ['Education', 'education'],
  ]) {
    expenseCats[name] = await acc(name, 'EXPENSE', sub);
  }

  // Equity & Income
  const openingEquity = await acc('Opening Balance Equity', 'EQUITY', 'opening-balance');
  const salary = await acc('Salary', 'INCOME', 'salary');
  const freelance = await acc('Freelance', 'INCOME', 'freelance');
  const dividends = await acc('Dividends', 'INCOME', 'dividend');
  const interest = await acc('Bank Interest', 'INCOME', 'interest');

  const queuedTxs = [];
  const tx = (date, description, splits, extra = {}) => {
    queuedTxs.push({
      date,
      description,
      userId: uid,
      status: extra.status ?? 'COMPLETED',
      source: extra.source ?? 'MANUAL',
      tags: extra.tags ?? [],
      splits,
    });
  };

  const spend = (date, description, category, amount, paidWith = bank, extra = {}) =>
    tx(
      date,
      description,
      [
        { accountId: category.id, amount: BigInt(amount) },
        { accountId: paidWith.id, amount: BigInt(-amount) },
      ],
      extra,
    );

  const invest = (date, description, fundId, legs) => {
    const invested = legs.reduce((sum, leg) => sum + leg.amount, 0n);
    tx(date, description, [
      ...legs.map((leg) => ({ accountId: fundId, amount: leg.amount, units: leg.units })),
      { accountId: bank.id, amount: -invested },
    ]);
  };

  // Opening balances anchored 16 months ago
  const openingDate = zonedDayStart(today.year, today.month - 16, 1);
  const openingSplits = [
    { accountId: bank.id, amount: 150000000n },
    { accountId: cash.id, amount: 1200000n },
    { accountId: emergency.id, amount: 45000000n },
    { accountId: tcs.id, amount: 9250000n, units: 25 },
    { accountId: sgb.id, amount: 7800000n, units: 12 },
    { accountId: homeLoan.id, amount: -220000000n },
    { accountId: carLoan.id, amount: -62000000n },
  ];
  const openingDrift = openingSplits.reduce((sum, split) => sum + split.amount, 0n);
  await tx(openingDate, 'Opening balances', [
    ...openingSplits,
    { accountId: openingEquity.id, amount: -openingDrift },
  ]);

  // 15 full prior months + current month
  const monthsBack = 15;
  for (let m = monthsBack; m >= 0; m--) {
    const d = (day) =>
      new Date(zonedDayStart(today.year, today.month - m, day).getTime() + 10 * 60 * 60 * 1000);
    const isCurrent = m === 0;
    const lastDay = isCurrent ? today.day : 28;

    await tx(d(1), 'Salary credit - Northwind Labs', [
      { accountId: bank.id, amount: 28500000n },
      { accountId: salary.id, amount: -28500000n },
    ], { source: 'RECURRING', tags: ['income'] });

    if (m % 3 === 0) {
      await tx(d(Math.min(18, lastDay)), 'Freelance invoice - Meridian Studio', [
        { accountId: bank.id, amount: 4200000n },
        { accountId: freelance.id, amount: -4200000n },
      ], { tags: ['freelance'] });
    }
    if (m % 4 === 1 && lastDay >= 22) {
      await tx(d(22), 'Dividend - Nifty 50 Index', [
        { accountId: bank.id, amount: 380000n },
        { accountId: dividends.id, amount: -380000n },
      ], { tags: ['dividend'] });
    }
    if (m % 3 === 1 && lastDay >= 25) {
      await tx(d(25), 'Quarterly savings interest', [
        { accountId: emergency.id, amount: 675000n },
        { accountId: interest.id, amount: -675000n },
      ]);
    }

    if (lastDay >= 3) await spend(d(3), 'Rent - Indiranagar flat', expenseCats.Rent, 4200000, bank, { source: 'RECURRING', tags: ['housing'] });
    if (lastDay >= 5) {
      await tx(d(5), 'Home Loan EMI', [
        { accountId: homeLoan.id, amount: 2850000n },
        { accountId: bank.id, amount: -2850000n },
      ], { source: 'RECURRING', tags: ['emi'] });
    }
    if (lastDay >= 9) {
      await tx(d(9), 'Car Loan EMI', [
        { accountId: carLoan.id, amount: 1140000n },
        { accountId: bank.id, amount: -1140000n },
      ], { source: 'RECURRING', tags: ['emi'] });
    }
    if (lastDay >= 12) {
      await invest(d(12), 'SIP - Nifty 50 Index', nifty.id, [{ amount: 4500000n, units: 166 }]);
    }
    if (m === 15) {
      await invest(d(20), 'Parag Parikh Flexi Cap - lumpsum', ppfcf.id, [{ amount: 12000000n, units: 150 }]);
    }
    if (m === 6) {
      await invest(d(20), 'Parag Parikh Flexi Cap - lumpsum', ppfcf.id, [{ amount: 9000000n, units: 100 }]);
    }
    if (m === 2) {
      await invest(d(20), 'Parag Parikh Flexi Cap - partial redemption', ppfcf.id, [{ amount: -6769600n, units: -80 }]);
    }

    await spend(d(1), 'BigBasket monthly groceries', expenseCats.Groceries, 412000, bank, { tags: ['food'] });
    await spend(d(1), 'Swiggy dinner', expenseCats['Dining & Cafes'], 86000, cash, { tags: ['food'] });

    const upTo = Math.min(lastDay, 28);
    for (let day = 2; day <= upTo; day++) {
      const r = rnd();
      const useCard = m % 2 === 0 ? card : bank;
      if (r < 0.06) {
        await spend(d(day), pick(['BigBasket', 'Zepto', 'Blinkit groceries']), expenseCats.Groceries, round100(between(260000, 720000)), bank, { tags: ['food'] });
      }
      if (r < 0.12) {
        await spend(d(day), pick(['Third Wave Coffee', 'Truffles', 'Swiggy order', 'Dyu Art Cafe', 'Zomato dinner']), expenseCats['Dining & Cafes'], round100(between(32000, 168000)), useCard, { tags: ['food'] });
      }
      if (r < 0.155) {
        await spend(d(day), pick(['Uber', 'Ola', 'Indian Oil fuel', 'Metro card top-up']), expenseCats['Transport & Fuel'], round100(between(18000, 240000)), useCard);
      }
      if (r < 0.17) {
        await spend(d(day), pick(['Myntra', 'Amazon order', 'H&M', 'Decathlon']), expenseCats.Shopping, round100(between(89000, 690000)), useCard);
      }
      if (r < 0.18) {
        await spend(d(day), pick(['Apollo Pharmacy', 'Practo consult', 'Cult.fit']), expenseCats['Health & Pharmacy'], round100(between(45000, 280000)));
      }
      if (r < 0.19) {
        await spend(d(day), pick(['PVR Cinemas', 'Blossom Book House', 'Steam games']), expenseCats.Entertainment, round100(between(24000, 98000)), useCard);
      }
      if (r < 0.198) {
        await spend(d(day), pick(['Udemy course', 'Coursera subscription']), expenseCats.Education, round100(between(99000, 349000)));
      }
    }

    if (m % 2 === 1 && upTo >= 14) {
      await tx(d(14), 'Credit card bill payment', [
        { accountId: card.id, amount: 1800000n },
        { accountId: bank.id, amount: -1800000n },
      ]);
    }
    if (upTo >= 6) {
      await spend(d(6), 'BESCOM electricity', expenseCats.Utilities, round100(between(240000, 460000)) + (m % 4) * 10000);
      await spend(d(6), 'ACT Fibernet', expenseCats.Utilities, 129900, bank, { source: 'RECURRING' });
    }
    if (upTo >= 2) await spend(d(2), 'Netflix subscription', expenseCats['Streaming & Apps'], 64900, card, { source: 'RECURRING', tags: ['subscription'] });
    if (upTo >= 8) await spend(d(8), 'Spotify Premium', expenseCats['Streaming & Apps'], 11900, card, { source: 'RECURRING', tags: ['subscription'] });
    if (upTo >= 15) await spend(d(15), 'HDFC Life term insurance', expenseCats.Insurance, 129000, bank, { source: 'RECURRING' });
    if (upTo >= 20) await spend(d(20), 'Airtel postpaid', expenseCats.Utilities, 79900, bank, { source: 'RECURRING' });
    if (m === 2 && upTo >= 22) await spend(d(22), 'MakeMyTrip - Coorg weekend', expenseCats.Travel, 2460000, card, { tags: ['travel'] });
    if (m === 5 && upTo >= 11) await spend(d(11), 'IndiGo - Goa flights', expenseCats.Travel, 1280000, card, { tags: ['travel'] });
  }

  // Pending draft entries for inbox/approval demo
  spend(now, 'Zomato lunch (draft)', expenseCats['Dining & Cafes'], 54000, card, {
    status: 'DRAFT',
    source: 'AUTOMATION',
    tags: ['draft'],
  });
  spend(now, 'Zepto fresh vegetables (draft)', expenseCats.Groceries, 89500, bank, {
    status: 'DRAFT',
    source: 'IMPORT',
    tags: ['draft'],
  });

  // Bulk-insert all queued transactions & splits in just 2 SQL round-trips
  const createdTxs = await prisma.transaction.createManyAndReturn({
    data: queuedTxs.map(({ splits: _splits, ...row }) => row),
    select: { id: true },
  });
  const allSplits = [];
  for (let i = 0; i < queuedTxs.length; i += 1) {
    const txId = createdTxs[i].id;
    for (const s of queuedTxs[i].splits) {
      allSplits.push({
        transactionId: txId,
        accountId: s.accountId,
        amount: s.amount,
        ...(s.units !== undefined ? { units: s.units } : {}),
      });
    }
  }
  await prisma.transactionSplit.createMany({ data: allSplits });

  // Modern BudgetPlan showcasing both pinned accounts AND dynamic categoryKeys
  const monthKeyOf = (date) => {
    const { year, month } = zonedParts(date);
    return `${year}-${String(month).padStart(2, '0')}`;
  };
  const planMonth = monthKeyOf(now);
  const plan = await prisma.budgetPlan.create({
    data: {
      userId: uid,
      name: 'Monthly plan',
      period: 'MONTHLY',
      mode: 'PERCENT',
      rolloverDefault: true,
      anchorMonth: planMonth,
    },
  });

  const group = (label, percent, order, opts = {}, parent = null) =>
    prisma.budgetLine.create({
      data: {
        planId: plan.id,
        parentId: parent?.id ?? null,
        label,
        percent,
        order,
        rollover: Boolean(opts.rollover),
        accountIds: (opts.accounts ?? []).map((a) => a.id),
        categoryKeys: opts.categoryKeys ?? [],
      },
    });

  const home = await group('Home', 24, 0);
  await group('Rent', 15, 0, { accounts: [expenseCats.Rent] }, home);
  await group('Utilities', 5, 1, { accounts: [expenseCats.Utilities], rollover: true }, home);
  await group('Insurance', 4, 2, { accounts: [expenseCats.Insurance] }, home);

  const living = await group('Everyday', 23, 1);
  // Dynamic category lines — any new account created under food/groceries/subscriptions/entertainment is tracked automatically!
  await group('Food & Groceries', 14, 0, { categoryKeys: ['food', 'groceries'], rollover: true }, living);
  await group('Transport', 4, 1, { accounts: [expenseCats['Transport & Fuel']] }, living);
  await group('Shopping', 5, 2, { accounts: [expenseCats.Shopping], rollover: true }, living);

  const lifestyle = await group('Lifestyle', 13, 2);
  await group('Subscriptions & Fun', 3, 0, { categoryKeys: ['subscriptions', 'entertainment'] }, lifestyle);
  await group('Health', 3, 1, { accounts: [expenseCats['Health & Pharmacy']] }, lifestyle);
  await group('Education', 2, 2, { accounts: [expenseCats.Education] }, lifestyle);
  await group('Travel', 5, 3, { accounts: [expenseCats.Travel], rollover: true }, lifestyle);

  await group('Save and invest', 15, 3, { accounts: [nifty, ppfcf] });

  const firstOfMonth = new Date(Date.UTC(today.year, today.month - 1, 1));
  const leadingDays = (firstOfMonth.getUTCDay() + 6) % 7;
  await prisma.budgetWeek.createMany({
    data: Array.from({ length: 5 }, (_, index) => ({
      planId: plan.id,
      monthKey: planMonth,
      weekIndex: index + 1,
      weekStart: zonedDayStart(today.year, today.month, 1 - leadingDays + index * 7),
      incomePaise: index === 0 ? 28500000n : index === 2 ? 4200000n : 0n,
    })),
  });

  // Goals
  await prisma.goal.createMany({
    data: [
      {
        userId: uid,
        name: 'Emergency Fund',
        targetAmount: 60000000n,
        targetDate: new Date(Date.UTC(today.year + 1, 5, 30)),
        linkedAccountId: emergency.id,
        baselineBalancePaise: 0n,
        baselineAt: openingDate,
        notes: 'Six months of core living expenses',
      },
      {
        userId: uid,
        name: 'Japan Autumn Trip',
        targetAmount: 35000000n,
        targetDate: new Date(Date.UTC(today.year + 1, 10, 15)),
        savedPaise: 14500000n,
        notes: 'Flights, rail pass, and stays',
      },
      {
        userId: uid,
        name: 'Upgrade Laptop',
        targetAmount: 18000000n,
        targetDate: new Date(Date.UTC(today.year + 1, 2, 31)),
        savedPaise: 9200000n,
        notes: 'Workstation upgrade',
      },
    ],
  });

  // Recurring rules
  const nextMonthStart = (day) => zonedDayStart(today.year, today.month + 1, day);
  await prisma.recurringRule.createMany({
    data: [
      {
        userId: uid,
        name: 'Salary credit',
        rrule: 'FREQ=MONTHLY;BYMONTHDAY=1',
        timezone: USER_TZ,
        startDate: openingDate,
        nextRunAt: nextMonthStart(1),
        mode: 'AUTO_POST',
        remindDaysBefore: 1,
        template: {
          description: 'Salary credit - Northwind Labs',
          lines: [
            { accountId: bank.id, amountPaise: '28500000' },
            { accountId: salary.id, amountPaise: '-28500000' },
          ],
        },
      },
      {
        userId: uid,
        name: 'House rent',
        rrule: 'FREQ=MONTHLY;BYMONTHDAY=3',
        timezone: USER_TZ,
        startDate: openingDate,
        nextRunAt: nextMonthStart(3),
        mode: 'CONFIRM',
        remindDaysBefore: 3,
        template: {
          description: 'Rent - Indiranagar flat',
          lines: [
            { accountId: expenseCats.Rent.id, amountPaise: '4200000' },
            { accountId: bank.id, amountPaise: '-4200000' },
          ],
        },
      },
      {
        userId: uid,
        name: 'Home Loan EMI',
        rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
        timezone: USER_TZ,
        startDate: openingDate,
        nextRunAt: nextMonthStart(5),
        mode: 'CONFIRM',
        remindDaysBefore: 2,
        template: {
          description: 'Home Loan EMI',
          lines: [
            { accountId: homeLoan.id, amountPaise: '2850000' },
            { accountId: bank.id, amountPaise: '-2850000' },
          ],
        },
      },
      {
        userId: uid,
        name: 'Nifty 50 SIP',
        rrule: 'FREQ=MONTHLY;BYMONTHDAY=12',
        timezone: USER_TZ,
        startDate: openingDate,
        nextRunAt: nextMonthStart(12),
        mode: 'AUTO_POST',
        remindDaysBefore: 1,
        template: {
          description: 'SIP - Nifty 50 Index',
          lines: [
            { accountId: nifty.id, amountPaise: '4500000', units: 166 },
            { accountId: bank.id, amountPaise: '-4500000' },
          ],
        },
      },
      {
        userId: uid,
        name: 'Netflix',
        rrule: 'FREQ=MONTHLY;BYMONTHDAY=2',
        timezone: USER_TZ,
        startDate: openingDate,
        nextRunAt: nextMonthStart(2),
        mode: 'AUTO_POST',
        remindDaysBefore: 0,
        template: {
          description: 'Netflix subscription',
          lines: [
            { accountId: expenseCats['Streaming & Apps'].id, amountPaise: '64900' },
            { accountId: card.id, amountPaise: '-64900' },
          ],
        },
      },
    ],
  });

  // Shared Split Group (Dasan + Vijayan)
  const splitGroup = await prisma.splitGroup.create({
    data: {
      userId: uid,
      name: 'Goa Weekend',
      emoji: '🌴',
      postingMode: 'DRAFT',
    },
  });
  const meMember = await prisma.splitMember.create({
    data: {
      groupId: splitGroup.id,
      name: 'Dasan',
      email: EMAIL,
      isMe: true,
      userId: uid,
      status: 'ACTIVE',
      postAccountId: expenseCats.Travel.id,
    },
  });
  const vijayanMember = await prisma.splitMember.create({
    data: {
      groupId: splitGroup.id,
      name: 'Vijayan',
      email: PEER_EMAIL,
      isMe: false,
      userId: peer.id,
      status: 'ACTIVE',
      accountId: vijayanReceivable.id,
      invitedAt: now,
      respondedAt: now,
    },
  });

  const villaDate = zonedDayStart(today.year, today.month, Math.max(1, today.day - 6));
  const villaExpense = await prisma.splitExpense.create({
    data: {
      groupId: splitGroup.id,
      entryType: 'EXPENSE',
      description: 'Beach villa booking (2 nights)',
      amountPaise: 1200000n,
      date: villaDate,
      category: 'travel',
      paidById: meMember.id,
      accountId: card.id,
      categoryAccountId: expenseCats.Travel.id,
      status: 'APPROVED',
      shares: {
        create: [
          { memberId: meMember.id, amountPaise: 600000n },
          { memberId: vijayanMember.id, amountPaise: 600000n },
        ],
      },
    },
  });
  // Keep receivable ledger in sync with Vijayan's share so balances match books
  const splitTx = await prisma.transaction.create({
    data: {
      date: villaDate,
      description: 'Beach villa booking - Vijayan share',
      userId: uid,
      status: 'COMPLETED',
      source: 'MANUAL',
      tags: ['split'],
      splits: {
        create: [
          { accountId: vijayanReceivable.id, amount: 600000n },
          { accountId: card.id, amount: -600000n },
        ],
      },
    },
  });
  await prisma.splitExpense.update({
    where: { id: villaExpense.id },
    data: { transactionId: splitTx.id },
  });

  const dinnerDate = zonedDayStart(today.year, today.month, Math.max(1, today.day - 4));
  await prisma.splitExpense.create({
    data: {
      groupId: splitGroup.id,
      entryType: 'EXPENSE',
      description: 'Shack dinner at Anjuna',
      amountPaise: 320000n,
      date: dinnerDate,
      category: 'food',
      paidById: vijayanMember.id,
      status: 'APPROVED',
      shares: {
        create: [
          { memberId: meMember.id, amountPaise: 160000n },
          { memberId: vijayanMember.id, amountPaise: 160000n },
        ],
      },
    },
  });

  // 12 month-end NetWorthSnapshots computed in memory from queued ledger splits (no N+1 DB queries)
  const assetIds = new Set([bank.id, cash.id, emergency.id, ppfcf.id, nifty.id, tcs.id, sgb.id, vijayanReceivable.id]);
  const liabilityIds = new Set([card.id, homeLoan.id, carLoan.id]);
  const ledgerEntries = [
    ...queuedTxs.filter((row) => row.status === 'COMPLETED'),
    {
      date: villaDate,
      status: 'COMPLETED',
      splits: [
        { accountId: vijayanReceivable.id, amount: 600000n },
        { accountId: card.id, amount: -600000n },
      ],
    },
  ];
  const snapshots = [];
  for (let m = 12; m >= 1; m--) {
    const lastDay = new Date(Date.UTC(today.year, today.month - m, 0));
    const date = zonedDayStart(lastDay.getUTCFullYear(), lastDay.getUTCMonth() + 1, lastDay.getUTCDate());
    const asOfMs = date.getTime() + 24 * 60 * 60 * 1000 - 1;
    const balanceOf = new Map();
    for (const row of ledgerEntries) {
      if (row.date.getTime() > asOfMs) continue;
      for (const s of row.splits) {
        balanceOf.set(s.accountId, (balanceOf.get(s.accountId) ?? 0n) + s.amount);
      }
    }
    let assets = 0n;
    let liabilities = 0n;
    for (const [accountId, value] of balanceOf) {
      if (assetIds.has(accountId)) assets += value;
      else if (liabilityIds.has(accountId)) liabilities += value < 0n ? -value : value;
    }
    snapshots.push({
      date,
      userId: uid,
      netWorth: Number(assets - liabilities),
      assets: Number(assets),
      liabilities: Number(liabilities),
    });
  }
  await prisma.netWorthSnapshot.createMany({ data: snapshots });

  // Sample finScript automation using canonical subType slugs
  await prisma.automation.create({
    data: {
      userId: uid,
      name: 'Pay yourself first',
      description: 'Every Monday at 9am, moves a fixed amount into your second liquid asset account.',
      triggerType: 'SCHEDULE',
      triggerConfig: { cron: '0 9 * * 1' },
      variables: { amountPaise: 500000 },
      script: `const asset = accounts.filter((a) => a.type === 'ASSET');
const liquid = asset.filter((a) => ['savings', 'current', 'cash', 'wallet'].includes(a.subType));
const pool = (liquid.length > 1 ? liquid : asset).slice().sort((a, b) => b.balancePaise - a.balancePaise);
const from = pool.find((a) => a.name === vars.from) || pool[0];
const to = pool.find((a) => a.name === vars.to) || pool[1];
if (!from || !to || from.name === to.name) throw new Error('Add another asset account to move money into');
const amount = Number(vars.amountPaise || 500000);
post('Weekly savings transfer', [
  { account: from.name, amount: -amount },
  { account: to.name, amount }
], { date: today() });
log('Moved ' + (amount / 100).toFixed(2) + ' from ' + from.name + ' to ' + to.name);`,
    },
  });

  // Notifications
  await prisma.notification.createMany({
    data: [
      {
        userId: uid,
        type: 'AUTOMATION',
        title: '2 draft entries ready to review',
        body: 'Zomato lunch (₹540) and Zepto fresh vegetables (₹895) are waiting in your draft inbox.',
        href: '/transactions?status=DRAFT',
      },
      {
        userId: uid,
        type: 'BUDGET',
        title: 'Dynamic category budget active',
        body: 'Your Food & Groceries line automatically tracks any new account added under Food or Groceries.',
        href: '/budgets',
      },
    ],
  });

  console.log(`Seeded demo account: ${EMAIL} / ${PASSWORD}`);
  console.log(`Seeded demo split peer: ${PEER_EMAIL} / ${PASSWORD}`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
