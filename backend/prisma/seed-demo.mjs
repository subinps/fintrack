/**
 * Demo seed — DEVELOPMENT / DEMO DATABASES ONLY.
 *
 * This script DELETES existing rows and then creates a demo account with a
 * publicly documented password (see README). Never run it against a
 * production database: it would wipe real ledgers and leave a known-password
 * account behind. It refuses to run when NODE_ENV=production unless
 * SEED_DEMO_I_UNDERSTAND_THIS_WIPES_DATA=true is set explicitly.
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

if (
  process.env.NODE_ENV === 'production' &&
  process.env.SEED_DEMO_I_UNDERSTAND_THIS_WIPES_DATA !== 'true'
) {
  console.error(
    'seed-demo: refusing to run with NODE_ENV=production. ' +
      'This seed wipes data and creates a known-password demo account. ' +
      'If this really is a disposable demo database, set SEED_DEMO_I_UNDERSTAND_THIS_WIPES_DATA=true.',
  );
  process.exit(1);
}

const prisma = new PrismaClient();
const EMAIL = 'demo@fynd.money';
const PASSWORD = 'demo1234';

let seed = 20261127;
const rnd = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const between = (a, b) => Math.round(a + rnd() * (b - a));
const round = (n) => Math.round(n / 100) * 100;

// The seeded user's timezone (schema default). Day and month markers must match the
// backend's convention, or a snapshot lands in the wrong month when the process runs in UTC.
const USER_TZ = 'Asia/Kolkata';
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

async function main() {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "TransactionSplit", "Transaction", "Account", "NetWorthSnapshot", "Session", "User" CASCADE'
  );
  const hash = await bcrypt.hash(PASSWORD, 10);
  const user = await prisma.user.create({
    data: { email: EMAIL, password: hash, name: 'Aarav Menon', isVerified: true },
  });
  const uid = user.id;

  const acc = async (name, type, subType, extra = {}) =>
    prisma.account.create({ data: { name, type, subType, userId: uid, ...extra } });

  const bank = await acc('HDFC Savings', 'ASSET', 'Bank');
  const cash = await acc('Cash wallet', 'ASSET', 'Cash');
  const ppfcf = await acc('Parag Parikh Flexi Cap', 'ASSET', 'mutual-fund', {
    symbol: 'PPFCF', units: 512, lastMarketPrice: 846.2, lastMarketUpdate: new Date(),
  });
  const nifty = await acc('Nifty 50 Index', 'ASSET', 'mutual-fund', {
    symbol: 'NIF50', units: 940, lastMarketPrice: 271.35, lastMarketUpdate: new Date(),
  });
  const card = await acc('HDFC Credit Card', 'LIABILITY', 'Credit Card');
  const homeLoan = await acc('Home loan', 'LIABILITY', 'loan', {
    interestRate: 8.6, dueDate: new Date('2026-12-05'),
  });
  const carLoan = await acc('Car loan', 'LIABILITY', 'loan', {
    interestRate: 9.4, dueDate: new Date('2026-12-10'),
  });

  const expenseCats = {};
  for (const [name, sub] of [
    ['Rent', 'Housing'], ['Groceries', 'Food'], ['Dining & Cafes', 'Food'],
    ['Transport', 'Mobility'], ['Utilities', 'Home'], ['Shopping', 'Lifestyle'],
    ['Health', 'Wellbeing'], ['Entertainment', 'Lifestyle'], ['Insurance', 'Protection'],
    ['Travel', 'Lifestyle'], ['Education', 'Growth'],
  ]) {
    expenseCats[name] = await acc(name, 'EXPENSE', sub);
  }
  const openingEquity = await acc('Opening Balance', 'EQUITY', 'Capital');
  const salary = await acc('Salary', 'INCOME', 'Primary');
  const freelance = await acc('Freelance', 'INCOME', 'Side');
  const dividends = await acc('Dividends', 'INCOME', 'Passive');

  const tx = async (date, description, splits) => {
    await prisma.transaction.create({
      data: { date, description, userId: uid, status: 'COMPLETED', splits: { create: splits } },
    });
  };
  const spend = async (date, description, category, amount, paidWith = bank) => {
    await tx(date, description, [
      { accountId: category.id, amount: BigInt(amount) },
      { accountId: paidWith.id, amount: BigInt(-amount) },
    ]);
  };

  // Anchored on the day the seed runs, so the demo always has a live current month.
  const now = new Date();
  const today = zonedParts(now);
  const start = new Date(now);
  start.setDate(start.getDate() - 430);
  const opening = new Date(start);
  opening.setDate(3);
  const openingSplits = [
    { accountId: bank.id, amount: 150000000n },
    { accountId: cash.id, amount: 1200000n },
    { accountId: homeLoan.id, amount: -220000000n },
    { accountId: carLoan.id, amount: -62000000n },
  ];
  // Double entry: whatever the assets and loans do not explain is the owner's opening capital.
  const openingDrift = openingSplits.reduce((sum, split) => sum + split.amount, 0n);
  await tx(opening, 'Opening balances', [...openingSplits, { accountId: openingEquity.id, amount: -openingDrift }]);

  // Investment activity with units, so the tax module can compute lot-wise gains.
  const invest = (date, description, fundId, legs) => {
    // legs: [{ amount, units }] buys and sells on the fund, settled from the bank.
    const invested = legs.reduce((sum, leg) => sum + leg.amount, 0n);
    return tx(date, description, [
      ...legs.map((leg) => ({ accountId: fundId, amount: leg.amount, units: leg.units })),
      { accountId: bank.id, amount: -invested },
    ]);
  };

  const monthsBack = 15;
  for (let m = monthsBack; m >= 0; m--) {
    const d = (day) => new Date(zonedDayStart(today.year, today.month - m, day).getTime() + 10 * 60 * 60 * 1000);
    const isCurrent = m === 0;
    const lastDay = isCurrent ? today.day : 28;

    await tx(d(1), 'Salary credit - Northwind Labs', [
      { accountId: bank.id, amount: 28500000n },
      { accountId: salary.id, amount: -28500000n },
    ]);
    if (m % 3 === 0) {
      await tx(d(18), 'Freelance invoice - Meridian Studio', [
        { accountId: bank.id, amount: 4200000n },
        { accountId: freelance.id, amount: -4200000n },
      ]);
    }
    if (m % 4 === 1) {
      await tx(d(22), 'Dividend - Nifty 50 Index', [
        { accountId: bank.id, amount: 380000n },
        { accountId: dividends.id, amount: -380000n },
      ]);
    }
    await spend(d(3), 'Rent - Indiranagar flat', expenseCats.Rent, 4200000);
    await tx(d(5), 'Home loan EMI payment', [
      { accountId: homeLoan.id, amount: 2850000n },
      { accountId: bank.id, amount: -2850000n },
    ]);
    await tx(d(9), 'Car loan EMI', [
      { accountId: carLoan.id, amount: 1140000n },
      { accountId: bank.id, amount: -1140000n },
    ]);
    await invest(d(12), 'SIP - Nifty 50 Index', nifty.id, [{ amount: 4500000n, units: 166 }]);
    // Fund purchases and one partial redemption with units, so the Tax tab
    // shows a lot-wise FIFO capital gains statement. The 14-month-old tranche
    // crosses 365 days by the sale, the later one does not.
    if (m === 15) {
      await invest(d(20), 'Parag Parikh Flexi Cap - lumpsum', ppfcf.id, [{ amount: 12000000n, units: 150 }]);
    }
    if (m === 6) {
      await invest(d(20), 'Parag Parikh Flexi Cap - lumpsum', ppfcf.id, [{ amount: 9000000n, units: 100 }]);
    }
    if (m === 2) {
      await invest(d(20), 'Parag Parikh Flexi Cap - redemption', ppfcf.id, [{ amount: -6769600n, units: -80 }]);
    }
    // The Food budget line groups two ledgers, so the demo posts to both on day one.
    await spend(d(1), 'BigBasket monthly groceries', expenseCats.Groceries, 412000);
    await spend(d(1), 'Swiggy dinner', expenseCats['Dining & Cafes'], 86000, cash);

    const upTo = Math.min(lastDay, 28);
    for (let day = 2; day <= upTo; day++) {
      const r = rnd();
      const useCard = m % 2 === 0 ? card : bank;
      if (r < 0.055) await spend(d(day), pick(['BigBasket', 'Zepto', 'Blinkit groceries']), expenseCats.Groceries, round(between(260000, 720000)));
      if (r < 0.115) await spend(d(day), pick(['Third Wave Coffee', 'Truffles', 'Swiggy order', 'Dyu Art Cafe', 'Zomato dinner']), expenseCats['Dining & Cafes'], round(between(32000, 168000)), useCard);
      if (r < 0.15) await spend(d(day), pick(['Uber', 'Ola', 'Indian Oil fuel', 'Metro card top-up']), expenseCats.Transport, round(between(18000, 240000)), useCard);
      if (r < 0.163) await spend(d(day), pick(['Myntra', 'Amazon order', 'H&M', 'Decathlon']), expenseCats.Shopping, round(between(89000, 690000)), useCard);
      if (r < 0.172) await spend(d(day), pick(['Apollo Pharmacy', 'Practo consult', 'Cult fit']), expenseCats.Health, round(between(45000, 280000)));
      if (r < 0.18) await spend(d(day), pick(['PVR Cinemas', 'Bookshop - Blossom', 'Steam games']), expenseCats.Entertainment, round(between(24000, 98000)), useCard);
      if (r < 0.185) await spend(d(day), pick(['Udemy course', 'Coursera']), expenseCats.Education, round(between(99000, 349000)));
    }
    if (m % 2 === 1 && upTo >= 14) {
      await tx(d(14), 'Credit card bill payment', [
        { accountId: card.id, amount: 1800000n },
        { accountId: bank.id, amount: -1800000n },
      ]);
    }
    if (upTo >= 6) await spend(d(6), 'BESCOM electricity', expenseCats.Utilities, round(between(240000, 460000)) + (m % 4) * 10000);
    if (upTo >= 6) await spend(d(6), 'ACT Fibernet', expenseCats.Utilities, 129900);
    if (upTo >= 2) await spend(d(2), 'Netflix subscription', expenseCats.Entertainment, 64900, card);
    if (upTo >= 8) await spend(d(8), 'Spotify Premium', expenseCats.Entertainment, 11900, card);
    if (upTo >= 15) await spend(d(15), 'HDFC Life term insurance', expenseCats.Insurance, 129000);
    if (upTo >= 20) await spend(d(20), 'Airtel postpaid', expenseCats.Utilities, 79900);
    if (m === 2 && upTo >= 22) await spend(d(22), 'MakeMyTrip - Coorg weekend', expenseCats.Travel, 2460000, card);
    if (m === 5 && upTo >= 11) await spend(d(11), 'IndiGo - Goa flights', expenseCats.Travel, 1280000, card);
  }

  const monthKeyOf = (date) => {
    const { year, month } = zonedParts(date);
    return `${year}-${String(month).padStart(2, '0')}`;
  };
  const planMonth = monthKeyOf(now);
  const plan = await prisma.budgetPlan.create({
    data: { userId: uid, name: 'Monthly plan', period: 'MONTHLY', mode: 'PERCENT', anchorMonth: planMonth },
  });
  const group = (label, percent, order, categories = [], parent = null) =>
    prisma.budgetLine.create({
      data: {
        planId: plan.id,
        parentId: parent?.id ?? null,
        label,
        percent,
        order,
        accountIds: categories.map((category) => category.id),
      },
    });
  const line = (parent, category, percent, order) =>
    prisma.budgetLine.create({
      data: { planId: plan.id, parentId: parent.id, accountIds: [category.id], percent, order },
    });

  const home = await group('Home', 24, 0);
  await line(home, expenseCats.Rent, 15, 0);
  await line(home, expenseCats.Utilities, 5, 1);
  await line(home, expenseCats.Insurance, 4, 2);

  const living = await group('Everyday', 23, 1);
  // One line may group several ledgers: groceries and eating out share one food budget.
  await group('Food', 14, 0, [expenseCats.Groceries, expenseCats['Dining & Cafes']], living);
  await line(living, expenseCats.Transport, 4, 1);
  await line(living, expenseCats.Shopping, 5, 2);

  const lifestyle = await group('Lifestyle', 13, 2);
  await line(lifestyle, expenseCats.Entertainment, 3, 0);
  await line(lifestyle, expenseCats.Health, 3, 1);
  await line(lifestyle, expenseCats.Education, 2, 2);
  await line(lifestyle, expenseCats.Travel, 5, 3);

  await group('Save and invest', 15, 3);

  const monday = new Date(Date.UTC(today.year, today.month - 1, 1));
  const leadingDays = (monday.getUTCDay() + 6) % 7;
  await prisma.budgetWeek.createMany({
    data: Array.from({ length: 5 }, (_, index) => ({
      planId: plan.id,
      monthKey: planMonth,
      weekIndex: index + 1,
      weekStart: zonedDayStart(today.year, today.month, 1 - leadingDays + index * 7),
      incomePaise: index === 0 ? 2850000n : index === 2 ? 420000n : 0n,
    })),
  });

  // Month-end snapshots come from the seeded ledger, read the same way computeNetWorth()
  // reads a past date (cost basis, no historical market prices), so the history joins up
  // with today's live point instead of jumping the day the demo is seeded.
  const snapshotAccounts = await prisma.account.findMany({
    where: { userId: uid, type: { in: ['ASSET', 'LIABILITY'] } },
    select: { id: true, type: true },
  });
  const snapshots = [];
  for (let m = 12; m >= 1; m--) {
    // Last day of the month m months back, in the user's own calendar (0 = day before the 1st).
    const lastDay = new Date(Date.UTC(today.year, today.month - m, 0));
    const date = zonedDayStart(lastDay.getUTCFullYear(), lastDay.getUTCMonth() + 1, lastDay.getUTCDate());
    const asOf = new Date(date.getTime() + 24 * 60 * 60 * 1000 - 1);
    const balances = await prisma.transactionSplit.groupBy({
      by: ['accountId'],
      where: {
        account: { userId: uid },
        transaction: { status: 'COMPLETED', deletedAt: null, date: { lte: asOf } },
      },
      _sum: { amount: true },
    });
    const balanceOf = new Map(balances.map((row) => [row.accountId, Number(row._sum.amount ?? 0n)]));
    let assets = 0;
    let liabilities = 0;
    for (const account of snapshotAccounts) {
      const value = balanceOf.get(account.id) ?? 0;
      if (account.type === 'ASSET') assets += value;
      else liabilities += Math.abs(value);
    }
    snapshots.push({
      date,
      userId: uid,
      netWorth: Math.round(assets - liabilities),
      assets: Math.round(assets),
      liabilities: Math.round(liabilities),
    });
  }
  await prisma.netWorthSnapshot.createMany({ data: snapshots });

  await prisma.automation.create({
    data: {
      userId: uid,
      name: 'Pay yourself first',
      description: 'Every Monday at 9am, moves a fixed amount into your second asset account.',
      triggerType: 'SCHEDULE',
      triggerConfig: { cron: '0 9 * * 1' },
      variables: { amountPaise: 500000 },
      script: `const asset = accounts.filter((a) => a.type === 'ASSET');
const liquid = asset.filter((a) => ['Bank', 'Cash', 'Savings'].includes(a.subType));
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

  console.log('Seeded', EMAIL, '/', PASSWORD);
}

main().then(() => prisma.$disconnect()).catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
