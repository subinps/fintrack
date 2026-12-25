import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInUp,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  ACCENT_PRESETS,
  Card,
  EmptyState,
  ListItem,
  Screen,
  Text,
  TextField,
  useTheme,
} from '../../src/design-system';
import { TabScene } from '../../src/design-system/TabScene';
import { alpha, floatingClearance, radius, space } from '../../src/design-system/tokens';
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
import { ImpactFeedbackStyle, impactHaptic, selectionHaptic } from '../../src/lib/haptics';
import { openDocsGuide } from '../../src/lib/docsUrl';
import { countEnabledModules, MODULES_META } from '../../src/lib/modulesLayout';
import {
  HUB_SCREENS,
  type HubGroupId,
  type HubScreenDef,
} from '../../src/lib/navigationLayout';
import { useNativeBackHandler } from '../../src/lib/navigationBack';
import { useTabNavigation } from '../../src/lib/tabNavigation';

type CategoryId = 'everyday' | 'wealth' | 'insights' | 'automation' | 'extras' | 'settings';

interface SettingEntry {
  id: string;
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

interface HubCategoryDef {
  id: CategoryId;
  groupId?: HubGroupId;
  shortLabel: string;
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
  toneKey: 'primary' | 'income' | 'investments' | 'warning' | 'info' | 'mutedForeground';
  itemIds?: readonly string[];
}

const RAIL_WIDTH = 80;
const RAIL_ITEM_HEIGHT = 68;
const RAIL_SPRING = { damping: 22, stiffness: 280, mass: 0.72 };

const HUB_CATEGORY_DEFS: readonly HubCategoryDef[] = [
  {
    id: 'everyday',
    groupId: 'daily',
    shortLabel: 'Daily',
    title: 'Everyday',
    subtitle: 'Splits, bills, receipts and quick tools',
    icon: 'calendar-outline',
    activeIcon: 'calendar',
    toneKey: 'primary',
    itemIds: ['splits', 'recurring', 'receipts', 'reconcile', 'globalSearch', 'notifications'],
  },
  {
    id: 'wealth',
    groupId: 'wealth',
    shortLabel: 'Wealth',
    title: 'Money & wealth',
    subtitle: 'Banks, cards, investments and categories',
    icon: 'wallet-outline',
    activeIcon: 'wallet',
    toneKey: 'income',
    itemIds: ['accounts', 'investments', 'debts', 'chartOfAccounts', 'categories'],
  },
  {
    id: 'insights',
    groupId: 'insights',
    shortLabel: 'Reports',
    title: 'Reports & tax',
    subtitle: 'Trends, statements and tax summary',
    icon: 'bar-chart-outline',
    activeIcon: 'bar-chart',
    toneKey: 'investments',
    itemIds: ['insights', 'analytics', 'reports', 'tax'],
  },
  {
    id: 'automation',
    groupId: 'automation',
    shortLabel: 'AI',
    title: 'AI & automation',
    subtitle: 'Assistant, alert capture and imports',
    icon: 'sparkles-outline',
    activeIcon: 'sparkles',
    toneKey: 'info',
    itemIds: [
      'aiAgent',
      'capturedQueue',
      'monitoredApps',
      'shareHistory',
      'aiMemories',
      'notificationCapture',
      'import',
      'automations',
      'connectAi',
    ],
  },
  {
    id: 'extras',
    shortLabel: 'More',
    title: 'More tools',
    subtitle: 'Widgets, starter packs and layout',
    icon: 'layers-outline',
    activeIcon: 'layers',
    toneKey: 'mutedForeground',
    itemIds: ['widgets', 'guidedSetup', 'trash'],
  },
  {
    id: 'settings',
    shortLabel: 'Settings',
    title: 'Settings',
    subtitle: 'Appearance, lock, sync and backups',
    icon: 'settings-outline',
    activeIcon: 'settings',
    toneKey: 'primary',
  },
];

function TrailingMeta({ label, dotColor }: { label?: string; dotColor?: string }) {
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
          style={{ color: colors.mutedForeground, maxWidth: 88 }}
        >
          {label}
        </Text>
      ) : null}
    </View>
  );
}

