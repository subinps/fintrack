import React, { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  ACCENT_PRESETS,
  Button,
  Card,
  Chip,
  ChoiceCard,
  ListItem,
  Screen,
  SectionHeader,
  Text,
  useTheme,
} from '../../src/design-system';
import { TabScene } from '../../src/design-system/TabScene';
import { alpha, radius, space } from '../../src/design-system/tokens';
import { useGetSessions, useGetUser, usePushPreferences } from '../../src/hooks/useQueries';
import { DEFAULT_PUSH_PREFERENCES } from '../../src/services/pushNotifications';
import { useAuth } from '../../src/context/AuthContext';
import { selectionHaptic } from '../../src/lib/haptics';
import { countEnabledModules, MODULES_META } from '../../src/lib/modulesLayout';
import { HUB_GROUP_META, HUB_SCREENS } from '../../src/lib/navigationLayout';

function SettingsScreenContent() {
  const router = useRouter();
  const { isLocalMode } = useAuth();
  const { data: user, refetch: refetchUser, isRefetching: userRefreshing } = useGetUser();
  const { data: sessions } = useGetSessions();
  const { data: pushPrefsData } = usePushPreferences();
  const pushPrefs = pushPrefsData ?? DEFAULT_PUSH_PREFERENCES;

  const {
    colors,
    mode,
    accent,
    density,
    textSize,
    currency,
    numberSystem,
    privacy,
    hubLayout,
    enabledModules,
  } = useTheme();

  const initials = (user?.name ?? 'F')
    .split(' ')
    .map((part: string) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  const accentLabel = ACCENT_PRESETS.find((p) => p.id === accent)?.label ?? 'Cobalt';
  const modeLabel = mode === 'amoled' ? 'AMOLED' : mode.charAt(0).toUpperCase() + mode.slice(1);
  const densityLabel = density === 'compact' ? 'Compact' : 'Comfortable';
  const textLabel = textSize === 'large' ? 'Large text' : textSize === 'compact' ? 'Small text' : 'Default text';

  const quickShortcuts = useMemo(
    () =>
      [
        {
          id: 'ai',
          label: 'FinTrack AI',
          icon: 'sparkles-outline' as const,
          tone: colors.equity,
          route: '/ai-agent',
          visible: true,
        },
        {
          id: 'splits',
          label: 'Splits',
          icon: 'people-outline' as const,
          tone: colors.primary,
          route: '/splits',
          visible: enabledModules.splits,
        },
        {
          id: 'recurring',
          label: 'Recurring',
          icon: 'repeat-outline' as const,
          tone: colors.warning,
          route: '/recurring',
          visible: enabledModules.budgets,
        },
        {
          id: 'receipts',
          label: 'Receipts',
          icon: 'document-text-outline' as const,
          tone: colors.info,
          route: '/receipts',
          visible: true,
        },
      ].filter((item) => item.visible),
    [colors.equity, colors.info, colors.primary, colors.warning, enabledModules.budgets, enabledModules.splits],
  );

  return (
    <Screen
      title="More & Settings"
      refreshing={userRefreshing}
      onRefresh={() => {
        if (!isLocalMode) void refetchUser();
      }}
      onSwipeRight={() => router.navigate('/(tabs)/accounts')}
      right={
        <Button
          label="Customize"
          variant="ghost"
          size="sm"
          icon="options-outline"
          onPress={() => router.push('/customize-navigation')}
        />
      }
    >
      <Card
        entering
        padding={space.lg}
        onPress={() => router.push('/settings/account')}
        accessibilityLabel="Account, backups & data"
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <View
            style={[
              styles.avatar,
              {
                backgroundColor: colors.primarySoft,
              },
            ]}
          >
            <Text variant="title" tone="primary">
              {initials}
            </Text>
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text variant="title" numberOfLines={1} style={{ flexShrink: 1 }}>
              {user?.name ?? 'Your account'}
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {user?.email ?? 'Signed in on this device'}
            </Text>
          </View>
          <Chip
            label={isLocalMode ? 'On device' : 'Synced'}
            icon={isLocalMode ? 'phone-portrait-outline' : 'cloud-done-outline'}
            compact
            tone={isLocalMode ? colors.warning : colors.income}
          />
        </View>
      </Card>

      <ChoiceCard
        title="FinTrack AI Assistant"
        subtitle="Record expenses naturally, check budgets & sync AI keys"
        icon="sparkles-outline"
        tone={colors.equity}
        badge="AI"
        onPress={() => router.push('/ai-agent')}
        trailing={<Ionicons name="chevron-forward" size={18} color={colors.primaryStrong} />}
      />

      {quickShortcuts.length > 0 ? (
        <View style={styles.shortcutRow}>
          {quickShortcuts.map((item) => (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              accessibilityLabel={item.label}
              android_ripple={{ color: alpha(item.tone, 0.14) }}
              onPress={() => {
                void selectionHaptic();
                router.push(item.route as never);
              }}
              style={[
                styles.shortcutTile,
                {
                  backgroundColor: colors.card,
                  borderColor: alpha(colors.foreground, 0.06),
                },
              ]}
            >
              <View style={[styles.shortcutIcon, { backgroundColor: alpha(item.tone, 0.14) }]}>
                <Ionicons name={item.icon} size={20} color={item.tone} />
              </View>
              <Text variant="caption" weight="600" numberOfLines={1} style={{ textAlign: 'center' }}>
                {item.label}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      <View style={{ gap: space.sm }}>
        <SectionHeader title="Preferences & account" icon="settings-outline" iconTone={colors.primary} />
        <Card entering padding={0}>
          <ListItem
            title="Appearance & layout"
            subtitle={`${modeLabel} · ${accentLabel} · ${densityLabel} · ${textLabel}`}
            icon="color-palette-outline"
            iconTone={colors.primary}
            chevron
            divider
            onPress={() => router.push('/settings/appearance')}
          />
          <ListItem
            title="Display, currency & format"
            subtitle={`${currency} (${numberSystem === 'indian' ? 'Lakhs' : 'Millions'})${privacy ? ' · Privacy on' : ''}`}
            icon="globe-outline"
            iconTone={colors.income}
            chevron
            divider
            onPress={() => router.push('/settings/preferences')}
          />
          <ListItem
            title="Notifications & app lock"
            subtitle={pushPrefs.enabled ? 'Push & reminders active' : 'Reminders paused'}
            icon="notifications-outline"
            iconTone={colors.warning}
            chevron
            divider
            onPress={() => router.push('/settings/notifications')}
          />
          <ListItem
            title="Account, backups & data"
            subtitle={
              isLocalMode
                ? 'On-device ledger · JSON backups & reset'
                : `${sessions ? `${sessions.length} ${sessions.length === 1 ? 'device' : 'devices'} · ` : ''}Password, backups & reset`
            }
            icon="person-circle-outline"
            iconTone={colors.info}
            chevron
            divider
            onPress={() => router.push('/settings/account')}
          />
          <ListItem
            title="AI engine & alert capture"
            subtitle="Cloud API / Offline AI, safety mode, monitored apps & keywords"
            icon="sparkles-outline"
            iconTone={colors.equity}
            chevron
            divider
            onPress={() => router.push('/automation/settings')}
          />
          <ListItem
            title="Modules & navigation"
            subtitle={`${countEnabledModules(enabledModules)} of ${MODULES_META.length} active · Customize tabs & Home`}
            icon="apps-outline"
            iconTone={colors.investments}
            chevron
            onPress={() => router.push('/customize-navigation')}
          />
        </Card>
      </View>

      {hubLayout.groupOrder
        .filter((groupId) => !hubLayout.hiddenGroups.includes(groupId))
        .map((groupId) => {
          const meta = HUB_GROUP_META[groupId];
          const items = HUB_SCREENS.filter(
            (item) => item.groupId === groupId && !hubLayout.hiddenScreens.includes(item.id),
          );
          if (items.length === 0) return null;
          return (
            <View key={groupId} style={{ gap: space.sm }}>
              <SectionHeader
                title={meta.title}
                hint={meta.hint}
                icon={meta.icon}
                iconTone={colors[meta.toneKey]}
              />
              <Card entering padding={0}>
                {items.map((item, idx) => (
                  <ListItem
                    key={item.id}
                    title={item.title}
                    subtitle={isLocalMode && item.serverOnlyNote ? item.serverOnlyNote : item.subtitle}
                    icon={item.icon}
                    iconTone={colors[item.toneKey]}
                    chevron
                    divider={idx < items.length - 1}
                    onPress={() => {
                      if (item.isTabRoute) router.navigate(item.route as never);
                      else router.push(item.route as never);
                    }}
                  />
                ))}
              </Card>
            </View>
          );
        })}
    </Screen>
  );
}

export default function SettingsScreen() {
  return (
    <TabScene>
      <SettingsScreenContent />
    </TabScene>
  );
}

const styles = StyleSheet.create({
  avatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shortcutRow: {
    flexDirection: 'row',
    gap: space.sm,
  },
  shortcutTile: {
    flex: 1,
    minWidth: 0,
    minHeight: 82,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.xs + 2,
    paddingVertical: space.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs + 2,
  },
  shortcutIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
