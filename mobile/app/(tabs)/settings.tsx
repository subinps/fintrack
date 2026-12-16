import React, { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import {
  ACCENT_PRESETS,
  Button,
  Card,
  Chip,
  ListItem,
  Screen,
  SectionHeader,
  SegmentedControl,
  SubTabScene,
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

type HubSection = 'SETTINGS' | 'TOOLS';

function SettingsScreenContent() {
  const router = useRouter();
  const { section } = useLocalSearchParams<{ section?: string }>();
  const { isLocalMode } = useAuth();
  const { data: user, refetch: refetchUser, isRefetching: userRefreshing } = useGetUser();
  const { data: sessions } = useGetSessions();
  const { data: pushPrefsData } = usePushPreferences();
  const pushPrefs = pushPrefsData ?? DEFAULT_PUSH_PREFERENCES;

  const {
    colors,
    dark,
    shadow,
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

  const [tab, setTab] = useState<HubSection>(
    section?.toLowerCase() === 'tools' ? 'TOOLS' : 'SETTINGS',
  );
  const [tabDir, setTabDir] = useState<'next' | 'prev' | 'none'>('none');

  useEffect(() => {
    if (section?.toLowerCase() === 'tools') setTab('TOOLS');
    else if (section?.toLowerCase() === 'settings') setTab('SETTINGS');
  }, [section]);

  const switchSection = (next: HubSection) => {
    if (next === tab) return;
    setTabDir(next === 'TOOLS' ? 'next' : 'prev');
    setTab(next);
  };

  const initials = (user?.name ?? 'F')
    .split(' ')
    .map((part: string) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  const accentLabel = ACCENT_PRESETS.find((p) => p.id === accent)?.label ?? 'Copper';
  const modeLabel = mode === 'amoled' ? 'AMOLED' : mode.charAt(0).toUpperCase() + mode.slice(1);
  const densityLabel = density === 'compact' ? 'Compact' : 'Comfortable';
  const textLabel = textSize === 'large' ? 'Large text' : textSize === 'compact' ? 'Small text' : 'Default text';

  const quickShortcuts = useMemo(
    () =>
      [
        {
          id: 'ai',
          label: 'fynd.money AI',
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

  const visibleHubGroups = useMemo(
    () =>
      hubLayout.groupOrder
        .filter((groupId) => !hubLayout.hiddenGroups.includes(groupId))
        .map((groupId) => ({
          groupId,
          meta: HUB_GROUP_META[groupId],
          items: HUB_SCREENS.filter(
            (item) => item.groupId === groupId && !hubLayout.hiddenScreens.includes(item.id),
          ),
        }))
        .filter((g) => g.items.length > 0),
    [hubLayout.groupOrder, hubLayout.hiddenGroups, hubLayout.hiddenScreens],
  );

  return (
    <Screen
      title="Settings & Hub"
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
      headerExtra={
        <View style={{ gap: space.md, paddingTop: space.xs }}>
          <Card
            padding={space.lg}
            onPress={() => router.push('/settings/account')}
            accessibilityLabel="Account, profile and security"
          >
            <LinearGradient
              colors={[alpha(colors.primary, dark ? 0.14 : 0.08), 'transparent']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <View style={[styles.avatar, { backgroundColor: colors.primarySoft }]}>
                <Text variant="title" tone="primary">
                  {initials}
                </Text>
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text variant="title" numberOfLines={1}>
                  {user?.name ?? 'Your account'}
                </Text>
                <Text variant="caption" tone="muted" numberOfLines={1} selectable>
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

          {quickShortcuts.length > 0 ? (
            <View style={styles.shortcutRow}>
              {quickShortcuts.map((item) => (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityLabel={item.label}
                  unstable_pressDelay={0}
                  pressRetentionOffset={8}
                  android_ripple={{ color: alpha(item.tone, 0.14) }}
                  onPress={() => {
                    void selectionHaptic();
                    router.push(item.route as never);
                  }}
                  style={({ pressed }) => [
                    styles.shortcutTile,
                    {
                      backgroundColor: pressed ? colors.surfaceStrong : colors.card,
                      borderColor: alpha(colors.foreground, dark ? 0.08 : 0.05),
                    },
                    shadow(1),
                  ]}
                >
                  <View style={[styles.shortcutIcon, { backgroundColor: alpha(item.tone, 0.14) }]}>
                    <Ionicons name={item.icon} size={19} color={item.tone} />
                  </View>
                  <Text
                    variant="caption"
                    weight="600"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.86}
                    style={{ textAlign: 'center' }}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          <SegmentedControl<HubSection>
            variant="tabs"
            value={tab}
            onChange={switchSection}
            accessibilityLabel="Settings or Workspace tools"
            options={[
              { value: 'SETTINGS', label: 'Settings', icon: 'settings-outline' },
              { value: 'TOOLS', label: 'Workspace & tools', icon: 'apps-outline' },
            ]}
          />
        </View>
      }
    >
      {tab === 'SETTINGS' ? (
        <SubTabScene tabKey="SETTINGS" direction={tabDir} style={styles.sectionStack}>
          <View style={styles.groupBlock}>
            <SectionHeader
              title="App & display"
              eyebrow="PERSONALIZATION"
              icon="color-palette-outline"
              iconTone={colors.primary}
            />
            <Card padding={0}>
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
                title="Currency, format & start tab"
                subtitle={`${currency} (${numberSystem === 'indian' ? 'Lakhs' : 'Millions'})${privacy ? ' · Privacy on' : ''}`}
                icon="globe-outline"
                iconTone={colors.income}
                chevron
                divider
                onPress={() => router.push('/settings/preferences')}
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

          <View style={styles.groupBlock}>
            <SectionHeader
              title="Intelligence & alerts"
              eyebrow="AUTOMATION"
              icon="sparkles-outline"
              iconTone={colors.equity}
            />
            <Card padding={0}>
              <ListItem
                title="fynd.money AI assistant"
                subtitle="Record entries naturally, check budgets & manage AI memories"
                icon="chatbubbles-outline"
                iconTone={colors.equity}
                badge="Chat"
                badgeTone={colors.equity}
                chevron
                divider
                onPress={() => router.push('/ai-agent')}
              />
              <ListItem
                title="AI engine & alert capture"
                subtitle="Cloud BYOK / Offline GGUF, safety mode, apps & keywords"
                icon="hardware-chip-outline"
                iconTone={colors.primary}
                chevron
                divider
                onPress={() => router.push('/automation/settings')}
              />
              <ListItem
                title="Notifications & app lock"
                subtitle={pushPrefs.enabled ? 'Push & daily reminders active' : 'Reminders paused · Biometric lock'}
                icon="notifications-outline"
                iconTone={colors.warning}
                chevron
                divider={!isLocalMode}
                onPress={() => router.push('/settings/notifications')}
              />
              {!isLocalMode ? (
                <ListItem
                  title="Connect external AI (MCP)"
                  subtitle="OAuth 2.1, Personal Access Tokens & MCP tool logs"
                  icon="git-network-outline"
                  iconTone={colors.info}
                  chevron
                  onPress={() => router.push('/connect-ai')}
                />
              ) : null}
            </Card>
          </View>

          <View style={styles.groupBlock}>
            <SectionHeader
              title="Account & data"
              eyebrow="SECURITY & BACKUPS"
              icon="shield-checkmark-outline"
              iconTone={colors.info}
            />
            <Card padding={0}>
              <ListItem
                title="Profile, password & devices"
                subtitle={
                  isLocalMode
                    ? 'On-device ledger · Switch to cloud anytime'
                    : `${sessions ? `${sessions.length} ${sessions.length === 1 ? 'device' : 'devices'} signed in · ` : ''}Name, password & Google`
                }
                icon="person-circle-outline"
                iconTone={colors.info}
                chevron
                divider
                onPress={() => router.push('/settings/account')}
              />
              <ListItem
                title="Guided ledger setup & templates"
                subtitle={
                  isLocalMode
                    ? 'Starter packs, suggested ledgers, bank balances & CSV import'
                    : 'Starter packs, suggested ledgers, bank balances & Excel/CSV import'
                }
                icon="sparkles-outline"
                iconTone={colors.primary}
                chevron
                divider
                onPress={() => router.push('/onboarding-ledger?fromSettings=1')}
              />
              <ListItem
                title="Receipt storage"
                subtitle={
                  isLocalMode
                    ? 'Cloud storage needs a server account'
                    : 'Google Drive, Telegram & the 50 MB cap'
                }
                icon="cloud-upload-outline"
                iconTone={colors.primary}
                chevron
                onPress={() => router.push('/settings/storage')}
              />
              <ListItem
                title="Backups, reset & deletion"
                subtitle={
                  isLocalMode
                    ? 'Export or restore JSON backup, or reset local data'
                    : 'Export or restore JSON backup, reset books, or delete account'
                }
                icon="server-outline"
                iconTone={colors.expense}
                chevron
                onPress={() => router.push('/settings/data-backup')}
              />
            </Card>
          </View>
        </SubTabScene>
      ) : (
        <SubTabScene tabKey="TOOLS" direction={tabDir} style={styles.sectionStack}>
          {visibleHubGroups.map(({ groupId, meta, items }) => (
            <View key={groupId} style={styles.groupBlock}>
              <SectionHeader
                title={meta.title}
                hint={meta.hint}
                icon={meta.icon}
                iconTone={colors[meta.toneKey]}
              />
              <Card padding={0}>
                {items.map((item, idx) => (
                  <ListItem
                    key={item.id}
                    title={item.title}
                    subtitle={
                      isLocalMode && item.id === 'receipts' && Platform.OS === 'web'
                        ? 'Receipt file storage requires native app or a server'
                        : isLocalMode && item.serverOnlyNote
                          ? item.serverOnlyNote
                          : item.subtitle
                    }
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
          ))}
        </SubTabScene>
      )}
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
    width: 48,
    height: 48,
    borderRadius: 24,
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
    minHeight: 78,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.xs + 2,
    paddingVertical: space.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs + 2,
    overflow: 'hidden',
  },
  shortcutIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionStack: {
    gap: space.xl,
  },
  groupBlock: {
    gap: space.sm,
  },
});