function RailActiveIndicator({
  index,
  tone,
  reduceMotion,
}: {
  index: number;
  tone: string;
  reduceMotion: boolean;
}) {
  const y = useSharedValue(index * RAIL_ITEM_HEIGHT);

  useEffect(() => {
    const target = Math.max(0, index) * RAIL_ITEM_HEIGHT;
    if (reduceMotion) {
      y.value = target;
    } else {
      y.value = withSpring(target, RAIL_SPRING);
    }
  }, [index, reduceMotion, y]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: y.value }],
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.railIndicatorWrap,
        { height: RAIL_ITEM_HEIGHT },
        animatedStyle,
      ]}
    >
      <View
        style={[
          styles.railIndicatorPill,
          { backgroundColor: alpha(tone, 0.14) },
        ]}
      />
      <View
        style={[
          styles.railIndicatorBar,
          { backgroundColor: tone },
        ]}
      />
    </Animated.View>
  );
}

function SettingsScreenContent() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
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
    screenWidth,
    textScale,
  } = useTheme();

  const splitInvites = useSplitInvites(enabledModules.splits && !isLocalMode);
  const inviteCount = splitInvites.data?.length ?? 0;
  const pendingAlerts = captureStatus.pendingCount + captureStatus.proposalCount;

  // Anchored master-detail rail (adapted from open-ui: Revolut 1365871322 ambient tab
  // morph, Superlist 1374177408 category pill transition, Family 1842126978 anchored
  // crossfade). Falls back to a horizontal pill strip on very narrow screens or >=1.5x font.
  const [selectedCategory, setSelectedCategory] = useState<CategoryId>(() => {
    const normalized = section?.toLowerCase();
    if (normalized === 'settings') return 'settings';
    if (normalized === 'wealth') return 'wealth';
    if (normalized === 'reports' || normalized === 'insights') return 'insights';
    if (normalized === 'ai' || normalized === 'automation') return 'automation';
    if (normalized === 'more' || normalized === 'extras') return 'extras';
    return 'everyday';
  });
  const [switchDir, setSwitchDir] = useState<'down' | 'up' | 'none'>('none');
  const [search, setSearch] = useState('');
  const [aiReady, setAiReady] = useState<boolean | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateStatusNote, setUpdateStatusNote] = useState<string | null>(null);
  const [updateDownloaded, setUpdateDownloaded] = useState(false);
  const paneScrollRef = useRef<ScrollView>(null);
  const otaDiag = useMemo(() => getOtaDiagnostics(), []);

  useEffect(() => {
    const normalized = section?.toLowerCase();
    if (!normalized) return;
    if (normalized === 'settings') setSelectedCategory('settings');
    else if (normalized === 'tools' || normalized === 'explore' || normalized === 'daily') {
      setSelectedCategory('everyday');
    } else if (normalized === 'wealth') setSelectedCategory('wealth');
    else if (normalized === 'reports' || normalized === 'insights') setSelectedCategory('insights');
    else if (normalized === 'ai' || normalized === 'automation') setSelectedCategory('automation');
  }, [section]);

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

  useNativeBackHandler(Boolean(search.trim()), () => {
    if (search.trim()) {
      closeSearch();
      return true;
    }
    return false;
  });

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

  const settingEntries = useMemo<SettingEntry[]>(
    () => [
      {
        id: 'appearance',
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
        title: 'Backups & reset',
        subtitle: isLocalMode ? 'Export JSON or clear device' : 'Export JSON, reset or delete',
        keywords: 'export import json backup reset wipe delete account',
        icon: 'server-outline',
        iconTone: colors.expense,
        route: '/settings/data-backup',
      },
      {
        id: 'account',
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

  const visibleSettings = useMemo(() => settingEntries.filter((e) => !e.hidden), [settingEntries]);

  const categories = useMemo(
    () =>
      HUB_CATEGORY_DEFS.filter(
        (def) => !def.groupId || !hubLayout.hiddenGroups.includes(def.groupId),
      )
        .map((def) => {
          const items =
            def.id === 'settings'
              ? []
              : (def.itemIds ?? [])
                  .map((id) => screenById.get(id))
                  .filter(
                    (item): item is HubScreenDef =>
                      Boolean(item) && !hubLayout.hiddenScreens.includes(item!.id),
                  );
          const count = def.id === 'settings' ? visibleSettings.length + 1 : items.length + (def.id === 'extras' ? 1 : 0);
          return { ...def, items, count };
        })
        .filter((cat) => cat.count > 0),
    [hubLayout.hiddenGroups, hubLayout.hiddenScreens, screenById, visibleSettings.length],
  );

  const activeIndex = Math.max(
    0,
    categories.findIndex((cat) => cat.id === selectedCategory),
  );
  const activeCategory = categories[activeIndex] ?? categories[0];
  const prevCategory = activeIndex > 0 ? categories[activeIndex - 1] : null;
  const nextCategory = activeIndex < categories.length - 1 ? categories[activeIndex + 1] : null;

  const selectCategory = useCallback(
    (id: CategoryId) => {
      if (id === activeCategory?.id) return;
      const curIdx = categories.findIndex((cat) => cat.id === activeCategory?.id);
      const nextIdx = categories.findIndex((cat) => cat.id === id);
      setSwitchDir(nextIdx > curIdx ? 'down' : 'up');
      setSelectedCategory(id);
      void selectionHaptic();
      paneScrollRef.current?.scrollTo({ y: 0, animated: false });
    },
    [activeCategory?.id, categories],
  );

  const normalizedQuery = search.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;
  const useHorizontalRail = screenWidth < 340 || textScale >= 1.5;

  const filteredSettings = useMemo(() => {
    if (!isSearching) return visibleSettings;
    return visibleSettings.filter(
      (entry) =>
        entry.title.toLowerCase().includes(normalizedQuery) ||
        entry.subtitle.toLowerCase().includes(normalizedQuery) ||
        entry.keywords.toLowerCase().includes(normalizedQuery),
    );
  }, [isSearching, normalizedQuery, visibleSettings]);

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
        return { label: `${pendingAlerts}`, dotColor: colors.warning };
      }
      if (item.id === 'splits' && inviteCount > 0) {
        return { label: `${inviteCount}`, dotColor: colors.primary };
      }
      return {};
    },
    [colors.primary, colors.warning, inviteCount, pendingAlerts],
  );

  const categoryDotColor = useCallback(
    (id: CategoryId) => {
      if (id === 'automation' && pendingAlerts > 0) return colors.warning;
      if (id === 'everyday' && inviteCount > 0) return colors.primary;
      if (id === 'settings' && updateDownloaded) return colors.income;
      return undefined;
    },
    [colors.income, colors.primary, colors.warning, inviteCount, pendingAlerts, updateDownloaded],
  );

  const openHubItem = useCallback(
    (item: HubScreenDef) => {
      if (item.isTabRoute) router.navigate(item.route as never);
      else router.push(item.route as never);
    },
    [router],
  );

  const renderHubRow = (item: HubScreenDef, idx: number, total: number, compact = false) => {
    const actionable = getActionableBadge(item);
    return (
      <ListItem
        key={item.id}
        title={item.title}
        subtitle={getItemSubtitle(item)}
        subtitleNumberOfLines={compact ? 2 : 1}
        titleNumberOfLines={compact ? 2 : 1}
        icon={item.icon}
        iconTone={colors[item.toneKey]}
        trailing={
          actionable.label ? (
            <TrailingMeta label={actionable.label} dotColor={actionable.dotColor} />
          ) : undefined
        }
        chevron
        divider={idx < total - 1}
        onPress={() => openHubItem(item)}
      />
    );
  };

  const renderSettingRow = (item: SettingEntry, idx: number, total: number, compact = false) => (
    <ListItem
      key={item.id}
      title={item.title}
      subtitle={item.subtitle}
      subtitleNumberOfLines={compact ? 2 : 1}
      titleNumberOfLines={compact ? 2 : 1}
      icon={item.icon}
      iconTone={item.iconTone}
      trailing={<TrailingMeta label={item.value} dotColor={item.statusTone} />}
      chevron
      divider={idx < total - 1}
      onPress={() => router.push(item.route as never)}
    />
  );

  const paneBottomPadding = Math.max(insets.bottom, space.xs + 2) + floatingClearance.tab;
  const activeTone = activeCategory ? colors[activeCategory.toneKey] : colors.primary;
  const paneEntering = reduceMotion
    ? undefined
    : switchDir === 'down'
      ? FadeInDown.duration(180)
      : switchDir === 'up'
        ? FadeInUp.duration(180)
        : FadeIn.duration(160);

  const onRefresh = useCallback(() => {
    void impactHaptic(ImpactFeedbackStyle.Light);
    if (!isLocalMode) void refetchUser();
    void captureStatus.reload();
  }, [captureStatus, isLocalMode, refetchUser]);

  const attentionBanner =
    !isSearching && pendingAlerts > 0 ? (
      <Card padding={0}>
        <ListItem
          title={`${pendingAlerts} captured ${pendingAlerts === 1 ? 'alert' : 'alerts'} waiting`}
          subtitle="Tap to review draft entries"
          subtitleNumberOfLines={1}
          icon="notifications-outline"
          iconTone={colors.warning}
          chevron
          onPress={() => router.push('/automation')}
        />
      </Card>
    ) : !isSearching && inviteCount > 0 ? (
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
    ) : null;

  const paneBody = activeCategory ? (
    <Animated.View key={activeCategory.id} entering={paneEntering} style={styles.paneStack}>
      <View
        style={[
          styles.categoryHero,
          {
            backgroundColor: colors.card,
            borderColor: alpha(activeTone, 0.2),
          },
        ]}
      >
        <LinearGradient
          colors={[alpha(activeTone, 0.14), alpha(activeTone, 0.03), 'transparent']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        />
        <View
          style={[
            styles.heroIconWrap,
            { backgroundColor: alpha(activeTone, 0.16) },
          ]}
        >
          <Ionicons name={activeCategory.activeIcon} size={20} color={activeTone} />
        </View>
        <View style={styles.heroText}>
          <View style={styles.heroTitleRow}>
            <Text variant="title" numberOfLines={2} style={{ flexShrink: 1 }}>
              {activeCategory.title}
            </Text>
            <View style={[styles.countPill, { backgroundColor: alpha(activeTone, 0.14) }]}>
              <Text variant="caption" weight="700" color={activeTone}>
                {activeCategory.count}
              </Text>
            </View>
          </View>
          <Text variant="caption" tone="muted" numberOfLines={2}>
            {activeCategory.subtitle}
          </Text>
        </View>
      </View>

      {activeCategory.id === 'settings' ? (
        <Card padding={0}>
          {visibleSettings.map((item, idx) =>
            renderSettingRow(item, idx, visibleSettings.length + 1, !useHorizontalRail),
          )}
          <ListItem
            title={
              updateDownloaded
                ? 'Restart to apply update'
                : checkingUpdate
                  ? 'Checking for updates…'
                  : 'Check for updates'
            }
            subtitle={updateStatusNote ?? `v${otaDiag.appVersion} · ${otaDiag.channel}`}
            subtitleNumberOfLines={2}
            titleNumberOfLines={2}
            icon={updateDownloaded ? 'sparkles-outline' : 'refresh-circle-outline'}
            iconTone={updateDownloaded ? colors.income : colors.mutedForeground}
            trailing={updateDownloaded ? <TrailingMeta dotColor={colors.income} /> : undefined}
            chevron
            onPress={() => void handleCheckForUpdates()}
          />
        </Card>
      ) : (
        <Card padding={0}>
          {activeCategory.items.map((item, idx) =>
            renderHubRow(
              item,
              idx,
              activeCategory.items.length + (activeCategory.id === 'extras' ? 1 : 0),
              !useHorizontalRail,
            ),
          )}
          {activeCategory.id === 'extras' ? (
            <ListItem
              title="Customize tabs & Hub"
              subtitle="Pin tabs, hide modules or reorder groups"
              subtitleNumberOfLines={2}
              titleNumberOfLines={2}
              icon="options-outline"
              iconTone={colors.primary}
              chevron
              onPress={() => router.push('/customize-navigation')}
            />
          ) : null}
        </Card>
      )}

      {prevCategory || nextCategory ? (
        <View style={styles.pagerRow}>
          {prevCategory ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Previous section: ${prevCategory.title}`}
              onPress={() => selectCategory(prevCategory.id)}
              style={({ pressed }) => [
                styles.pagerChip,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
            >
              <Ionicons name="arrow-back" size={14} color={colors.mutedForeground} />
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {prevCategory.shortLabel}
              </Text>
            </Pressable>
          ) : (
            <View />
          )}
          {nextCategory ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Next section: ${nextCategory.title}`}
              onPress={() => selectCategory(nextCategory.id)}
              style={({ pressed }) => [
                styles.pagerChip,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
            >
              <Text variant="caption" weight="600" color={colors[nextCategory.toneKey]} numberOfLines={1}>
                {nextCategory.shortLabel}
              </Text>
              <Ionicons name="arrow-forward" size={14} color={colors[nextCategory.toneKey]} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {activeCategory.id === 'settings' ? (
        <View style={styles.footer}>
          <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
            fynd.money {formatOtaStatusLabel(otaDiag)} ·{' '}
            {isLocalMode ? 'On-device vault' : 'Cloud synced'}
          </Text>
          <View style={styles.footerLinks}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="User guide"
              hitSlop={4}
              style={styles.footerLinkBtn}
              onPress={() => void openDocsGuide()}
            >
              <Text variant="caption" tone="primary">
                User guide
              </Text>
            </Pressable>
            <Text variant="caption" tone="muted">
              ·
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Privacy policy"
              hitSlop={4}
              style={styles.footerLinkBtn}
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
              accessibilityRole="button"
              accessibilityLabel="Terms of service"
              hitSlop={4}
              style={styles.footerLinkBtn}
              onPress={() => void Linking.openURL('https://fynd.money/terms')}
            >
              <Text variant="caption" tone="primary">
                Terms
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </Animated.View>
  ) : null;

  return (
    <Screen
      title="Hub"
      scroll={false}
      onSwipeRight={!isSearching ? swipePrevTab : undefined}
      contentStyle={styles.screenContent}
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
            placeholder="Search any feature or setting…"
            value={search}
            onChangeText={setSearch}
            accessibilityLabel="Search settings and tools"
            autoCorrect={false}
            returnKeyType="search"
            trailing={
              search ? (
                <Pressable
                  onPress={closeSearch}
                  hitSlop={12}
                  accessibilityRole="button"
                  accessibilityLabel="Clear settings search"
                >
                  <Ionicons name="close-circle" size={18} color={colors.mutedForeground} />
                </Pressable>
              ) : undefined
            }
          />
        </View>
      }
    >
      {isSearching ? (
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: space.lg, paddingBottom: paneBottomPadding }}
        >
          {filteredHubItems.length === 0 && filteredSettings.length === 0 ? (
            <EmptyState
              icon="search-outline"
              title="No matches found"
              body="Try searching for splits, alerts, tax, reports, theme, currency, or backup."
              actionLabel="Clear search"
              onAction={closeSearch}
            />
          ) : (
            <>
              {filteredHubItems.length > 0 ? (
                <View style={styles.resultGroup}>
                  <Text variant="eyebrow" tone="muted" style={styles.resultLabel}>
                    FEATURES
                  </Text>
                  <Card padding={0}>
                    {filteredHubItems.map((item, idx) =>
                      renderHubRow(item, idx, filteredHubItems.length),
                    )}
                  </Card>
                </View>
              ) : null}
              {filteredSettings.length > 0 ? (
                <View style={styles.resultGroup}>
                  <Text variant="eyebrow" tone="muted" style={styles.resultLabel}>
                    SETTINGS
                  </Text>
                  <Card padding={0}>
                    {filteredSettings.map((item, idx) =>
                      renderSettingRow(item, idx, filteredSettings.length),
                    )}
                  </Card>
                </View>
              ) : null}
            </>
          )}
        </ScrollView>
      ) : useHorizontalRail ? (
        <View style={styles.horizontalShell}>
          {attentionBanner}
          <ScrollView
            horizontal
            accessibilityRole="tablist"
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.horizontalRail}
            style={{ flexGrow: 0 }}
          >
            {categories.map((cat) => {
              const selected = cat.id === activeCategory?.id;
              const tone = colors[cat.toneKey];
              const dot = categoryDotColor(cat.id);
              return (
                <Pressable
                  key={cat.id}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${cat.title}, ${cat.count} items`}
                  onPress={() => selectCategory(cat.id)}
                  style={[
                    styles.horizontalPill,
                    {
                      backgroundColor: selected ? alpha(tone, 0.16) : colors.card,
                      borderColor: selected ? alpha(tone, 0.5) : colors.border,
                    },
                  ]}
                >
                  <Ionicons
                    name={selected ? cat.activeIcon : cat.icon}
                    size={16}
                    color={selected ? tone : colors.mutedForeground}
                  />
                  <Text
                    variant="caption"
                    weight={selected ? '700' : '500'}
                    color={selected ? tone : colors.foreground}
                  >
                    {cat.shortLabel}
                  </Text>
                  {dot ? <View style={[styles.statusDot, { backgroundColor: dot }]} /> : null}
                </Pressable>
              );
            })}
          </ScrollView>

          <ScrollView
            ref={paneScrollRef}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: paneBottomPadding }}
            refreshControl={
              <RefreshControl
                refreshing={userRefreshing}
                onRefresh={onRefresh}
                tintColor={colors.primary}
                colors={[colors.primary]}
                progressBackgroundColor={colors.card}
              />
            }
          >
            {paneBody}
          </ScrollView>
        </View>
      ) : (
        <View style={styles.splitOuter}>
          {attentionBanner}
          <View style={styles.splitRow}>
            {/* Left anchored category sidebar rail */}
            <View
              style={[
                styles.railCard,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                },
              ]}
            >
              <ScrollView
                accessibilityRole="tablist"
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingBottom: paneBottomPadding }}
              >
                <View style={styles.railInner}>
                  {activeCategory ? (
                    <RailActiveIndicator
                      index={activeIndex}
                      tone={activeTone}
                      reduceMotion={reduceMotion}
                    />
                  ) : null}
                  {categories.map((cat) => {
                    const selected = cat.id === activeCategory?.id;
                    const tone = colors[cat.toneKey];
                    const dot = categoryDotColor(cat.id);
                    return (
                      <Pressable
                        key={cat.id}
                        accessibilityRole="tab"
                        accessibilityState={{ selected }}
                        accessibilityLabel={`${cat.title}, ${cat.count} items`}
                        onPress={() => selectCategory(cat.id)}
                        style={({ pressed }) => [
                          styles.railItem,
                          { opacity: pressed && !selected ? 0.7 : 1 },
                        ]}
                      >
                        <View style={styles.railIconBox}>
                          <Ionicons
                            name={selected ? cat.activeIcon : cat.icon}
                            size={20}
                            color={selected ? tone : colors.mutedForeground}
                          />
                          {dot ? (
                            <View
                              style={[
                                styles.railDot,
                                { backgroundColor: dot, borderColor: colors.card },
                              ]}
                            />
                          ) : null}
                        </View>
                        <Text
                          variant="caption"
                          weight={selected ? '700' : '500'}
                          numberOfLines={1}
                          color={selected ? tone : colors.mutedForeground}
                          style={styles.railLabel}
                        >
                          {cat.shortLabel}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </ScrollView>
            </View>

            {/* Right scrolling feature pane */}
            <ScrollView
              ref={paneScrollRef}
              style={styles.paneScroll}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: paneBottomPadding }}
              refreshControl={
                <RefreshControl
                  refreshing={userRefreshing}
                  onRefresh={onRefresh}
                  tintColor={colors.primary}
                  colors={[colors.primary]}
                  progressBackgroundColor={colors.card}
                />
              }
            >
              {paneBody}
            </ScrollView>
          </View>
        </View>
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
  screenContent: {
    flex: 1,
    gap: space.md,
  },
  headerExtra: {
    paddingTop: 2,
  },
  avatarBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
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
  splitOuter: {
    flex: 1,
    gap: space.sm,
  },
  splitRow: {
    flex: 1,
    flexDirection: 'row',
    gap: space.sm + 2,
    minHeight: 0,
  },
  railCard: {
    width: RAIL_WIDTH,
    borderRadius: radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
    flexShrink: 0,
  },
  railInner: {
    position: 'relative',
  },
  railIndicatorWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    justifyContent: 'center',
  },
  railIndicatorPill: {
    position: 'absolute',
    top: 5,
    bottom: 5,
    left: 6,
    right: 6,
    borderRadius: radius.md,
  },
  railIndicatorBar: {
    position: 'absolute',
    left: 0,
    top: 16,
    bottom: 16,
    width: 3,
    borderTopRightRadius: 3,
    borderBottomRightRadius: 3,
  },
  railItem: {
    height: RAIL_ITEM_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 4,
  },
  railIconBox: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    width: 28,
    height: 24,
  },
  railDot: {
    position: 'absolute',
    top: -1,
    right: -1,
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1.5,
  },
  railLabel: {
    fontSize: 11,
    lineHeight: 14,
    textAlign: 'center',
  },
  horizontalShell: {
    flex: 1,
    gap: space.sm,
  },
  horizontalRail: {
    gap: space.xs + 2,
    paddingVertical: 2,
  },
  horizontalPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 48,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  paneScroll: {
    flex: 1,
    minWidth: 0,
  },
  paneStack: {
    gap: space.sm + 2,
  },
  categoryHero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm + 2,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  heroIconWrap: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  heroText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  heroTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.xs,
  },
  countPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    flexShrink: 0,
  },
  pagerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    paddingTop: 2,
  },
  pagerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 48,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderWidth: 1,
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
  resultGroup: {
    gap: space.xs + 2,
  },
  resultLabel: {
    paddingHorizontal: space.sm,
    letterSpacing: 0.7,
  },
  footer: {
    alignItems: 'center',
    gap: 6,
    paddingTop: space.xs,
  },
  footerLinks: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  footerLinkBtn: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: space.xs,
  },
});
