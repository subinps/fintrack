import React, { useCallback, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import {
  ACCENT_PRESETS,
  Button,
  Card,
  Chip,
  EmptyState,
  ListItem,
  Screen,
  SectionHeader,
  SegmentedControl,
  SubTabScene,
  Text,
  TextField,
  useTheme,
} from '../../src/design-system';
import { TabScene } from '../../src/design-system/TabScene';
import { alpha, radius, space } from '../../src/design-system/tokens';
import { useAttachmentUsage, useGetSessions, useGetUser, usePushPreferences } from '../../src/hooks/useQueries';
import { DEFAULT_PUSH_PREFERENCES } from '../../src/services/pushNotifications';
import { getActiveAiConfig, getCloudProviderPreset } from '../../src/services/aiProviders';
import { useAuth } from '../../src/context/AuthContext';
import { selectionHaptic } from '../../src/lib/haptics';
import { countEnabledModules, MODULES_META } from '../../src/lib/modulesLayout';
import { HUB_GROUP_META, HUB_SCREENS } from '../../src/lib/navigationLayout';
import { useNativeBackHandler } from '../../src/lib/navigationBack';
import { useTabNavigation } from '../../src/lib/tabNavigation';

type HubSection = 'SETTINGS' | 'TOOLS';

interface SettingEntry {
  id: string;
  group: 'display' | 'security' | 'data';
  title: string;
  subtitle: string;
  keywords: string;
  icon: keyof typeof Ionicons.glyphMap;
  iconTone: string;
  route: string;
  trailing?: React.ReactNode;
  hidden?: boolean;
}

function SettingsScreenContent() {
  const router = useRouter();
  const { section } = useLocalSearchParams<{ section?: string }>();
  const { isLocalMode } = useAuth();
  const { data: user, refetch: refetchUser, isRefetching: userRefreshing } = useGetUser();
  const { data: sessions } = useGetSessions();
  const { data: pushPrefsData } = usePushPreferences();
  const { data: usage } = useAttachmentUsage();
  const pushPrefs = pushPrefsData ?? DEFAULT_PUSH_PREFERENCES;
  const { swipePrevTab } = useTabNavigation('settings');

  const {
    colors,
    dark,
    shadow,
    mode,
    accent,
    currency,
    privacy,
    hubLayout,
    enabledModules,
  } = useTheme();

  const [tab, setTab] = useState<HubSection>(
    section?.toLowerCase() === 'tools' ? 'TOOLS' : 'SETTINGS',
  );
  const [tabDir, setTabDir] = useState<'next' | 'prev' | 'none'>('none');
  const [search, setSearch] = useState('');
  const [aiReady, setAiReady] = useState<boolean | null>(null);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void getActiveAiConfig()
        .then((cfg) => {
          if (!alive) return;
          const preset = getCloudProviderPreset(cfg.provider);
          setAiReady(preset.requiresApiKey ? Boolean(cfg.apiKey.trim()) : Boolean(cfg.baseUrl.trim()));
        })
        .catch(() => {
          if (alive) setAiReady(null);
        });
      return () => {
        alive = false;
      };
    }, []),
  );

  useNativeBackHandler(Boolean(search.trim()), () => {
    setSearch('');
    return true;
  });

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
  const activeModulesCount = countEnabledModules(enabledModules);
  const storageLabel = isLocalMode
    ? 'On device'
    : usage?.activeProvider === 'google_drive'
      ? 'Google Drive'
      : usage?.activeProvider === 'telegram'
        ? 'Telegram'
        : '50 MB';

  const settingEntries = useMemo<SettingEntry[]>(
    () => [
      {
        id: 'appearance',
        group: 'display',
        title: 'Appearance',
        subtitle: 'Theme, accent colour, font & text scale',
        keywords: 'theme dark light amoled color copper font text size density animations',
        icon: 'color-palette-outline',
        iconTone: colors.primary,
        route: '/settings/appearance',
        trailing: <Chip label={`${modeLabel} · ${accentLabel}`} compact />,
      },
      {
        id: 'preferences',
        group: 'display',
        title: 'Preferences',
        subtitle: 'Currency, number format, start tab & privacy',
        keywords: 'currency inr usd lakhs millions privacy mask haptics start tab home',
        icon: 'globe-outline',
        iconTone: colors.income,
        route: '/settings/preferences',
        trailing: <Chip label={privacy ? `${currency} · Hidden` : currency} compact />,
      },
      {
        id: 'modules',
        group: 'display',
        title: 'Modules & navigation',
        subtitle: 'Active features, bottom tabs & Home layout',
        keywords: 'tabs navigation bottom bar modules budgets investments debts splits',
        icon: 'apps-outline',
        iconTone: colors.investments,
        route: '/customize-navigation',
        trailing: <Chip label={`${activeModulesCount}/${MODULES_META.length}`} compact />,
      },
      {
        id: 'automation',
        group: 'security',
        title: 'AI engine & alert capture',
        subtitle: 'Provider keys, SMS/UPI parsing & safety mode',
        keywords: 'ai gemini openai openrouter claude key capture notifications alerts',
        icon: 'sparkles-outline',
        iconTone: colors.equity,
        route: '/automation/settings',
        trailing:
          aiReady === null ? undefined : (
            <Chip
              label={aiReady ? 'Ready' : 'Setup'}
              compact
              tone={aiReady ? colors.income : colors.warning}
            />
          ),
      },
      {
        id: 'notifications',
        group: 'security',
        title: 'Alerts & App Lock',
        subtitle: 'Biometric unlock, daily nudge & push alerts',
        keywords: 'biometric fingerprint face unlock push notifications reminder lock',
        icon: 'notifications-outline',
        iconTone: colors.warning,
        route: '/settings/notifications',
        trailing: (
          <Chip
            label={pushPrefs.enabled ? 'Active' : 'Paused'}
            compact
            tone={pushPrefs.enabled ? colors.income : undefined}
          />
        ),
      },
      {
        id: 'mcp',
        group: 'security',
        title: 'External AI (MCP)',
        subtitle: 'OAuth 2.1, Personal Access Tokens & tool logs',
        keywords: 'mcp oauth token api claude desktop cursor audit',
        icon: 'git-network-outline',
        iconTone: colors.info,
        route: '/connect-ai',
        hidden: isLocalMode,
      },
      {
        id: 'storage',
        group: 'data',
        title: 'Receipt storage',
        subtitle: isLocalMode
          ? 'Cloud storage requires a server account'
          : 'Platform 50 MB quota, Google Drive or Telegram',
        keywords: 'storage drive google telegram quota receipts files backup',
        icon: 'cloud-upload-outline',
        iconTone: colors.primary,
        route: '/settings/storage',
        trailing: (
          <Chip
            label={storageLabel}
            compact
            tone={usage?.activeProvider && usage.activeProvider !== 'platform' ? colors.income : undefined}
          />
        ),
      },
      {
        id: 'onboarding-ledger',
        group: 'data',
        title: 'Guided ledger setup',
        subtitle: 'Starter packs, suggested ledgers & spreadsheets',
        keywords: 'onboarding starter template packs csv excel import ledgers',
        icon: 'compass-outline',
        iconTone: colors.primary,
        route: '/onboarding-ledger?fromSettings=1',
      },
      {
        id: 'account',
        group: 'data',
        title: 'Account & active devices',
        subtitle: isLocalMode
          ? 'On-device vault · Switch to cloud anytime'
          : `${sessions ? `${sessions.length} ${sessions.length === 1 ? 'device' : 'devices'} · ` : ''}Profile, password & timezone`,
        keywords: 'profile name password timezone google devices sessions sign out',
        icon: 'person-circle-outline',
        iconTone: colors.info,
        route: '/settings/account',
      },
      {
        id: 'data-backup',
        group: 'data',
        title: 'Backups, reset & deletion',
        subtitle: isLocalMode
          ? 'Export or restore JSON backup, or wipe device data'
          : 'Export or restore JSON backup, reset books or delete account',
        keywords: 'export import json backup reset wipe delete account',
        icon: 'server-outline',
        iconTone: colors.expense,
        route: '/settings/data-backup',
      },
    ],
    [
      accentLabel,
      activeModulesCount,
      aiReady,
      colors.equity,
      colors.expense,
      colors.income,
      colors.info,
      colors.investments,
      colors.primary,
      colors.warning,
      currency,
      isLocalMode,
      modeLabel,
      privacy,
      pushPrefs.enabled,
      sessions,
      storageLabel,
      usage?.activeProvider,
    ],
  );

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

  const normalizedQuery = search.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;

  const filteredSettings = useMemo(() => {
    const visible = settingEntries.filter((e) => !e.hidden);
    if (!isSearching) return visible;
    return visible.filter(
      (entry) =>
        entry.title.toLowerCase().includes(normalizedQuery) ||
        entry.subtitle.toLowerCase().includes(normalizedQuery) ||
        entry.keywords.toLowerCase().includes(normalizedQuery),
    );
  }, [isSearching, normalizedQuery, settingEntries]);

  const filteredHubItems = useMemo(() => {
    if (!isSearching) return [];
    return HUB_SCREENS.filter(
      (item) =>
        item.title.toLowerCase().includes(normalizedQuery) ||
        item.subtitle.toLowerCase().includes(normalizedQuery),
    );
  }, [isSearching, normalizedQuery]);

  const displayGroup = filteredSettings.filter((e) => e.group === 'display');
  const securityGroup = filteredSettings.filter((e) => e.group === 'security');
  const dataGroup = filteredSettings.filter((e) => e.group === 'data');

  return (
    <Screen
      title="Settings & Hub"
      refreshing={userRefreshing}
      onRefresh={() => {
        if (!isLocalMode) void refetchUser();
      }}
      onSwipeLeft={!isSearching && tab === 'SETTINGS' ? () => switchSection('TOOLS') : undefined}
      onSwipeRight={
        !isSearching
          ? tab === 'TOOLS'
            ? () => switchSection('SETTINGS')
            : swipePrevTab
          : undefined
      }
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
            style={{ borderColor: alpha(colors.primary, dark ? 0.2 : 0.14) }}
          >
            <LinearGradient
              colors={[alpha(colors.primary, dark ? 0.16 : 0.09), 'transparent']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <View
                style={[
                  styles.avatar,
                  {
                    backgroundColor: colors.primarySoft,
                    borderColor: alpha(colors.primary, 0.3),
                    borderWidth: 1,
                  },
                ]}
              >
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
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                <Chip
                  label={isLocalMode ? 'On device' : 'Synced'}
                  icon={isLocalMode ? 'phone-portrait-outline' : 'cloud-done-outline'}
                  compact
                  tone={isLocalMode ? colors.warning : colors.income}
                />
                <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
              </View>
            </View>
          </Card>

          <TextField
            icon="search"
            placeholder="Search settings, storage, tools…"
            value={search}
            onChangeText={setSearch}
            accessibilityLabel="Search settings and tools"
            autoCorrect={false}
            returnKeyType="search"
            trailing={
              search ? (
                <Pressable
                  onPress={() => setSearch('')}
                  hitSlop={12}
                  accessibilityRole="button"
                  accessibilityLabel="Clear settings search"
                >
                  <Ionicons name="close-circle" size={18} color={colors.mutedForeground} />
                </Pressable>
              ) : undefined
            }
          />

          {!isSearching ? (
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
          ) : null}
        </View>
      }
    >
      {isSearching ? (
        filteredSettings.length === 0 && filteredHubItems.length === 0 ? (
          <EmptyState
            icon="search-outline"
            title="No matching settings or tools"
            body="Try searching for theme, currency, storage, backup, reports, or splits."
            actionLabel="Clear search"
            onAction={() => setSearch('')}
          />
        ) : (
          <View style={styles.sectionStack}>
            {filteredSettings.length > 0 ? (
              <View style={styles.groupBlock}>
                <SectionHeader title="Settings" icon="settings-outline" iconTone={colors.primary} />
                <Card padding={0}>
                  {filteredSettings.map((item, idx) => (
                    <ListItem
                      key={item.id}
                      title={item.title}
                      subtitle={item.subtitle}
                      icon={item.icon}
                      iconTone={item.iconTone}
                      trailing={item.trailing}
                      chevron
                      divider={idx < filteredSettings.length - 1}
                      onPress={() => router.push(item.route as never)}
                    />
                  ))}
                </Card>
              </View>
            ) : null}
            {filteredHubItems.length > 0 ? (
              <View style={styles.groupBlock}>
                <SectionHeader title="Workspace & tools" icon="apps-outline" iconTone={colors.info} />
                <Card padding={0}>
                  {filteredHubItems.map((item, idx) => (
                    <ListItem
                      key={item.id}
                      title={item.title}
                      subtitle={item.subtitle}
                      icon={item.icon}
                      iconTone={colors[item.toneKey]}
                      chevron
                      divider={idx < filteredHubItems.length - 1}
                      onPress={() => {
                        if (item.isTabRoute) router.navigate(item.route as never);
                        else router.push(item.route as never);
                      }}
                    />
                  ))}
                </Card>
              </View>
            ) : null}
          </View>
        )
      ) : tab === 'SETTINGS' ? (
        <SubTabScene tabKey="SETTINGS" direction={tabDir} style={styles.sectionStack}>
          <View style={styles.groupBlock}>
            <SectionHeader
              title="App & display"
              eyebrow="PERSONALIZATION"
              icon="color-palette-outline"
              iconTone={colors.primary}
            />
            <Card padding={0}>
              {displayGroup.map((item, idx) => (
                <ListItem
                  key={item.id}
                  title={item.title}
                  subtitle={item.subtitle}
                  icon={item.icon}
                  iconTone={item.iconTone}
                  trailing={item.trailing}
                  chevron
                  divider={idx < displayGroup.length - 1}
                  onPress={() => router.push(item.route as never)}
                />
              ))}
            </Card>
          </View>

          <View style={styles.groupBlock}>
            <SectionHeader
              title="Intelligence & lock"
              eyebrow="AUTOMATION & SECURITY"
              icon="sparkles-outline"
              iconTone={colors.equity}
            />
            <Card padding={0}>
              {securityGroup.map((item, idx) => (
                <ListItem
                  key={item.id}
                  title={item.title}
                  subtitle={item.subtitle}
                  icon={item.icon}
                  iconTone={item.iconTone}
                  trailing={item.trailing}
                  chevron
                  divider={idx < securityGroup.length - 1}
                  onPress={() => router.push(item.route as never)}
                />
              ))}
            </Card>
          </View>

          <View style={styles.groupBlock}>
            <SectionHeader
              title="Storage & ledger data"
              eyebrow="ACCOUNT & BACKUPS"
              icon="shield-checkmark-outline"
              iconTone={colors.info}
            />
            <Card padding={0}>
              {dataGroup.map((item, idx) => (
                <ListItem
                  key={item.id}
                  title={item.title}
                  subtitle={item.subtitle}
                  icon={item.icon}
                  iconTone={item.iconTone}
                  trailing={item.trailing}
                  chevron
                  divider={idx < dataGroup.length - 1}
                  onPress={() => router.push(item.route as never)}
                />
              ))}
            </Card>
          </View>

          <Text variant="caption" tone="muted" style={styles.footerMeta}>
            fynd.money v1.0.0 · {isLocalMode ? 'Encrypted SQLCipher device vault' : 'Cloud synced ledger'}
          </Text>
        </SubTabScene>
      ) : (
        <SubTabScene tabKey="TOOLS" direction={tabDir} style={styles.sectionStack}>
          {quickShortcuts.length > 0 ? (
            <View style={styles.groupBlock}>
              <SectionHeader title="Quick launch" icon="flash-outline" iconTone={colors.primary} />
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
            </View>
          ) : null}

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
    <TabScene routeName="settings">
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
  footerMeta: {
    textAlign: 'center',
    paddingVertical: space.xs,
  },
});
