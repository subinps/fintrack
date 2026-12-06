export interface PushPreferences {
  enabled: boolean;
  splits: boolean;
  recurring: boolean;
  billsDue: boolean;
  budgets: boolean;
  automation: boolean;
}

export const DEFAULT_PUSH_PREFERENCES: PushPreferences = {
  enabled: true,
  splits: true,
  recurring: true,
  billsDue: true,
  budgets: true,
  automation: true,
};
