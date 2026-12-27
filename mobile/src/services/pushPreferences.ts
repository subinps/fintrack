export interface PushPreferences {
  enabled: boolean;
  splits: boolean;
  recurring: boolean;
  billsDue: boolean;
  recurringIncome: boolean;
  recurringTransfer: boolean;
  budgets: boolean;
  automation: boolean;
}

export const DEFAULT_PUSH_PREFERENCES: PushPreferences = {
  enabled: true,
  splits: true,
  recurring: true,
  billsDue: true,
  recurringIncome: false,
  recurringTransfer: false,
  budgets: true,
  automation: true,
};
