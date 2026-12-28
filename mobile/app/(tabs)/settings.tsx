import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  ACCENT_PRESETS,
  EmptyState,
  SwipeDeck,
  Text,
  useTheme,
} from '../../src/design-system';
import { TabScene } from '../../src/design-system/TabScene';
import { alpha, floatingClearance, fontFamily, radius, space } from '../../src/design-system/tokens';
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
import { useSuppressFloatingActions } from '../../src/lib/floatingActions';
import { countEnabledModules, MODULES_META } from '../../src/lib/modulesLayout';
import {
  HUB_SCREENS,
  visibleTabIds,
  type HubGroupId,
  type HubScreenDef,
} from '../../src/lib/navigationLayout';
import { persistentKv } from '../../src/services/persistentKv';
import { useNativeBackHandler } from '../../src/lib/navigationBack';
import {
  ProfileAvatar,
  ProfileAvatarPickerSheet,
  useProfileAvatar,
} from '../../src/components/ProfileAvatar';
import { useTabNavigation } from '../../src/lib/tabNavigation';

type CategoryId = 'everyday' | 'wealth' | 'insights' | 'automation' | 'extras' | 'settings';

interface SettingEntry {
  id: string;
  title: string;
  subtitle: string;
  keywords: string;
  icon: keyof typeof Ionicons.glyphMap;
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
  itemIds?: readonly string[];
}

const RAIL_WIDTH = 72;
const RAIL_ITEM_HEIGHT = 64;
const RAIL_SPRING = { damping: 24, stiffness: 320, mass: 0.65 };
const RAIL_HIDDEN_KEY = 'fynd.hub.railHidden.v1';

const HUB_CATEGORY_DEFS: readonly HubCategoryDef[] = [
  {
    id: 'everyday',
    groupId: 'daily',
    shortLabel: 'Daily',
    title: 'Everyday',
    subtitle: 'Splits, bills, receipts and quick tools',
    icon: 'calendar-outline',
    activeIcon: 'calendar',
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
    itemIds: [
      'aiAgent',
      'capturedQueue',
      'monitoredApps',
      'shareHistory',
      'aiMemories',
      'import',
      'automations',
    ],
  },
  {
    id: 'extras',
    shortLabel: 'More',
    title: 'More tools',
    subtitle: 'Widgets, starter packs and layout',
    icon: 'layers-outline',
    activeIcon: 'layers',
    itemIds: ['widgets', 'guidedSetup', 'trash'],
  },
  {
    id: 'settings',
    shortLabel: 'Settings',
    title: 'Settings',
    subtitle: 'Appearance, lock, sync and backups',
    icon: 'settings-outline',
    activeIcon: 'settings',
  },
];

