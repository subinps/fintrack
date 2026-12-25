import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  Easing,
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import {
  ACCENT_PRESETS,
  Card,
  EmptyState,
  ListItem,
  Screen,
  SegmentedControl,
  SubTabScene,
  Text,
  TextField,
  useTheme,
} from '../../src/design-system';
import { TabScene } from '../../src/design-system/TabScene';
import { alpha, motion, radius, space } from '../../src/design-system/tokens';
import {
  useAttachmentUsage,
  useGetSessions,
  useGetUser,
  usePushPreferences,
} from '../../src/hooks/useQueries';
import { useNotificationCaptureStatus } from '../../src/hooks/useNotificationCaptureStatus';
import { useSplitInvites } from '../../src/hooks/useSplits';
import { DEFAULT_PUSH_PREFERENCES } from '../../src/services/pushNotifications';
import { getActiveAiConfig, getCloudProviderPreset } from '../../src/services/aiProviders';
import {
  applyOtaUpdate,
  checkAndFetchOtaUpdate,
  formatOtaStatusLabel,
  getOtaDiagnostics,
} from '../../src/services/otaUpdates';
import { useAlert } from '../../src/context/AlertContext';
import { useAuth } from '../../src/context/AuthContext';
import { selectionHaptic } from '../../src/lib/haptics';
import { openDocsGuide } from '../../src/lib/docsUrl';
import { countEnabledModules, MODULES_META } from '../../src/lib/modulesLayout';
import {
  HUB_SCREENS,
  type HubGroupId,
  type HubScreenDef,
} from '../../src/lib/navigationLayout';
import { useNativeBackHandler } from '../../src/lib/navigationBack';
import { useTabNavigation } from '../../src/lib/tabNavigation';

type HubSection = 'TOOLS' | 'SETTINGS';
type SettingGroupId = 'app' | 'privacy' | 'data';

interface SettingEntry {
  id: string;
  group: SettingGroupId;
  title: string;
  subtitle: string;
  keywords: string;
  icon: keyof typeof Ionicons.glyphMap;
  iconTone: string;
  route: string;
  value?: string;
  statusTone?: string;
  hidden?: boolean;
}

const EASE_OUT = Easing.out(Easing.cubic);

const SETTING_GROUP_LABELS: Record<SettingGroupId, string> = {
  app: 'App & layout',
  privacy: 'AI, alerts & privacy',
  data: 'Data & account',
};

// Primary features stay immediately visible in calm grouped lists.
// Niche/setup tools fold neatly under "More tools" (and remain instantly searchable).
const PRIMARY_SECTION_DEFS: readonly {
  id: string;
  groupId: HubGroupId;
  title: string;
  itemIds: readonly string[];
}[] = [
  {
    id: 'everyday',
    groupId: 'daily',
    title: 'Everyday',
    itemIds: ['splits', 'recurring', 'receipts', 'reconcile'],
  },
  {
    id: 'wealth',
    groupId: 'wealth',
    title: 'Money & wealth',
    itemIds: ['accounts', 'investments', 'debts', 'chartOfAccounts', 'categories'],
  },
  {
    id: 'insights',
    groupId: 'insights',
    title: 'Reports & tax',
    itemIds: ['insights', 'analytics', 'reports', 'tax'],
  },
  {
    id: 'automation',
    groupId: 'automation',
    title: 'AI & alerts',
    itemIds: ['aiAgent', 'capturedQueue', 'monitoredApps', 'import'],
  },
];

const MORE_TOOL_IDS: readonly string[] = [
  'shareHistory',
  'aiMemories',
  'notificationCapture',
  'automations',
  'connectAi',
  'widgets',
  'guidedSetup',
  'notifications',
  'globalSearch',
  'trash',
];

function SettingValue({ label, dotColor }: { label?: string; dotColor?: string }) {
  const { colors } = useTheme();
  if (!label && !dotColor) return null;
  return (
    <View style={styles.trailingValue}>
      {dotColor ? <View style={[styles.statusDot, { backgroundColor: dotColor }]} /> : null}
      {label ? (
        <Text
          variant="caption"
          tone="muted"
          numberOfLines={1}
          style={{ color: colors.mutedForeground, maxWidth: 108 }}
        >
          {label}
        </Text>
      ) : null}
    </View>
  );
}

