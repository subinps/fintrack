import React from 'react';
import { Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Card,
  ListItem,
  START_TABS,
  Screen,
  SectionHeader,
  SegmentedControl,
  SelectField,
  Text,
  useSnackbar,
  useTheme,
  type StartTab,
} from '../../src/design-system';
import { CURRENCIES, type CurrencyCode } from '../../src/design-system/ThemeProvider';
import { alpha, radius, space } from '../../src/design-system/tokens';
import { formatPaise, type NumberSystem } from '../../src/lib/money';
import { selectionHaptic } from '../../src/lib/haptics';

export default function PreferencesSettingsScreen() {
  const router = useRouter();
  const snackbar = useSnackbar();
  const {
    colors,
    startTab,
    setStartTab,
    currency,
    setCurrency,
    locale,
    numberSystem,
    setNumberSystem,
    hapticsEnabled,
    setHapticsEnabled,
    privacy,
    togglePrivacy,
    setOverviewCustomiseOpen,
    resetOverviewLayout,
  } = useTheme();

  const startTabOptions = START_TABS.map((entry) => ({
    value: entry.id,
    label: entry.label,
    icon: (
      entry.id === 'index'
        ? 'home-outline'
        : entry.id === 'transactions'
          ? 'receipt-outline'
          : entry.id === 'plan'
            ? 'pie-chart-outline'
            : 'wallet-outline'
    ) as 'home-outline' | 'receipt-outline' | 'pie-chart-outline' | 'wallet-outline',
  }));

  const currencyOptions = CURRENCIES.map((entry) => ({
    value: entry.code,
    label: `${entry.code} - ${entry.label}`,
    icon: 'cash-outline' as const,
  }));

  return (
    <Screen title="Preferences" subtitle="Start tab, currency, formatting & touch">
      <View style={{ gap: space.sm }}>
        <SectionHeader title="Region & launch" icon="globe-outline" iconTone={colors.income} />
        <Card padding={space.lg} style={{ gap: space.lg }}>
          <SelectField<StartTab>
            label="Default start screen"
            value={startTab}
            options={startTabOptions}
            sheetTitle="Default start screen"
            sheetDescription="Which tab opens first when launching fynd.money."
            onChange={(val) => setStartTab(val)}
          />

          <SelectField<CurrencyCode>
            label="Display currency"
            value={currency}
            options={currencyOptions}
            sheetTitle="Display currency"
            sheetDescription="Used to format balances, totals, and budgets."
            onChange={(val) => setCurrency(val)}
          />

          <View style={{ gap: space.xs + 2 }}>
            <Text variant="caption" tone="muted">
              Number grouping
            </Text>
            <SegmentedControl<NumberSystem>
              value={numberSystem}
              onChange={setNumberSystem}
              dense
              options={[
                { value: 'indian', label: 'Indian (Lakhs)' },
                { value: 'millions', label: 'Western (Millions)' },
              ]}
            />
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingHorizontal: space.md,
                paddingVertical: space.sm + 2,
                borderRadius: radius.md,
                backgroundColor: alpha(colors.primary, 0.08),
              }}
            >
              <Text variant="caption" tone="muted">
                Preview
              </Text>
              <Text variant="label" tabular color={colors.primaryStrong}>
                {formatPaise(123456789n, { currency, locale, numberSystem })}
              </Text>
            </View>
          </View>
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Touch & privacy" icon="options-outline" iconTone={colors.info} />
        <Card padding={0}>
          <ListItem
            title="Haptic feedback"
            subtitle="Gentle tap on switches, tabs, and saves"
            icon="radio-button-on-outline"
            iconTone={colors.primary}
            trailing={
              <Switch
                value={hapticsEnabled}
                onValueChange={(next) => {
                  setHapticsEnabled(next);
                  if (next) void selectionHaptic();
                }}
                trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                thumbColor={colors.onPrimary}
              />
            }
            divider
          />
          <ListItem
            title="Privacy mask"
            subtitle="Hide balances across tabs by default"
            icon="eye-off-outline"
            iconTone={colors.warning}
            trailing={
              <Switch
                value={privacy}
                onValueChange={() => {
                  void selectionHaptic();
                  togglePrivacy();
                }}
                trackColor={{ false: colors.surfaceStrong, true: colors.primarySolid }}
                thumbColor={colors.onPrimary}
              />
            }
          />
        </Card>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Home overview cards" icon="grid-outline" iconTone={colors.investments} />
        <Card padding={0}>
          <ListItem
            title="Customise overview cards"
            subtitle="Reorder or hide cards on Home"
            icon="grid-outline"
            iconTone={colors.investments}
            chevron
            divider
            onPress={() => {
              setOverviewCustomiseOpen(true);
              router.navigate('/(tabs)');
            }}
          />
          <ListItem
            title="Reset overview layout"
            subtitle="Restore default card order"
            icon="refresh-outline"
            iconTone={colors.mutedForeground}
            onPress={() => {
              resetOverviewLayout();
              snackbar.show({ message: 'Overview layout reset' });
            }}
          />
        </Card>
      </View>
    </Screen>
  );
}
