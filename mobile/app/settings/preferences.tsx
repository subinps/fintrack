import React from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { useRouter } from 'expo-router';
import Animated, { Easing, FadeInDown } from 'react-native-reanimated';
import {
  Card,
  ListItem,
  START_TABS,
  Screen,
  SegmentedControl,
  SelectField,
  Text,
  useSnackbar,
  useTheme,
  type StartTab,
} from '../../src/design-system';
import { CURRENCIES, type CurrencyCode } from '../../src/design-system/ThemeProvider';
import { space } from '../../src/design-system/tokens';
import { formatPaise, type NumberSystem } from '../../src/lib/money';
import { selectionHaptic } from '../../src/lib/haptics';

const EASE_OUT = Easing.out(Easing.cubic);

function GroupLabel({ title }: { title: string }) {
  return (
    <Text variant="eyebrow" tone="muted" style={styles.groupLabel}>
      {title.toUpperCase()}
    </Text>
  );
}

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
    reduceMotion,
  } = useTheme();

  const entering = (index: number) =>
    reduceMotion ? undefined : FadeInDown.duration(240).delay(index * 45).easing(EASE_OUT);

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
    label: `${entry.code} · ${entry.label}`,
    icon: 'cash-outline' as const,
  }));

  return (
    <Screen title="Preferences" subtitle="Currency, formatting & touch" info="appearance">
      <Animated.View entering={entering(0)} style={styles.groupBlock}>
        <GroupLabel title="Region & launch" />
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
            <View style={styles.previewInline}>
              <Text variant="caption" tone="muted">
                Number grouping
              </Text>
              <Text variant="caption" weight="600" tabular color={colors.primaryStrong}>
                {formatPaise(123456789n, { currency, locale, numberSystem })}
              </Text>
            </View>
            <SegmentedControl<NumberSystem>
              value={numberSystem}
              onChange={setNumberSystem}
              dense
              options={[
                { value: 'indian', label: 'Indian (Lakhs)' },
                { value: 'millions', label: 'Western (Millions)' },
              ]}
            />
          </View>

          <View style={{ gap: 2 }}>
            <Text variant="caption" tone="muted">
              App language
            </Text>
            <Text variant="body">English</Text>
            <Text variant="caption" tone="muted">
              Hindi and additional languages are coming soon. Dates and numbers follow your device region.
            </Text>
          </View>
        </Card>
      </Animated.View>

      <Animated.View entering={entering(1)} style={styles.groupBlock}>
        <GroupLabel title="Touch & privacy" />
        <Card padding={0}>
          <ListItem
            title="Haptic feedback"
            subtitle="Subtle taps on switches and saves"
            icon="radio-button-on-outline"
            iconTone={colors.primary}
            trailing={
              <Switch
                accessibilityLabel="Haptic feedback"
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
            subtitle="Hide balances by default across tabs"
            icon="eye-off-outline"
            iconTone={colors.warning}
            trailing={
              <Switch
                accessibilityLabel="Hide balances"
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
      </Animated.View>

      <Animated.View entering={entering(2)} style={styles.groupBlock}>
        <GroupLabel title="Home overview" />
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
      </Animated.View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  groupBlock: {
    gap: space.xs + 2,
  },
  groupLabel: {
    paddingHorizontal: space.xs,
    letterSpacing: 0.7,
  },
  previewInline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
});