function SectionLabel({ title }: { title: string }) {
  return (
    <Text variant="eyebrow" tone="muted" style={styles.sectionLabel}>
      {title.toUpperCase()}
    </Text>
  );
}

/**
 * Borderless quick-action circle sitting directly on the screen background
 * (Revolut / Wise style) — keeps the top of Explore airy instead of box-heavy.
 */
function QuickActionCircle({
  label,
  icon,
  tone,
  onPress,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  tone: string;
  onPress: () => void;
}) {
  const { colors, dark, reduceMotion } = useTheme();
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Animated.View style={[styles.quickCircleCell, animatedStyle]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        unstable_pressDelay={0}
        hitSlop={6}
        onPressIn={() => {
          if (!reduceMotion) scale.value = withSpring(0.92, motion.pressSpring);
        }}
        onPressOut={() => {
          if (!reduceMotion) scale.value = withSpring(1, motion.pressSpring);
        }}
        onPress={() => {
          void selectionHaptic();
          onPress();
        }}
        style={styles.quickCirclePressable}
      >
        <View
          style={[
            styles.quickCircle,
            {
              backgroundColor: alpha(tone, dark ? 0.18 : 0.12),
            },
          ]}
        >
          <Ionicons name={icon} size={22} color={tone} />
        </View>
        <Text
          variant="caption"
          weight="500"
          color={colors.foreground}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.86}
          style={styles.quickCircleLabel}
        >
          {label}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

function SettingsScreenContent() {
  const router = useRouter();
  const { section } = useLocalSearchParams<{ section?: string }>();
  const { showAlert } = useAlert();
  const { isLocalMode } = useAuth();
  const { data: user, refetch: refetchUser, isRefetching: userRefreshing } = useGetUser();
  const { data: sessions } = useGetSessions();
  const { data: pushPrefsData } = usePushPreferences();
  const { data: usage } = useAttachmentUsage();
  const captureStatus = useNotificationCaptureStatus();
  const pushPrefs = pushPrefsData ?? DEFAULT_PUSH_PREFERENCES;
  const { swipePrevTab } = useTabNavigation('settings');

  const {
    colors,
    mode,
    accent,
    currency,
    privacy,
    hubLayout,
    enabledModules,
    reduceMotion,
  } = useTheme();

  const splitInvites = useSplitInvites(enabledModules.splits && !isLocalMode);
  const inviteCount = splitInvites.data?.length ?? 0;
  const pendingAlerts = captureStatus.pendingCount + captureStatus.proposalCount;

  const [tab, setTab] = useState<HubSection>(() =>
    section?.toLowerCase() === 'settings' ? 'SETTINGS' : 'TOOLS',
  );
  const [tabDir, setTabDir] = useState<'next' | 'prev' | 'none'>('none');
  const [search, setSearch] = useState('');
  const [moreExpanded, setMoreExpanded] = useState(false);
  const [aiReady, setAiReady] = useState<boolean | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateStatusNote, setUpdateStatusNote] = useState<string | null>(null);
  const [updateDownloaded, setUpdateDownloaded] = useState(false);
  const otaDiag = useMemo(() => getOtaDiagnostics(), []);
  const hasInteractedTab = useRef(false);
  const moreChevron = useSharedValue(0);

  useEffect(() => {
    const normalized = section?.toLowerCase();
    if (normalized === 'settings') setTab('SETTINGS');
    else if (normalized === 'tools' || normalized === 'explore') setTab('TOOLS');
  }, [section]);

  useEffect(() => {
    moreChevron.value = reduceMotion
      ? moreExpanded ? 1 : 0
      : withTiming(moreExpanded ? 1 : 0, { duration: 180, easing: EASE_OUT });
  }, [moreChevron, moreExpanded, reduceMotion]);

  const chevronStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${moreChevron.value * 90}deg` }],
  }));

  const handleCheckForUpdates = useCallback(async () => {
    if (updateDownloaded) {
      await applyOtaUpdate();
      return;
    }
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    setUpdateStatusNote('Checking for updates…');
    try {
      const res = await checkAndFetchOtaUpdate();
      if (res.status === 'downloaded') {
        setUpdateDownloaded(true);
        setUpdateStatusNote('Update ready · Tap to restart');
        showAlert(
          'Update ready',
          'A newer version of fynd.money has been downloaded. Restart now to apply it?',
          [
            { text: 'Later', style: 'cancel' },
            {
              text: 'Restart',
              onPress: () => {
                void applyOtaUpdate();
              },
            },
          ],
        );
      } else if (res.status === 'up_to_date') {
        setUpdateStatusNote('Up to date');
      } else if (res.status === 'disabled') {
        setUpdateStatusNote(res.reason);
      } else {
        setUpdateStatusNote(res.message);
      }
    } finally {
      setCheckingUpdate(false);
    }
  }, [checkingUpdate, showAlert, updateDownloaded]);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void getActiveAiConfig()
        .then((cfg) => {
          if (!alive) return;
          const preset = getCloudProviderPreset(cfg.provider);
          setAiReady(
            preset.requiresApiKey
              ? Boolean(cfg.apiKey.trim() || cfg.hasServerKey)
              : Boolean(cfg.baseUrl.trim()),
          );
        })
        .catch(() => {
          if (alive) setAiReady(null);
        });
      return () => {
        alive = false;
      };
    }, []),
  );

  const closeSearch = useCallback(() => {
    setSearch('');
  }, []);

  const switchSection = useCallback((next: HubSection) => {
    setTab((current) => {
      if (next === current) return current;
      hasInteractedTab.current = true;
      setTabDir(next === 'SETTINGS' ? 'next' : 'prev');
      return next;
    });
  }, []);

  useNativeBackHandler(
    Boolean(search.trim()) || tab === 'SETTINGS' || moreExpanded,
    () => {
      if (search.trim()) {
        closeSearch();
        return true;
      }
      if (tab === 'SETTINGS') {
        switchSection('TOOLS');
        return true;
      }
      if (moreExpanded) {
        setMoreExpanded(false);
        return true;
      }
      return false;
    },
  );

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
      ? 'Drive'
      : usage?.activeProvider === 'telegram'
        ? 'Telegram'
        : '50 MB';

  const screenById = useMemo(() => {
    const map = new Map<string, HubScreenDef>();
    for (const item of HUB_SCREENS) map.set(item.id, item);
    return map;
  }, []);

  const primarySections = useMemo(
    () =>
      PRIMARY_SECTION_DEFS.filter((def) => !hubLayout.hiddenGroups.includes(def.groupId))
        .map((def) => ({
          ...def,
          items: def.itemIds
            .map((id) => screenById.get(id))
            .filter(
              (item): item is HubScreenDef =>
                Boolean(item) && !hubLayout.hiddenScreens.includes(item!.id),
            ),
        }))
        .filter((group) => group.items.length > 0),
    [hubLayout.hiddenGroups, hubLayout.hiddenScreens, screenById],
  );

  const moreTools = useMemo(
    () =>
      MORE_TOOL_IDS.map((id) => screenById.get(id)).filter(
        (item): item is HubScreenDef =>
          Boolean(item) && !hubLayout.hiddenScreens.includes(item!.id),
      ),
    [hubLayout.hiddenScreens, screenById],
  );

  const settingEntries = useMemo<SettingEntry[]>(
    () => [
      {
        id: 'appearance',
        group: 'app',
        title: 'Appearance',
        subtitle: 'Theme, accent, font & text size',
        keywords: 'theme dark light amoled color copper font text size density animations',
        icon: 'color-palette-outline',
        iconTone: colors.primary,
        route: '/settings/appearance',
        value: `${modeLabel} · ${accentLabel}`,
      },
      {
        id: 'preferences',
        group: 'app',
        title: 'Preferences',
        subtitle: 'Currency, grouping & start screen',
        keywords: 'currency inr usd lakhs millions privacy mask haptics start tab home',
        icon: 'globe-outline',
        iconTone: colors.income,
        route: '/settings/preferences',
        value: privacy ? `${currency} · Hidden` : currency,
      },
      {
        id: 'modules',
        group: 'app',
        title: 'Modules & layout',
        subtitle: 'Show or hide tabs and features',
        keywords: 'tabs navigation bottom bar modules budgets investments debts splits customize hub',
        icon: 'options-outline',
        iconTone: colors.investments,
        route: '/customize-navigation',
        value: `${activeModulesCount}/${MODULES_META.length}`,
      },
      {
        id: 'automation',
        group: 'privacy',
        title: 'AI & alert capture',
        subtitle: 'API keys, alert apps & filters',
        keywords: 'ai gemini openai openrouter claude key capture notifications alerts otp',
        icon: 'sparkles-outline',
        iconTone: colors.equity,
        route: '/automation/settings',
        value: aiReady === null ? undefined : aiReady ? 'Ready' : 'Optional',
        statusTone: aiReady === null ? undefined : aiReady ? colors.income : undefined,
      },
      {
        id: 'notifications',
        group: 'privacy',
        title: 'Alerts & app lock',
        subtitle: 'Biometrics & push reminders',
        keywords: 'biometric fingerprint face unlock push notifications reminder lock',
        icon: 'lock-closed-outline',
        iconTone: colors.warning,
        route: '/settings/notifications',
        value: pushPrefs.enabled ? 'On' : 'Paused',
        statusTone: pushPrefs.enabled ? colors.income : undefined,
      },
      {
        id: 'mcp',
        group: 'privacy',
        title: 'Connect AI apps',
        subtitle: 'Access keys for Claude, ChatGPT & Muse',
        keywords: 'mcp oauth token api claude desktop cursor chatgpt muse audit',
        icon: 'git-network-outline',
        iconTone: colors.info,
        route: '/connect-ai',
        hidden: isLocalMode,
      },
      {
        id: 'storage',
        group: 'data',
        title: 'Receipt storage',
        subtitle: isLocalMode ? 'Stored privately on device' : 'Quota, Drive or Telegram',
        keywords: 'storage drive google telegram quota receipts files backup',
        icon: 'cloud-upload-outline',
        iconTone: colors.primary,
        route: '/settings/storage',
        value: storageLabel,
        statusTone:
          !isLocalMode && usage?.activeProvider && usage.activeProvider !== 'platform'
            ? colors.income
            : undefined,
      },
      {
        id: 'data-backup',
        group: 'data',
        title: 'Backups & reset',
        subtitle: isLocalMode ? 'Export JSON or clear device' : 'Export JSON, reset or delete',
        keywords: 'export import json backup reset wipe delete account',
        icon: 'server-outline',
        iconTone: colors.expense,
        route: '/settings/data-backup',
      },
      {
        id: 'account',
        group: 'data',
        title: 'Account & devices',
        subtitle: isLocalMode ? 'On-device SQLCipher vault' : 'Profile, password & sign-in',
        keywords: 'profile name password timezone google devices sessions sign out',
        icon: 'person-circle-outline',
        iconTone: colors.info,
        route: '/settings/account',
        value: isLocalMode
          ? 'Local'
          : sessions
            ? `${sessions.length} ${sessions.length === 1 ? 'device' : 'devices'}`
            : undefined,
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
        item.id !== 'splitsQuickAdd' &&
        (item.title.toLowerCase().includes(normalizedQuery) ||
          item.subtitle.toLowerCase().includes(normalizedQuery) ||
          (item.keywords ?? '').toLowerCase().includes(normalizedQuery)),
    );
  }, [isSearching, normalizedQuery]);

  const groupedSettings = useMemo(() => {
    const order: SettingGroupId[] = ['app', 'privacy', 'data'];
    return order
      .map((groupId) => ({
        groupId,
        label: SETTING_GROUP_LABELS[groupId],
        items: filteredSettings.filter((item) => item.group === groupId),
      }))
      .filter((group) => group.items.length > 0);
  }, [filteredSettings]);

  const getItemSubtitle = useCallback(
    (item: HubScreenDef) => {
      if (isLocalMode && item.id === 'receipts' && Platform.OS === 'web') {
        return 'Requires native app or server';
      }
      if (isLocalMode && item.serverOnlyNote) {
        return item.serverOnlyNote;
      }
      return item.subtitle;
    },
    [isLocalMode],
  );

  const getActionableBadge = useCallback(
    (item: HubScreenDef): { label?: string; dotColor?: string } => {
      if (item.id === 'capturedQueue' && pendingAlerts > 0) {
        return { label: `${pendingAlerts} pending`, dotColor: colors.warning };
      }
      if (item.id === 'splits' && inviteCount > 0) {
        return { label: `${inviteCount} new`, dotColor: colors.primary };
      }
      return {};
    },
    [colors.primary, colors.warning, inviteCount, pendingAlerts],
  );

  const openHubItem = useCallback(
    (item: HubScreenDef) => {
      if (item.isTabRoute) router.navigate(item.route as never);
      else router.push(item.route as never);
    },
    [router],
  );

  const renderSettingRow = (item: SettingEntry, idx: number, total: number) => (
    <ListItem
      key={item.id}
      title={item.title}
      subtitle={item.subtitle}
      subtitleNumberOfLines={1}
      titleNumberOfLines={1}
      icon={item.icon}
      iconTone={item.iconTone}
      trailing={<SettingValue label={item.value} dotColor={item.statusTone} />}
      chevron
      divider={idx < total - 1}
      onPress={() => router.push(item.route as never)}
    />
  );

  const renderHubRow = (item: HubScreenDef, idx: number, total: number) => {
    const actionable = getActionableBadge(item);
    return (
      <ListItem
        key={item.id}
        title={item.title}
        subtitle={getItemSubtitle(item)}
        subtitleNumberOfLines={1}
        titleNumberOfLines={1}
        icon={item.icon}
        iconTone={colors[item.toneKey]}
        trailing={
          actionable.label ? (
            <SettingValue label={actionable.label} dotColor={actionable.dotColor} />
          ) : undefined
        }
        chevron
        divider={idx < total - 1}
        onPress={() => openHubItem(item)}
      />
    );
  };

  return (
    <Screen
      title={tab === 'TOOLS' ? 'Hub' : 'Settings'}
      refreshing={userRefreshing}
      onRefresh={() => {
        if (!isLocalMode) void refetchUser();
        void captureStatus.reload();
      }}
      onSwipeLeft={!isSearching && tab === 'TOOLS' ? () => switchSection('SETTINGS') : undefined}
      onSwipeRight={
        !isSearching
          ? tab === 'SETTINGS'
            ? () => switchSection('TOOLS')
            : swipePrevTab
          : undefined
      }
      right={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Account, profile and security"
          onPress={() => {
            void selectionHaptic();
            router.push('/settings/account');
          }}
          hitSlop={8}
          style={[
            styles.avatarBtn,
            {
              backgroundColor: colors.primarySoft,
              borderColor: alpha(colors.primary, 0.28),
            },
          ]}
        >
          <Text variant="caption" weight="700" tone="primary">
            {initials}
          </Text>
          <View
            style={[
              styles.avatarBtnDot,
              {
                backgroundColor: isLocalMode ? colors.warning : colors.income,
                borderColor: colors.background,
              },
            ]}
          />
        </Pressable>
      }
      headerExtra={
        <View style={styles.headerExtra}>
          <TextField
            icon="search"
            placeholder="Search features or settings…"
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
              variant="segmented"
              dense
              value={tab}
              onChange={switchSection}
              accessibilityLabel="Explore or Settings"
              options={[
                { value: 'TOOLS', label: 'Explore', icon: 'grid-outline' },
                { value: 'SETTINGS', label: 'Settings', icon: 'settings-outline' },
              ]}
            />
          ) : null}
        </View>
      }
    >
      {isSearching ? (
        filteredHubItems.length === 0 && filteredSettings.length === 0 ? (
          <EmptyState
            icon="search-outline"
            title="No matches found"
            body="Try searching for splits, alerts, tax, reports, theme, currency, or backup."
            actionLabel="Clear search"
            onAction={closeSearch}
          />
        ) : (
          <View style={styles.sectionStack}>
            {filteredHubItems.length > 0 ? (
              <View style={styles.groupBlock}>
                <SectionLabel title="Features" />
                <Card padding={0}>
                  {filteredHubItems.map((item, idx) =>
                    renderHubRow(item, idx, filteredHubItems.length),
                  )}
                </Card>
              </View>
            ) : null}
            {filteredSettings.length > 0 ? (
              <View style={styles.groupBlock}>
                <SectionLabel title="Settings" />
                <Card padding={0}>
                  {filteredSettings.map((item, idx) =>
                    renderSettingRow(item, idx, filteredSettings.length),
                  )}
                </Card>
              </View>
            ) : null}
          </View>
        )
      ) : tab === 'TOOLS' ? (
        <SubTabScene
          tabKey="TOOLS"
          direction={hasInteractedTab.current ? tabDir : 'none'}
          style={styles.sectionStack}
        >
          {/* Borderless quick-action circles: calm visual entry without card clutter */}
          <View style={styles.quickRow}>
            <QuickActionCircle
              label="AI Chat"
              icon="sparkles-outline"
              tone={colors.equity}
              onPress={() => router.push('/ai-agent')}
            />
            <QuickActionCircle
              label="Split bill"
              icon="people-outline"
              tone={colors.primary}
              onPress={() => router.push('/splits?quickAdd=1')}
            />
            <QuickActionCircle
              label="Bills"
              icon="repeat-outline"
              tone={colors.warning}
              onPress={() => router.push('/recurring')}
            />
            <QuickActionCircle
              label="Receipts"
              icon="document-text-outline"
              tone={colors.info}
              onPress={() => router.push('/receipts')}
            />
          </View>

          {/* Show a single quiet banner only when the user actually has items waiting */}
          {pendingAlerts > 0 ? (
            <Card padding={0}>
              <ListItem
                title={`${pendingAlerts} captured ${pendingAlerts === 1 ? 'alert' : 'alerts'} to review`}
                subtitle="Tap to turn into draft entries"
                subtitleNumberOfLines={1}
                icon="notifications-outline"
                iconTone={colors.warning}
                chevron
                onPress={() => router.push('/automation')}
              />
            </Card>
          ) : inviteCount > 0 ? (
            <Card padding={0}>
              <ListItem
                title={`${inviteCount} split group ${inviteCount === 1 ? 'invite' : 'invites'}`}
                subtitle="Tap to view and join"
                subtitleNumberOfLines={1}
                icon="people-outline"
                iconTone={colors.primary}
                chevron
                onPress={() => router.push('/splits')}
              />
            </Card>
          ) : null}

          {primarySections.map((group) => (
            <View key={group.id} style={styles.groupBlock}>
              <SectionLabel title={group.title} />
              <Card padding={0}>
                {group.items.map((item, idx) => renderHubRow(item, idx, group.items.length))}
              </Card>
            </View>
          ))}

          {moreTools.length > 0 ? (
            <View style={styles.groupBlock}>
              <SectionLabel title="More" />
              <Card padding={0}>
                <ListItem
                  title={moreExpanded ? 'Hide extra tools' : `More tools (${moreTools.length})`}
                  subtitle="Smart rules, widgets, AI setup & trash"
                  subtitleNumberOfLines={1}
                  icon="ellipsis-horizontal-circle-outline"
                  iconTone={colors.mutedForeground}
                  divider={moreExpanded}
                  trailing={
                    <Animated.View style={chevronStyle}>
                      <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
                    </Animated.View>
                  }
                  onPress={() => setMoreExpanded((prev) => !prev)}
                />
                {moreExpanded ? (
                  <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(160)}>
                    {moreTools.map((item, idx) => renderHubRow(item, idx, moreTools.length))}
                  </Animated.View>
                ) : null}
              </Card>
            </View>
          ) : null}
        </SubTabScene>
      ) : (
        <SubTabScene
          tabKey="SETTINGS"
          direction={hasInteractedTab.current ? tabDir : 'none'}
          style={styles.sectionStack}
        >
          <Card
            padding={space.md}
            onPress={() => router.push('/settings/account')}
            accessibilityLabel="Account, profile and security"
          >
            <View style={styles.profileRow}>
              <View
                style={[
                  styles.profileAvatar,
                  {
                    backgroundColor: colors.primarySoft,
                    borderColor: alpha(colors.primary, 0.25),
                  },
                ]}
              >
                <Text variant="label" weight="700" tone="primary">
                  {initials}
                </Text>
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                <Text variant="title" numberOfLines={1}>
                  {user?.name ?? 'Your account'}
                </Text>
                <Text variant="caption" tone="muted" numberOfLines={1} selectable>
                  {isLocalMode ? 'On-device encrypted vault' : (user?.email ?? 'Signed in')}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
            </View>
          </Card>

          {groupedSettings.map((group) => (
            <View key={group.groupId} style={styles.groupBlock}>
              <SectionLabel title={group.label} />
              <Card padding={0}>
                {group.items.map((item, idx) =>
                  renderSettingRow(item, idx, group.items.length),
                )}
                {group.groupId === 'data' ? (
                  <>
                    <View style={[styles.inlineRule, { backgroundColor: alpha(colors.foreground, 0.08) }]} />
                    <ListItem
                      title={
                        updateDownloaded
                          ? 'Restart to apply update'
                          : checkingUpdate
                            ? 'Checking for updates…'
                            : 'Check for updates'
                      }
                      subtitle={
                        updateStatusNote ??
                        `v${otaDiag.appVersion} · ${otaDiag.channel}`
                      }
                      subtitleNumberOfLines={1}
                      icon={updateDownloaded ? 'sparkles-outline' : 'refresh-circle-outline'}
                      iconTone={updateDownloaded ? colors.income : colors.mutedForeground}
                      trailing={
                        updateDownloaded ? (
                          <SettingValue dotColor={colors.income} />
                        ) : undefined
                      }
                      chevron
                      onPress={() => void handleCheckForUpdates()}
                    />
                  </>
                ) : null}
              </Card>
            </View>
          ))}

          <View style={styles.footer}>
            <Text variant="caption" tone="muted">
              fynd.money {formatOtaStatusLabel(otaDiag)} ·{' '}
              {isLocalMode ? 'On-device vault' : 'Cloud synced'}
            </Text>
            <View style={styles.footerLinks}>
              <Pressable hitSlop={8} onPress={() => void openDocsGuide()}>
                <Text variant="caption" tone="primary">
                  User guide
                </Text>
              </Pressable>
              <Text variant="caption" tone="muted">
                ·
              </Text>
              <Pressable
                hitSlop={8}
                onPress={() => void Linking.openURL('https://fynd.money/privacy')}
              >
                <Text variant="caption" tone="primary">
                  Privacy
                </Text>
              </Pressable>
              <Text variant="caption" tone="muted">
                ·
              </Text>
              <Pressable
                hitSlop={8}
                onPress={() => void Linking.openURL('https://fynd.money/terms')}
              >
                <Text variant="caption" tone="primary">
                  Terms
                </Text>
              </Pressable>
            </View>
          </View>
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
  headerExtra: {
    gap: space.sm + 2,
    paddingTop: 2,
  },
  avatarBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  avatarBtnDot: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.5,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  profileAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trailingValue: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  quickRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: space.xs,
    paddingHorizontal: space.xs,
    gap: space.xs,
  },
  quickCircleCell: {
    flex: 1,
    minWidth: 0,
  },
  quickCirclePressable: {
    alignItems: 'center',
    gap: space.xs + 2,
    paddingVertical: space.xs,
  },
  quickCircle: {
    width: 52,
    height: 52,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickCircleLabel: {
    textAlign: 'center',
  },
  sectionStack: {
    gap: space.xl - 2,
  },
  groupBlock: {
    gap: space.xs + 2,
  },
  sectionLabel: {
    paddingHorizontal: space.sm,
    letterSpacing: 0.7,
  },
  inlineRule: {
    height: StyleSheet.hairlineWidth,
  },
  footer: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: space.sm,
  },
  footerLinks: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
});