function NativeRow({
  title,
  subtitle,
  icon,
  highlight = false,
  trailingLabel,
  dotColor,
  showDivider,
  onPress,
}: {
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
  highlight?: boolean;
  trailingLabel?: string;
  dotColor?: string;
  showDivider: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${subtitle}`}
      android_ripple={{ color: alpha(colors.foreground, 0.06) }}
      onPress={() => {
        void selectionHaptic();
        onPress();
      }}
      style={({ pressed }) => [
        styles.rowPressable,
        pressed && { backgroundColor: alpha(colors.foreground, 0.04) },
      ]}
    >
      <View style={styles.rowInner}>
        <View
          style={[
            styles.rowIconWrap,
            {
              backgroundColor: highlight
                ? alpha(colors.primary, 0.14)
                : alpha(colors.foreground, 0.055),
            },
          ]}
        >
          <Ionicons
            name={icon}
            size={18}
            color={highlight ? colors.primary : colors.foreground}
          />
        </View>
        <View style={styles.rowText}>
          <Text
            variant="body"
            weight="600"
            numberOfLines={2}
            style={styles.rowTitle}
          >
            {title}
          </Text>
          <Text variant="caption" tone="muted" numberOfLines={2}>
            {subtitle}
          </Text>
        </View>
        <View style={styles.rowRight}>
          {dotColor ? <View style={[styles.statusDot, { backgroundColor: dotColor }]} /> : null}
          {trailingLabel ? (
            <Text
              variant="caption"
              tone="muted"
              numberOfLines={1}
              style={{ maxWidth: 82 }}
            >
              {trailingLabel}
            </Text>
          ) : null}
          <Ionicons
            name="chevron-forward"
            size={15}
            color={alpha(colors.mutedForeground, 0.65)}
          />
        </View>
      </View>
      {showDivider ? (
        <View
          style={[
            styles.rowDivider,
            { backgroundColor: alpha(colors.foreground, 0.07) },
          ]}
        />
      ) : null}
    </Pressable>
  );
}

function RailActiveIndicator({
  index,
  accentColor,
  reduceMotion,
}: {
  index: number;
  accentColor: string;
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
          { backgroundColor: alpha(accentColor, 0.13) },
        ]}
      />
      <View
        style={[
          styles.railIndicatorBar,
          { backgroundColor: accentColor },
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
    tabLayout,
    enabledModules,
    reduceMotion,
    screenWidth,
    textScale,
  } = useTheme();

  const splitInvites = useSplitInvites(enabledModules.splits && !isLocalMode);
  const inviteCount = splitInvites.data?.length ?? 0;
  const pendingAlerts = captureStatus.pendingCount + captureStatus.proposalCount;

  const [selectedCategory, setSelectedCategory] = useState<CategoryId>(() => {
    const normalized = section?.toLowerCase();
    if (normalized === 'settings') return 'settings';
    if (normalized === 'wealth') return 'wealth';
    if (normalized === 'reports' || normalized === 'insights') return 'insights';
    if (normalized === 'ai' || normalized === 'automation') return 'automation';
    if (normalized === 'more' || normalized === 'extras') return 'extras';
    return 'everyday';
  });
  const [search, setSearch] = useState('');
  const searchInputRef = useRef<TextInput>(null);
  const isSearchingRef = useRef(false);
  isSearchingRef.current = search.trim().length > 0;
  const handleSwipeRight = useCallback(() => {
    if (!isSearchingRef.current) swipePrevTab?.();
  }, [swipePrevTab]);
  const [railHidden, setRailHidden] = useState(false);
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const { avatarId, setAvatarId } = useProfileAvatar();
  const [aiReady, setAiReady] = useState<boolean | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateStatusNote, setUpdateStatusNote] = useState<string | null>(null);
  const [updateDownloaded, setUpdateDownloaded] = useState(false);
  const paneScrollRef = useRef<ScrollView>(null);
  const otaDiag = useMemo(() => getOtaDiagnostics(), []);

  useEffect(() => {
    let alive = true;
    void persistentKv()
      .getItem(RAIL_HIDDEN_KEY)
      .then((val) => {
        if (alive && val === '1') setRailHidden(true);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const toggleRailHidden = useCallback(() => {
    void selectionHaptic();
    setRailHidden((prev) => {
      const next = !prev;
      void persistentKv().setItem(RAIL_HIDDEN_KEY, next ? '1' : '0').catch(() => undefined);
      return next;
    });
  }, []);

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

  const displayName = user?.name?.trim() || (isLocalMode ? 'Offline vault' : 'Your account');
  const displaySubtitle = isLocalMode
    ? 'Stored privately on this device'
    : user?.email?.trim() || 'Cloud synced';
  const initials = displayName
    .split(/\s+/)
    .map((part: string) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase() || 'F';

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
        route: '/settings/appearance',
        value: `${modeLabel} · ${accentLabel}`,
      },
      {
        id: 'preferences',
        title: 'Preferences',
        subtitle: 'Currency, grouping & start screen',
        keywords: 'currency inr usd lakhs millions privacy mask haptics start tab home',
        icon: 'globe-outline',
        route: '/settings/preferences',
        value: privacy ? `${currency} · Hidden` : currency,
      },
      {
        id: 'modules',
        title: 'Modules & layout',
        subtitle: 'Show or hide tabs and features',
        keywords: 'tabs navigation bottom bar modules budgets investments debts splits customize hub',
        icon: 'options-outline',
        route: '/customize-navigation',
        value: `${activeModulesCount}/${MODULES_META.length}`,
      },
      {
        id: 'automation',
        title: 'AI & alert capture',
        subtitle: 'API keys, alert apps & filters',
        keywords: 'ai gemini openai openrouter claude key capture notifications alerts otp',
        icon: 'sparkles-outline',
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
        route: '/settings/notifications',
        value: pushPrefs.enabled ? 'On' : 'Paused',
        statusTone: pushPrefs.enabled ? colors.income : undefined,
      },
      {
        id: 'storage',
        title: 'Receipt storage',
        subtitle: isLocalMode ? 'Stored privately on device' : 'Quota, Drive or Telegram',
        keywords: 'storage drive google telegram quota receipts files backup',
        icon: 'cloud-upload-outline',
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
        route: '/settings/data-backup',
      },
      {
        id: 'billing',
        title: 'Plan & billing',
        subtitle: isLocalMode ? 'Local Mode (always free)' : 'fynd Plus, renewals & cancellation',
        keywords: 'billing subscription plan fynd plus cancel trial google play restore',
        icon: 'card-outline',
        route: '/settings/billing',
        value: isLocalMode ? 'Free' : undefined,
      },
      {
        id: 'account',
        title: 'Account & devices',
        subtitle: isLocalMode ? 'On-device SQLCipher vault' : 'Profile, password & sign-in',
        keywords: 'profile name password timezone google devices sessions sign out',
        icon: 'person-circle-outline',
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
      colors.income,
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

  const visibleTabRoutes = useMemo(
    () => new Set(visibleTabIds(tabLayout).map((id) => `/(tabs)/${id}`)),
    [tabLayout],
  );

  const isAllowedByModules = useCallback(
    (item: HubScreenDef) => {
      if (item.id === 'investments' && !enabledModules.investments) return false;
      if (item.id === 'debts' && !enabledModules.debts) return false;
      if (item.id === 'splits' && !enabledModules.splits) return false;
      if (item.id === 'recurring' && !enabledModules.budgets) return false;
      return true;
    },
    [enabledModules.budgets, enabledModules.debts, enabledModules.investments, enabledModules.splits],
  );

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
                  .filter((item): item is HubScreenDef => {
                    if (!item) return false;
                    if (hubLayout.hiddenScreens.includes(item.id)) return false;
                    if (!isAllowedByModules(item)) return false;
                    // Avoid duplicating tabs already visible in the bottom bar;
                    // when the user hides a tab from the bar, it reappears here automatically.
                    if (item.isTabRoute && visibleTabRoutes.has(item.route)) return false;
                    return true;
                  });
          const count = def.id === 'settings' ? visibleSettings.length + 1 : items.length;
          return { ...def, items, count };
        })
        .filter((cat) => cat.count > 0),
    [
      hubLayout.hiddenGroups,
      hubLayout.hiddenScreens,
      isAllowedByModules,
      screenById,
      visibleSettings.length,
      visibleTabRoutes,
    ],
  );

  const activeIndex = Math.max(
    0,
    categories.findIndex((cat) => cat.id === selectedCategory),
  );
  const activeCategory = categories[activeIndex] ?? categories[0];
  const nextCategory = activeIndex < categories.length - 1 ? categories[activeIndex + 1] : null;

  const selectCategory = useCallback(
    (id: CategoryId) => {
      if (id === activeCategory?.id) return;
      setSelectedCategory(id);
      void selectionHaptic();
      paneScrollRef.current?.scrollTo({ y: 0, animated: false });
    },
    [activeCategory?.id],
  );

  const normalizedQuery = search.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;
  useSuppressFloatingActions(isSearching);
  const forceHorizontalRail = screenWidth < 340 || textScale >= 1.5;
  const useHorizontalRail = forceHorizontalRail || railHidden;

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

  const paneBottomPadding = Math.max(insets.bottom, space.xs + 2) + floatingClearance.tab;
  const sidePadding = screenWidth < 360 ? space.md : space.lg;

  const onRefresh = useCallback(() => {
    void impactHaptic(ImpactFeedbackStyle.Light);
    if (!isLocalMode) void refetchUser();
    void captureStatus.reload();
  }, [captureStatus, isLocalMode, refetchUser]);

  const attentionRow =
    !isSearching && pendingAlerts > 0 ? (
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          void selectionHaptic();
          router.push('/automation');
        }}
        style={[
          styles.attentionPill,
          { backgroundColor: alpha(colors.warning, 0.14) },
        ]}
      >
        <Ionicons name="notifications" size={14} color={colors.warning} />
        <Text variant="caption" weight="600" color={colors.warning} style={{ flex: 1 }}>
          {pendingAlerts} captured {pendingAlerts === 1 ? 'alert' : 'alerts'} ready to review
        </Text>
        <Ionicons name="chevron-forward" size={14} color={colors.warning} />
      </Pressable>
    ) : !isSearching && inviteCount > 0 ? (
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          void selectionHaptic();
          router.push('/splits');
        }}
        style={[
          styles.attentionPill,
          { backgroundColor: alpha(colors.primary, 0.14) },
        ]}
      >
        <Ionicons name="people" size={14} color={colors.primary} />
        <Text variant="caption" weight="600" color={colors.primary} style={{ flex: 1 }}>
          {inviteCount} split {inviteCount === 1 ? 'invite' : 'invites'} waiting
        </Text>
        <Ionicons name="chevron-forward" size={14} color={colors.primary} />
      </Pressable>
    ) : null;

  const paneBody = activeCategory ? (
    <Animated.View
      key={activeCategory.id}
      entering={reduceMotion ? undefined : FadeIn.duration(150)}
      style={styles.paneStack}
    >
      {/* Clean typographic header directly on canvas, zero box borders */}
      <View style={styles.paneHeader}>
        <View style={styles.paneTitleRow}>
          <Text variant="h2" numberOfLines={2} style={styles.paneTitle}>
            {activeCategory.title}
          </Text>
          <Text variant="caption" tone="muted" tabular>
            {activeCategory.count}
          </Text>
        </View>
        <Text variant="caption" tone="muted" numberOfLines={2}>
          {activeCategory.subtitle}
        </Text>
      </View>

      {attentionRow}

      {activeCategory.id === 'settings' ? (
        <View>
          {visibleSettings.map((item, idx) => (
            <NativeRow
              key={item.id}
              title={item.title}
              subtitle={item.subtitle}
              icon={item.icon}
              trailingLabel={item.value}
              dotColor={item.statusTone}
              showDivider={idx < visibleSettings.length}
              onPress={() => router.push(item.route as never)}
            />
          ))}
          <NativeRow
            title={
              updateDownloaded
                ? 'Restart to apply update'
                : checkingUpdate
                  ? 'Checking for updates…'
                  : 'Check for updates'
            }
            subtitle={updateStatusNote ?? `v${otaDiag.appVersion} · ${otaDiag.channel}`}
            icon={updateDownloaded ? 'sparkles-outline' : 'refresh-circle-outline'}
            highlight={updateDownloaded}
            dotColor={updateDownloaded ? colors.income : undefined}
            showDivider={false}
            onPress={() => void handleCheckForUpdates()}
          />
        </View>
      ) : (
        <View>
          {activeCategory.items.map((item, idx) => {
            const badge = getActionableBadge(item);
            const isPrimarySpot = item.id === 'aiAgent' || item.id === 'splits' || item.id === 'insights';
            const showMcpAfter = activeCategory.id === 'automation' && !isLocalMode && idx === activeCategory.items.length - 1;
            return (
              <React.Fragment key={item.id}>
                <NativeRow
                  title={item.title}
                  subtitle={getItemSubtitle(item)}
                  icon={item.icon}
                  highlight={isPrimarySpot || Boolean(badge.dotColor)}
                  trailingLabel={badge.label}
                  dotColor={badge.dotColor}
                  showDivider={idx < activeCategory.items.length - 1 || showMcpAfter}
                  onPress={() => openHubItem(item)}
                />
                {showMcpAfter ? (
                  <NativeRow
                    key="mcp-ai-row"
                    title="Connect AI apps (MCP)"
                    subtitle="Access keys for Claude, ChatGPT & Muse"
                    icon="git-network-outline"
                    showDivider={false}
                    onPress={() => router.push('/connect-ai' as never)}
                  />
                ) : null}
              </React.Fragment>
            );
          })}
        </View>
      )}

      {nextCategory ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Next section: ${nextCategory.title}`}
          onPress={() => selectCategory(nextCategory.id)}
          style={({ pressed }) => [
            styles.nextSectionLink,
            {
              borderTopColor: alpha(colors.foreground, 0.07),
              opacity: pressed ? 0.65 : 1,
            },
          ]}
        >
          <Text variant="caption" tone="muted">
            Up next
          </Text>
          <View style={styles.nextSectionRight}>
            <Text variant="caption" weight="600" color={colors.primary}>
              {nextCategory.shortLabel}
            </Text>
            <Ionicons name="arrow-forward" size={14} color={colors.primary} />
          </View>
        </Pressable>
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
    <View
      style={[
        styles.root,
        {
          backgroundColor: colors.background,
          paddingTop: insets.top,
        },
      ]}
    >
      <SwipeDeck onSwipeRight={handleSwipeRight}>
        {/* Floating 4-corner rounded gradient profile header card */}
        <View
          style={[
            styles.headerZone,
            {
              backgroundColor: colors.card,
              borderColor: alpha(colors.foreground, 0.08),
              marginHorizontal: sidePadding,
            },
          ]}
        >
          <View style={[styles.profileHeader, { paddingHorizontal: space.md }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Change profile icon"
              hitSlop={6}
              onPress={() => {
                void selectionHaptic();
                setAvatarPickerOpen(true);
              }}
              style={({ pressed }) => [pressed && { opacity: 0.78 }]}
            >
              <ProfileAvatar
                avatarId={avatarId}
                initials={initials}
                size={46}
                showEditBadge
                borderColor={colors.card}
              />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Account, profile and security"
              onPress={() => {
                void selectionHaptic();
                router.push('/settings/account');
              }}
              style={({ pressed }) => [styles.profileTapArea, pressed && { opacity: 0.78 }]}
            >
              <View style={styles.profileText}>
                <View style={styles.profileNameRow}>
                  <Text variant="h3" numberOfLines={1} style={styles.profileName}>
                    {displayName}
                  </Text>
                  <View
                    style={[
                      styles.syncTag,
                      {
                        backgroundColor: isLocalMode
                          ? alpha(colors.warning, 0.2)
                          : alpha(colors.primary, 0.2),
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.syncTinyDot,
                        { backgroundColor: isLocalMode ? colors.warning : colors.income },
                      ]}
                    />
                    <Text
                      variant="eyebrow"
                      color={isLocalMode ? colors.warning : colors.primary}
                      style={styles.syncTagText}
                    >
                      {isLocalMode ? 'LOCAL' : 'SYNCED'}
                    </Text>
                  </View>
                </View>
                <Text variant="caption" tone="muted" numberOfLines={1}>
                  {displaySubtitle}
                </Text>
              </View>

              <Ionicons
                name="chevron-forward"
                size={18}
                color={alpha(colors.foreground, 0.65)}
              />
            </Pressable>
          </View>

          {/* Search pill + sidebar toggle tucked neatly inside curved header */}
          <View style={[styles.searchRow, { paddingHorizontal: space.md }]}>
            {!forceHorizontalRail ? (
              <Pressable
                key="hub-rail-toggle"
                accessibilityRole="button"
                accessibilityLabel={isSearching ? 'Clear search' : railHidden ? 'Show sidebar' : 'Hide sidebar'}
                onPress={isSearching ? closeSearch : toggleRailHidden}
                style={({ pressed }) => [
                  styles.railToggleBtn,
                  {
                    backgroundColor: !isSearching && railHidden
                      ? alpha(colors.primary, 0.18)
                      : alpha(colors.background, 0.45),
                    opacity: pressed ? 0.7 : 1,
                  },
                ]}
              >
                <Ionicons
                  name={isSearching ? 'arrow-back-outline' : railHidden ? 'menu-outline' : 'chevron-back-outline'}
                  size={19}
                  color={!isSearching && railHidden ? colors.primary : colors.foreground}
                />
              </Pressable>
            ) : null}
            <View
              key="hub-search-pill"
              style={[
                styles.searchPill,
                { backgroundColor: alpha(colors.background, 0.48) },
              ]}
            >
              <Ionicons name="search" size={17} color={colors.mutedForeground} />
              <TextInput
                ref={searchInputRef}
                key="hub-search-input"
                value={search}
                onChangeText={setSearch}
                placeholder="Search features & settings"
                placeholderTextColor={colors.mutedForeground}
                accessibilityLabel="Search settings and tools"
                autoCorrect={false}
                blurOnSubmit={false}
                returnKeyType="search"
                style={[
                  styles.searchInput,
                  { color: colors.foreground },
                ]}
              />
              {search ? (
                <Pressable
                  onPress={closeSearch}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Clear settings search"
                >
                  <Ionicons name="close-circle" size={18} color={colors.mutedForeground} />
                </Pressable>
              ) : null}
            </View>
          </View>
        </View>

        {isSearching ? (
          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingHorizontal: sidePadding,
              paddingTop: space.md,
              paddingBottom: paneBottomPadding,
              gap: space.lg,
            }}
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
                  <View>
                    <Text variant="eyebrow" tone="muted" style={styles.resultLabel}>
                      FEATURES
                    </Text>
                    {filteredHubItems.map((item, idx) => (
                      <NativeRow
                        key={item.id}
                        title={item.title}
                        subtitle={getItemSubtitle(item)}
                        icon={item.icon}
                        trailingLabel={
                          item.isTabRoute && visibleTabRoutes.has(item.route) ? 'On bar' : undefined
                        }
                        showDivider={idx < filteredHubItems.length - 1}
                        onPress={() => openHubItem(item)}
                      />
                    ))}
                  </View>
                ) : null}
                {filteredSettings.length > 0 ? (
                  <View>
                    <Text variant="eyebrow" tone="muted" style={styles.resultLabel}>
                      SETTINGS
                    </Text>
                    {filteredSettings.map((item, idx) => (
                      <NativeRow
                        key={item.id}
                        title={item.title}
                        subtitle={item.subtitle}
                        icon={item.icon}
                        trailingLabel={item.value}
                        dotColor={item.statusTone}
                        showDivider={idx < filteredSettings.length - 1}
                        onPress={() => router.push(item.route as never)}
                      />
                    ))}
                  </View>
                ) : null}
              </>
            )}
          </ScrollView>
        ) : useHorizontalRail ? (
          <View style={styles.horizontalShell}>
            <ScrollView
              horizontal
              accessibilityRole="tablist"
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[
                styles.horizontalRail,
                { paddingHorizontal: sidePadding },
              ]}
              style={{ flexGrow: 0 }}
            >
              {categories.map((cat) => {
                const selected = cat.id === activeCategory?.id;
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
                        backgroundColor: selected
                          ? alpha(colors.primary, 0.14)
                          : alpha(colors.foreground, 0.055),
                      },
                    ]}
                  >
                    <Ionicons
                      name={selected ? cat.activeIcon : cat.icon}
                      size={16}
                      color={selected ? colors.primary : colors.mutedForeground}
                    />
                    <Text
                      variant="caption"
                      weight={selected ? '700' : '500'}
                      color={selected ? colors.primary : colors.foreground}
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
              contentContainerStyle={{
                paddingHorizontal: sidePadding,
                paddingTop: space.xs,
                paddingBottom: paneBottomPadding,
              }}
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
          <View style={styles.splitRow}>
            {/* Flush edge-integrated sidebar rail, no boxed border */}
            <View
              style={[
                styles.railColumn,
                {
                  backgroundColor: alpha(colors.foreground, 0.025),
                  borderRightColor: alpha(colors.foreground, 0.08),
                },
              ]}
            >
              <ScrollView
                accessibilityRole="tablist"
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{
                  paddingTop: space.xs,
                  paddingBottom: paneBottomPadding,
                }}
              >
                <View style={styles.railInner}>
                  {activeCategory ? (
                    <RailActiveIndicator
                      index={activeIndex}
                      accentColor={colors.primary}
                      reduceMotion={reduceMotion}
                    />
                  ) : null}
                  {categories.map((cat) => {
                    const selected = cat.id === activeCategory?.id;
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
                          { opacity: pressed && !selected ? 0.65 : 1 },
                        ]}
                      >
                        <View style={styles.railIconBox}>
                          <Ionicons
                            name={selected ? cat.activeIcon : cat.icon}
                            size={20}
                            color={selected ? colors.primary : colors.mutedForeground}
                          />
                          {dot ? (
                            <View
                              style={[
                                styles.railDot,
                                { backgroundColor: dot, borderColor: colors.background },
                              ]}
                            />
                          ) : null}
                        </View>
                        <Text
                          variant="caption"
                          weight={selected ? '700' : '500'}
                          numberOfLines={1}
                          color={selected ? colors.primary : colors.mutedForeground}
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

            {/* Open borderless native list pane */}
            <ScrollView
              ref={paneScrollRef}
              style={styles.paneScroll}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{
                paddingTop: space.md,
                paddingBottom: paneBottomPadding,
              }}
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
        )}
      </SwipeDeck>

      <ProfileAvatarPickerSheet
        visible={avatarPickerOpen}
        selectedId={avatarId}
        initials={initials}
        onSelect={setAvatarId}
        onClose={() => setAvatarPickerOpen(false)}
      />
    </View>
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
  root: {
    flex: 1,
  },
  headerZone: {
    overflow: 'hidden',
    borderRadius: radius.xl,
    borderCurve: 'continuous',
    borderWidth: 1,
    marginTop: space.xs,
    marginBottom: space.xs,
  },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingTop: space.sm + 2,
    paddingBottom: space.sm + 2,
    minHeight: 62,
  },
  profileTapArea: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  profileText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  profileNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
  },
  profileName: {
    flexShrink: 1,
    fontFamily: fontFamily.bold,
  },
  syncTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  syncTinyDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  syncTagText: {
    fontSize: 9.5,
    letterSpacing: 0.4,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
    paddingBottom: space.md,
  },
  railToggleBtn: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  searchPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    height: 48,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
  },
  searchInput: {
    flex: 1,
    fontFamily: fontFamily.regular,
    fontSize: 14,
    paddingVertical: 0,
  },
  splitRow: {
    flex: 1,
    flexDirection: 'row',
    minHeight: 0,
  },
  railColumn: {
    width: RAIL_WIDTH,
    borderRightWidth: StyleSheet.hairlineWidth,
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
    top: 4,
    bottom: 4,
    left: 6,
    right: 6,
    borderRadius: radius.md,
  },
  railIndicatorBar: {
    position: 'absolute',
    left: 0,
    top: 15,
    bottom: 15,
    width: 3,
    borderTopRightRadius: 3,
    borderBottomRightRadius: 3,
  },
  railItem: {
    height: RAIL_ITEM_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 2,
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
    fontSize: 10.5,
    lineHeight: 13,
    textAlign: 'center',
  },
  horizontalShell: {
    flex: 1,
    gap: space.xs,
    paddingTop: space.sm,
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
  },
  paneScroll: {
    flex: 1,
    minWidth: 0,
  },
  paneStack: {
    gap: space.xs,
  },
  paneHeader: {
    paddingHorizontal: space.md,
    paddingBottom: space.sm,
    gap: 2,
  },
  paneTitleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  paneTitle: {
    flexShrink: 1,
    fontFamily: fontFamily.bold,
  },
  attentionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
    marginHorizontal: space.md,
    marginBottom: space.xs,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.md,
  },
  rowPressable: {
    paddingLeft: space.md,
    paddingRight: space.md,
  },
  rowInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: 12,
    minHeight: 56,
  },
  rowIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  rowTitle: {
    fontSize: 15,
    lineHeight: 20,
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 34 + space.md,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  resultLabel: {
    paddingBottom: space.xs,
    letterSpacing: 0.7,
  },
  nextSectionLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: space.md,
    marginTop: space.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  nextSectionRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  footer: {
    alignItems: 'center',
    gap: 4,
    paddingTop: space.md,
    paddingHorizontal: space.md,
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
