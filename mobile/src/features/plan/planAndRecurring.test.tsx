import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SnackbarProvider, ThemeProvider } from '../../design-system';
import api from '../../lib/api';
import { ContributeGoalSheet, GoalFormSheet, NewPlanSheet, PlanLinesSheet } from './PlanSheets';
import { toPlanLinesPayload } from '../../hooks/useBudgetPlans';
import { AppErrorBoundary } from '../../components/AppErrorBoundary';
import { RuleEditorSheet } from '../recurring/RuleEditorSheet';
import type { PlanStatus } from '../../hooks/useBudgetPlans';
import type { Goal } from '../../hooks/useBudgets';
import type { Account } from '../../hooks/useQueries';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn().mockResolvedValue(null),
  setItemAsync: jest.fn().mockResolvedValue(undefined),
  deleteItemAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(),
  selectionAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'Light' },
}));

jest.mock('react-native-gesture-handler', () => {
  const actual = jest.requireActual('react-native-gesture-handler');
  const { View } = require('react-native');
  return {
    ...actual,
    GestureHandlerRootView: ({ children, ...props }: any) => <View {...props}>{children}</View>,
  };
});

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const clients: QueryClient[] = [];

afterEach(() => {
  while (clients.length) clients.pop()?.clear();
});

function wrap(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { gcTime: 0 } } });
  clients.push(client);
  return render(
    <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
      <QueryClientProvider client={client}>
        <ThemeProvider>
          <SnackbarProvider>{ui}</SnackbarProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

const ACCOUNTS: Account[] = [
  { id: 1, name: 'HDFC Savings', type: 'ASSET', subType: 'savings', balance: '500000' },
  { id: 2, name: 'Emergency Pot', type: 'ASSET', subType: 'savings', balance: '200000' },
  { id: 3, name: 'Groceries', type: 'EXPENSE', subType: 'Food', balance: '0' },
];

describe('Budgets, Plans, Goals & Recurring sheets', () => {
  it('submits NewPlanSheet with mode and anchorMonth matching web backend contract', async () => {
    const postSpy = jest.spyOn(api, 'post').mockResolvedValueOnce({
      data: { plan: { id: 'p1', name: 'Monthly plan', version: 1 } },
    } as any);
    const putSpy = jest.spyOn(api, 'put').mockResolvedValueOnce({
      data: { plan: { id: 'p1', name: 'Monthly plan', version: 2 } },
    } as any);
    const onClose = jest.fn();

    const { getByRole } = wrap(<NewPlanSheet visible monthKey="2026-12" onClose={onClose} />);
    await waitFor(() => expect(getByRole('button', { name: 'Next: Set up lines' })).toBeTruthy());
    fireEvent.press(getByRole('button', { name: 'Next: Set up lines' }));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        '/budget-plans',
        expect.objectContaining({
          name: 'Monthly plan',
          period: 'MONTHLY',
          mode: 'PERCENT',
          anchorMonth: '2026-12',
        }),
      );
      expect(putSpy).toHaveBeenCalledWith(
        '/budget-plans/p1/lines',
        expect.objectContaining({
          version: 1,
          lines: expect.arrayContaining([
            expect.objectContaining({ order: 0 }),
          ]),
        }),
      );
      expect(onClose).toHaveBeenCalled();
    });
    postSpy.mockRestore();
    putSpy.mockRestore();
  });

  it('allows selecting expense accounts and saving lines in PlanLinesSheet', async () => {
    const putSpy = jest.spyOn(api, 'put').mockResolvedValueOnce({
      data: { plan: { id: 'p1', version: 2 } },
    } as any);
    const plan: PlanStatus = {
      id: 'p1',
      name: 'Monthly plan',
      period: 'MONTHLY',
      mode: 'PERCENT',
      anchorMonth: '2026-12',
      rolloverDefault: false,
      version: 1,
      monthKey: '2026-12',
      windowStart: '2026-12-01T00:00:00.000Z',
      windowEnd: '2026-12-31T23:59:59.999Z',
      daysLeft: 20,
      incomePaise: '1000000',
      totalTargetPaise: '0',
      totalSpentPaise: '0',
      totalRemainingPaise: '0',
      percentOfIncomeUsed: 0,
      unallocatedPaise: '1000000',
      unallocatedPercent: 100,
      totalPercent: 0,
      warnings: [],
      lines: [],
    };
    const onClose = jest.fn();

    const { getByRole, getByText, getByPlaceholderText } = wrap(
      <PlanLinesSheet visible plan={plan} accounts={ACCOUNTS} onClose={onClose} />,
    );

    await waitFor(() => expect(getByText('Pick expense accounts…')).toBeTruthy());
    fireEvent.press(getByRole('button', { name: 'Pick expense accounts for this line' }));
    await waitFor(() => expect(getByText('Groceries')).toBeTruthy());
    fireEvent.press(getByText('Groceries'));
    fireEvent.press(getByRole('button', { name: 'Done selecting' }));

    fireEvent.changeText(getByPlaceholderText('20'), '25');
    fireEvent.press(getByRole('button', { name: 'Save plan' }));

    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith(
        '/budget-plans/p1/lines',
        expect.objectContaining({
          version: 1,
          lines: [
            expect.objectContaining({
              accountIds: [3],
              label: 'Groceries',
              percent: 25,
            }),
          ],
        }),
      );
      expect(onClose).toHaveBeenCalled();
    });
    putSpy.mockRestore();
  });

  it('sends required fromAccountId or schedules auto-contribute for account-linked goals', async () => {
    const postSpy = jest.spyOn(api, 'post').mockResolvedValueOnce({ data: { data: {} } } as any);
    const goal: Goal = {
      id: 'g1',
      name: 'Emergency fund',
      targetAmount: '5000000',
      targetDate: null,
      linkedAccountId: 2,
      linkedAccountName: 'Emergency Pot',
      recurringRuleId: null,
      savedPaise: '200000',
      progressPaise: '200000',
      remainingPaise: '4800000',
      percentComplete: 4,
      monthsLeft: null,
      requiredMonthlyPaise: null,
      status: 'ON_TRACK',
      notes: null,
      createdAt: '2026-12-01T00:00:00.000Z',
    };
    const onClose = jest.fn();

    const { getByPlaceholderText, getByRole } = wrap(
      <ContributeGoalSheet goal={goal} accounts={ACCOUNTS} onClose={onClose} />,
    );

    await waitFor(() => expect(getByPlaceholderText('0')).toBeTruthy());
    fireEvent.changeText(getByPlaceholderText('0'), '1000');
    fireEvent.press(getByRole('button', { name: 'Add money' }));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith('/goals/g1/contribute', {
        amountPaise: '100000',
        fromAccountId: 1,
      });
      expect(onClose).toHaveBeenCalled();
    });
    postSpy.mockRestore();
  });

  it('renders GoalFormSheet and creates goal with linked account', async () => {
    const postSpy = jest.spyOn(api, 'post').mockResolvedValueOnce({ data: { data: { id: 'g2' } } } as any);
    const onClose = jest.fn();
    const { getByPlaceholderText, getByRole } = wrap(
      <GoalFormSheet visible accounts={ACCOUNTS} onClose={onClose} />,
    );

    await waitFor(() => expect(getByPlaceholderText('Emergency fund')).toBeTruthy());
    fireEvent.changeText(getByPlaceholderText('Emergency fund'), 'Laptop');
    fireEvent.changeText(getByPlaceholderText('0'), '80000');
    fireEvent.press(getByRole('button', { name: 'Create goal' }));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        '/goals',
        expect.objectContaining({
          name: 'Laptop',
          targetAmountPaise: '8000000',
        }),
      );
    });
    postSpy.mockRestore();
  });

  it('submits balanced recurring rule from RuleEditorSheet', async () => {
    const postSpy = jest.spyOn(api, 'post').mockImplementation(async (url: string) => {
      if (url === '/recurring/preview') return { data: { data: ['2026-12-05'] } } as any;
      return { data: { data: { id: 'r1', name: 'Rent' } } } as any;
    });
    const onClose = jest.fn();

    const { getByPlaceholderText, getAllByPlaceholderText, getByRole } = wrap(
      <RuleEditorSheet visible editing={null} accounts={ACCOUNTS} onClose={onClose} />,
    );

    await waitFor(() => expect(getByPlaceholderText('e.g. House Rent, SIP, Salary')).toBeTruthy());
    fireEvent.changeText(getByPlaceholderText('e.g. House Rent, SIP, Salary'), 'Groceries Plan');
    const amountInputs = getAllByPlaceholderText('0.00');
    fireEvent.changeText(amountInputs[0], '2500'); // Row 1 debit
    fireEvent.changeText(amountInputs[3], '2500'); // Row 2 credit

    fireEvent.press(getByRole('button', { name: 'Create recurring rule' }));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        '/recurring',
        expect.objectContaining({
          name: 'Groceries Plan',
          amountMode: 'FIXED',
          template: expect.objectContaining({
            lines: [
              { accountId: 3, amountPaise: '250000' },
              { accountId: 1, amountPaise: '-250000' },
            ],
          }),
        }),
      );
      expect(onClose).toHaveBeenCalled();
    });
    postSpy.mockRestore();
  });

  it('transitions PlanLinesSheet from closed/null to open and lets user create an expense category inline', async () => {
    const postSpy = jest.spyOn(api, 'post').mockResolvedValueOnce({
      data: { id: 99, name: 'Coffee Shops', type: 'EXPENSE', subType: null, balance: '0' },
    } as any);
    const putSpy = jest.spyOn(api, 'put').mockResolvedValueOnce({
      data: { plan: { id: 'p1', version: 2 } },
    } as any);
    const plan: PlanStatus = {
      id: 'p1',
      name: 'Monthly plan',
      period: 'MONTHLY',
      mode: 'FIXED',
      anchorMonth: '2026-12',
      rolloverDefault: false,
      version: 1,
      monthKey: '2026-12',
      windowStart: '2026-12-01T00:00:00.000Z',
      windowEnd: '2026-12-31T23:59:59.999Z',
      daysLeft: 20,
      incomePaise: '1000000',
      totalTargetPaise: '0',
      totalSpentPaise: '0',
      totalRemainingPaise: '0',
      percentOfIncomeUsed: 0,
      unallocatedPaise: '1000000',
      unallocatedPercent: 100,
      totalPercent: 0,
      warnings: [],
      lines: [],
    };
    const onClose = jest.fn();

    const utils = wrap(<PlanLinesSheet visible={false} plan={null} accounts={ACCOUNTS} onClose={onClose} />);
    const client = clients[clients.length - 1];
    utils.rerender(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <QueryClientProvider client={client}>
          <ThemeProvider>
            <SnackbarProvider>
              <PlanLinesSheet visible plan={plan} accounts={ACCOUNTS} onClose={onClose} />
            </SnackbarProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>,
    );

    await waitFor(() => expect(utils.getByText('Pick expense accounts…')).toBeTruthy());
    fireEvent.press(utils.getByRole('button', { name: 'Pick expense accounts for this line' }));

    await waitFor(() => expect(utils.getByPlaceholderText('Search or type new category…')).toBeTruthy());
    fireEvent.changeText(utils.getByPlaceholderText('Search or type new category…'), 'Coffee Shops');
    await waitFor(() => expect(utils.getByText('Create “Coffee Shops” expense category')).toBeTruthy());
    fireEvent.press(utils.getByText('Create “Coffee Shops” expense category'));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        '/accounts',
        expect.objectContaining({ name: 'Coffee Shops', type: 'EXPENSE' }),
      );
    });

    fireEvent.press(utils.getByRole('button', { name: 'Done selecting' }));
    await waitFor(() => expect(utils.getByText('Coffee Shops')).toBeTruthy());

    fireEvent.changeText(utils.getByPlaceholderText('0'), '500');
    fireEvent.press(utils.getByRole('button', { name: 'Save plan' }));

    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith(
        '/budget-plans/p1/lines',
        expect.objectContaining({
          version: 1,
          lines: [
            expect.objectContaining({
              accountIds: [99],
              label: 'Coffee Shops',
              targetPaise: '50000',
            }),
          ],
        }),
      );
    });
    postSpy.mockRestore();
    putSpy.mockRestore();
  });

  it('displays error details in dev mode via AppErrorBoundary and recovers on retry', async () => {
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { Text: RNText } = require('react-native');
    let shouldThrow = true;

    function Bomb() {
      if (shouldThrow) throw new Error('Simulated plan sheet crash');
      return <RNText>Recovered cleanly</RNText>;
    }

    const utils = wrap(
      <AppErrorBoundary>
        <Bomb />
      </AppErrorBoundary>,
    );

    await waitFor(() => {
      expect(utils.getByText('Simulated plan sheet crash')).toBeTruthy();
      expect(utils.getByText('ERROR DETAILS (DEV ONLY)')).toBeTruthy();
    });

    shouldThrow = false;
    fireEvent.press(utils.getByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(utils.getByText('Recovered cleanly')).toBeTruthy());
    consoleSpy.mockRestore();
  });

  it('converts plan targets with currency minor digits in toPlanLinesPayload', () => {
    const line = {
      key: 'l1',
      parentId: null,
      accountIds: [3],
      label: 'Groceries',
      percent: '',
      target: '130',
      rollover: false,
      cap: '',
    };
    expect(toPlanLinesPayload([line], 'FIXED', 'INR')[0]?.targetPaise).toBe('13000');
    expect(toPlanLinesPayload([line], 'FIXED', 'JPY')[0]?.targetPaise).toBe('130');
    expect(toPlanLinesPayload([line], 'FIXED', 'KWD')[0]?.targetPaise).toBe('130000');
  });
});
