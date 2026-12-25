import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import {
  ACCENT_PRESETS,
  Card,
  Chip,
  EmptyState,
  IconButton,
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
  HUB_GROUP_META,
  HUB_SCREENS,
  type HubGroupId,
  type HubScreenDef,
} from '../../src/lib/navigationLayout';
import { useNativeBackHandler } from '../../src/lib/navigationBack';
import { useTabNavigation } from '../../src/lib/tabNavigation';

type HubSection = 'TOOLS' | 'SETTINGS';
type SettingGroupId = 'display' | 'intelligence' | 'data' | 'account';
type CategoryFilter = 'ALL' | HubGroupId;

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

const GROUP_LABELS: Record<SettingGroupId, string> = {
  display: 'Display & layout',
  intelligence: 'AI, alerts & security',
  data: 'Data & storage',
  account: 'Account',
};

const SHORT_GROUP_LABELS: Record<HubGroupId, string> = {
  shared: 'Shared',
  daily: 'Daily',
  wealth: 'Wealth',
  insights: 'Insights',
  automation: 'AI & Auto',
};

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
          style={{ color: colors.mutedForeground, maxWidth: 112 }}
        >
          {label}
        </Text>
      ) : null}
    </View>
  );
}

function GroupLabel({ title, hint, count }: { title: string; hint?: string; count?: number }) {
  return (
    <View style={styles.groupHeaderRow}>
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <Text variant="eyebrow" tone="muted" style={styles.groupLabel}>
          {title.toUpperCase()}
        </Text>
        {hint ? (
          <Text variant="caption" tone="muted" numberOfLines={1} style={styles.groupHint}>
            {hint}
          </Text>
        ) : null}
      </View>
      {typeof count === 'number' ? (
        <Text variant="caption" tone="muted" style={styles.groupCount}>
          {count}
        </Text>
      ) : null}
    </View>
  );
}

function AnimatedGroup({
  index,
  reduceMotion,
  children,
}: {
  index: number;
  reduceMotion: boolean;
  children: React.ReactNode;
}) {
  if (reduceMotion) {
    return <View style={styles.groupBlock}>{children}</View>;
  }
  return (
    <Animated.View
      entering={FadeInDown.duration(230).delay(Math.min(index, 5) * 35).easing(EASE_OUT)}
      style={styles.groupBlock}
    >
      {children}
    </Animated.View>
  );
}

function SpotlightCard({
  title,
  subtitle,
  icon,
  tone,
  badge,
  badgeTone,
  fullWidth,
  onPress,
}: {
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
  tone: string;
  badge?: string;
  badgeTone?: string;
  fullWidth?: boolean;
  onPress: () => void;
}) {
  const { colors, dark, shadow, reduceMotion } = useTheme();
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Animated.View style={[fullWidth ? styles.spotlightFull : styles.spotlightHalf, animatedStyle]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${subtitle}`}
        unstable_pressDelay={0}
        pressRetentionOffset={6}
        android_ripple={{ color: alpha(tone, 0.14) }}
        onPressIn={() => {
          if (!reduceMotion) scale.value = withSpring(0.96, motion.pressSpring);
        }}
        onPressOut={() => {
          if (!reduceMotion) scale.value = withSpring(1, motion.pressSpring);
        }}
        onPress={() => {
          void selectionHaptic();
          onPress();
        }}
        style={[
          styles.spotlightCard,
          {
            backgroundColor: colors.card,
            borderColor: alpha(tone, dark ? 0.34 : 0.24),
          },
          shadow(1),
        ]}
      >
        <LinearGradient
          colors={[alpha(tone, dark ? 0.22 : 0.12), alpha(tone, dark ? 0.04 : 0.02)]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <View style={styles.spotlightTop}>
          <View style={[styles.spotlightIcon, { backgroundColor: alpha(tone, dark ? 0.26 : 0.16) }]}>
            <Ionicons name={icon} size={20} color={tone} />
          </View>
          {badge ? (
            <View
              style={[
                styles.liveBadge,
                {
                  backgroundColor: alpha(badgeTone ?? tone, dark ? 0.24 : 0.14),
                  borderColor: alpha(badgeTone ?? tone, dark ? 0.42 : 0.28),
                },
              ]}
            >
              <View style={[styles.liveDot, { backgroundColor: badgeTone ?? tone }]} />
              <Text
                variant="caption"
                weight="600"
                numberOfLines={1}
                color={badgeTone ?? tone}
                style={styles.liveBadgeText}
              >
                {badge}
              </Text>
            </View>
          ) : (
            <Ionicons name="arrow-forward" size={16} color={colors.mutedForeground} />
          )}
        </View>
        <View style={{ gap: 2 }}>
          <Text variant="label" weight="700" numberOfLines={1}>
            {title}
          </Text>
          <Text variant="caption" tone="muted" numberOfLines={2}>
            {subtitle}
          </Text>
        </View>
      </Pressable>
    </Animated.View>
  );
}

function FeatureBentoCard({
  item,
  subtitle,
  tone,
  badge,
  badgeTone,
  singleColumn,
  onPress,
}: {
  item: HubScreenDef;
  subtitle: string;
  tone: string;
  badge?: string;
  badgeTone?: string;
  singleColumn?: boolean;
  onPress: () => void;
}) {
  const { colors, dark, shadow, reduceMotion } = useTheme();
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  if (singleColumn) {
    return (
      <Animated.View style={animatedStyle}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={item.title}
          unstable_pressDelay={0}
          android_ripple={{ color: alpha(tone, 0.12) }}
          onPressIn={() => {
            if (!reduceMotion) scale.value = withSpring(0.97, motion.pressSpring);
          }}
          onPressOut={() => {
            if (!reduceMotion) scale.value = withSpring(1, motion.pressSpring);
          }}
          onPress={() => {
            void selectionHaptic();
            onPress();
          }}
          style={[
            styles.featureRowCard,
            {
              backgroundColor: colors.card,
              borderColor: alpha(colors.foreground, dark ? 0.09 : 0.06),
            },
            shadow(1),
          ]}
        >
          <View style={[styles.featureIcon, { backgroundColor: alpha(tone, 0.14) }]}>
            <Ionicons name={item.icon} size={19} color={tone} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <View style={styles.featureTitleRow}>
              <Text variant="label" weight="600" numberOfLines={1} style={{ flexShrink: 1 }}>
                {item.title}
              </Text>
              {badge ? (
                <View
                  style={[
                    styles.miniBadge,
                    { backgroundColor: alpha(badgeTone ?? tone, dark ? 0.22 : 0.12) },
                  ]}
                >
                  <Text
                    variant="caption"
                    weight="600"
                    color={badgeTone ?? tone}
                    numberOfLines={1}
                    style={styles.miniBadgeText}
                  >
                    {badge}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text variant="caption" tone="muted" numberOfLines={2}>
              {subtitle}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
        </Pressable>
      </Animated.View>
    );
  }

  return (
    <Animated.View style={[styles.bentoCell, animatedStyle]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={item.title}
        unstable_pressDelay={0}
        pressRetentionOffset={4}
        android_ripple={{ color: alpha(tone, 0.12) }}
        onPressIn={() => {
          if (!reduceMotion) scale.value = withSpring(0.955, motion.pressSpring);
        }}
        onPressOut={() => {
          if (!reduceMotion) scale.value = withSpring(1, motion.pressSpring);
        }}
        onPress={() => {
          void selectionHaptic();
          onPress();
        }}
        style={[
          styles.bentoCard,
          {
            backgroundColor: colors.card,
            borderColor: alpha(colors.foreground, dark ? 0.09 : 0.06),
          },
          shadow(1),
        ]}
      >
        <View style={styles.bentoTop}>
          <View style={[styles.featureIcon, { backgroundColor: alpha(tone, 0.14) }]}>
            <Ionicons name={item.icon} size={19} color={tone} />
          </View>
          {badge ? (
            <View
              style={[
                styles.miniBadge,
                { backgroundColor: alpha(badgeTone ?? tone, dark ? 0.22 : 0.12) },
              ]}
            >
              <Text
                variant="caption"
                weight="600"
                color={badgeTone ?? tone}
                numberOfLines={1}
                style={styles.miniBadgeText}
              >
                {badge}
              </Text>
            </View>
          ) : null}
        </View>
        <View style={{ gap: 2 }}>
          <Text variant="label" weight="600" numberOfLines={2}>
            {item.title}
          </Text>
          <Text variant="caption" tone="muted" numberOfLines={2} style={styles.bentoSub}>
            {subtitle}
          </Text>
        </View>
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
    dark,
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

  const [tab, setTab] = useState<HubSection>(() =>
    section?.toLowerCase() === 'settings' ? 'SETTINGS' : 'TOOLS',
  );
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('ALL');
  const [tabDir, setTabDir] = useState<'next' | 'prev' | 'none'>('none');
  const [search, setSearch] = useState('');
  const [aiReady, setAiReady] = useState<boolean | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateStatusNote, setUpdateStatusNote] = useState<string | null>(null);
  const [updateDownloaded, setUpdateDownloaded] = useState(false);
  const otaDiag = useMemo(() => getOtaDiagnostics(), []);
  const hasInteractedTab = useRef(false);

  useEffect(() => {
    const normalized = section?.toLowerCase();
    if (normalized === 'settings') setTab('SETTINGS');
    else if (normalized === 'tools' || normalized === 'explore') setTab('TOOLS');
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

  const switchSection = useCallback((next: HubSection) => {
    setTab((current) => {
      if (next === current) return current;
      hasInteractedTab.current = true;
      setTabDir(next === 'SETTINGS' ? 'next' : 'prev');
      return next;
    });
  }, []);

  useNativeBackHandler(
    Boolean(search.trim()) || categoryFilter !== 'ALL' || tab === 'SETTINGS',
    () => {
      if (search.trim()) {
        closeSearch();
        return true;
      }
      if (tab === 'TOOLS' && categoryFilter !== 'ALL') {
        setCategoryFilter('ALL');
        return true;
      }
      if (tab === 'SETTINGS') {
        switchSection('TOOLS');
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

  const singleColumn = screenWidth < 340 || textScale >= 1.45;

  const settingEntries = useMemo<SettingEntry[]>(
    () => [
      {
        id: 'appearance',
        group: 'display',
        title: 'Appearance',
        subtitle: 'Theme, accent, font & density',
        keywords: 'theme dark light amoled color copper font text size density animations',
        icon: 'color-palette-outline',
        iconTone: colors.primary,
        route: '/settings/appearance',
        value: `${modeLabel} · ${accentLabel}`,
      },
      {
        id: 'preferences',
        group: 'display',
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
        group: 'display',
        title: 'Navigation & modules',
        subtitle: 'Tabs, active features & Home layout',
        keywords: 'tabs navigation bottom bar modules budgets investments debts splits customize',
        icon: 'apps-outline',
        iconTone: colors.investments,
        route: '/customize-navigation',
        value: `${activeModulesCount}/${MODULES_META.length}`,
      },
      {
        id: 'automation',
        group: 'intelligence',
        title: 'AI & alert capture',
        subtitle: 'Provider keys, alert apps & safety rules',
        keywords: 'ai gemini openai openrouter claude key capture notifications alerts otp',
        icon: 'sparkles-outline',
        iconTone: colors.equity,
        route: '/automation/settings',
        value: aiReady === null ? undefined : aiReady ? 'Ready' : 'Set up',
        statusTone: aiReady === null ? undefined : aiReady ? colors.income : colors.warning,
      },
      {
        id: 'notifications',
        group: 'intelligence',
        title: 'Alerts & app lock',
        subtitle: 'Biometrics, daily nudge & push alerts',
        keywords: 'biometric fingerprint face unlock push notifications reminder lock',
        icon: 'lock-closed-outline',
        iconTone: colors.warning,
        route: '/settings/notifications',
        value: pushPrefs.enabled ? 'On' : 'Paused',
        statusTone: pushPrefs.enabled ? colors.income : undefined,
      },
      {
        id: 'mcp',
        group: 'intelligence',
        title: 'Connect AI apps',
        subtitle: 'Access keys & activity for external AI tools',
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
        subtitle: isLocalMode ? 'Stored locally on device' : 'Quota, Google Drive or Telegram',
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
        id: 'onboarding-ledger',
        group: 'data',
        title: 'Guided ledger setup',
        subtitle: 'Starter packs & spreadsheet imports',
        keywords: 'onboarding starter template packs csv excel import ledgers',
        icon: 'compass-outline',
        iconTone: colors.income,
        route: '/onboarding-ledger?fromSettings=1',
      },
      {
        id: 'data-backup',
        group: 'data',
        title: 'Backups & reset',
        subtitle: isLocalMode ? 'Export JSON or wipe device data' : 'Export JSON, reset or delete account',
        keywords: 'export import json backup reset wipe delete account',
        icon: 'server-outline',
        iconTone: colors.expense,
        route: '/settings/data-backup',
      },
      {
        id: 'account',
        group: 'account',
        title: 'Account & devices',
        subtitle: isLocalMode ? 'On-device SQLCipher vault' : 'Profile, password & timezone',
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

  const totalVisibleTools = useMemo(
    () => visibleHubGroups.reduce((sum, g) => sum + g.items.length, 0),
    [visibleHubGroups],
  );

  const displayedHubGroups = useMemo(
    () =>
      categoryFilter === 'ALL'
        ? visibleHubGroups
        : visibleHubGroups.filter((g) => g.groupId === categoryFilter),
    [categoryFilter, visibleHubGroups],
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
        item.subtitle.toLowerCase().includes(normalizedQuery) ||
        (item.keywords ?? '').toLowerCase().includes(normalizedQuery),
    );
  }, [isSearching, normalizedQuery]);

  const groupedSettings = useMemo(() => {
    const order: SettingGroupId[] = ['display', 'intelligence', 'data', 'account'];
    return order
      .map((groupId) => ({
        groupId,
        label: GROUP_LABELS[groupId],
        items: filteredSettings.filter((item) => item.group === groupId),
      }))
      .filter((group) => group.items.length > 0);
  }, [filteredSettings]);

  const getItemBadge = useCallback(
    (item: HubScreenDef): { label?: string; tone?: string } => {
      if (item.id === 'capturedQueue' && pendingAlerts > 0) {
        return { label: `${pendingAlerts}`, tone: colors.warning };
      }
      if (item.id === 'splits' && inviteCount > 0) {
        return { label: `${inviteCount} new`, tone: colors.primary };
      }
      if (item.id === 'monitoredApps' && captureStatus.appCount > 0) {
        return { label: `${captureStatus.appCount} on`, tone: colors.income };
      }
      if (item.id === 'aiAgent' && aiReady !== null) {
        return {
          label: aiReady ? 'Ready' : 'Setup',
          tone: aiReady ? colors.income : colors.warning,
        };
      }
      if (isLocalMode && item.serverOnlyNote) {
        return { label: 'Server', tone: colors.mutedForeground };
      }
      if (item.id === 'investments' && !enabledModules.investments) {
        return { label: 'Off', tone: colors.mutedForeground };
      }
      if (item.id === 'debts' && !enabledModules.debts) {
        return { label: 'Off', tone: colors.mutedForeground };
      }
      if (item.id === 'splits' && !enabledModules.splits) {
        return { label: 'Off', tone: colors.mutedForeground };
      }
      return {};
    },
    [
      aiReady,
      captureStatus.appCount,
      colors.income,
      colors.mutedForeground,
      colors.primary,
      colors.warning,
      enabledModules.debts,
      enabledModules.investments,
      enabledModules.splits,
      inviteCount,
      isLocalMode,
      pendingAlerts,
    ],
  );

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
      icon={item.icon}
      iconTone={item.iconTone}
      trailing={<SettingValue label={item.value} dotColor={item.statusTone} />}
      chevron
      divider={idx < total - 1}
      onPress={() => router.push(item.route as never)}
    />
  );

  return (
    <Screen
      title={tab === 'TOOLS' ? 'Hub' : 'Settings'}
      subtitle={
        tab === 'TOOLS'
          ? `${totalVisibleTools} free features across ${visibleHubGroups.length} areas`
          : undefined
      }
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
        <View style={styles.headerActions}>
          <IconButton
            icon="options-outline"
            label="Customize navigation"
            onPress={() => router.push('/customize-navigation')}
          />
          {tab === 'TOOLS' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Account, profile and security"
              onPress={() => router.push('/settings/account')}
              hitSlop={6}
              style={[
                styles.miniAvatar,
                {
                  backgroundColor: colors.primarySoft,
                  borderColor: alpha(colors.primary, 0.3),
                },
              ]}
            >
              <Text variant="caption" weight="700" tone="primary">
                {initials}
              </Text>
              <View
                style={[
                  styles.miniAvatarDot,
                  {
                    backgroundColor: isLocalMode ? colors.warning : colors.income,
                    borderColor: colors.background,
                  },
                ]}
              />
            </Pressable>
          ) : null}
        </View>
      }
      headerExtra={
        <View style={{ gap: space.sm + 2, paddingTop: 2 }}>
          {tab === 'SETTINGS' && !isSearching ? (
            <Card
              padding={space.md}
              onPress={() => router.push('/settings/account')}
              accessibilityLabel="Account, profile and security"
              style={{
                borderColor: alpha(colors.primary, dark ? 0.18 : 0.12),
                overflow: 'hidden',
              }}
            >
              <LinearGradient
                colors={[alpha(colors.primary, dark ? 0.14 : 0.08), 'transparent']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
              />
              <View style={styles.profileRow}>
                <View style={styles.avatarWrap}>
                  <View
                    style={[
                      styles.avatar,
                      {
                        backgroundColor: colors.primarySoft,
                        borderColor: alpha(colors.primary, 0.28),
                        borderWidth: 1,
                      },
                    ]}
                  >
                    <Text variant="label" weight="700" tone="primary">
                      {initials}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.avatarDot,
                      {
                        backgroundColor: isLocalMode ? colors.warning : colors.income,
                        borderColor: colors.card,
                      },
                    ]}
                  />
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
          ) : null}

          <TextField
            icon="search"
            placeholder="Search features, tools or settings…"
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
            <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(160)} style={{ gap: space.sm }}>
              <SegmentedControl<HubSection>
                variant="segmented"
                dense
                value={tab}
                onChange={switchSection}
                accessibilityLabel="Explore or Settings"
                options={[
                  { value: 'TOOLS', label: 'Explore', icon: 'grid-outline', count: totalVisibleTools },
                  { value: 'SETTINGS', label: 'Settings', icon: 'settings-outline' },
                ]}
              />

              {/* Persistent anchor rail (Airbnb 1382587954): search + switcher + category pills
                  stay fixed while only the feature cards below morph on switch. */}
              {tab === 'TOOLS' ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  accessibilityRole="tablist"
                  accessibilityLabel="Feature categories"
                  contentContainerStyle={styles.filterChipsRow}
                >
                  <Chip
                    label={`All · ${totalVisibleTools}`}
                    selected={categoryFilter === 'ALL'}
                    compact
                    onPress={() => setCategoryFilter('ALL')}
                  />
                  {visibleHubGroups.map(({ groupId, items }) => (
                    <Chip
                      key={groupId}
                      label={`${SHORT_GROUP_LABELS[groupId]} · ${items.length}`}
                      selected={categoryFilter === groupId}
                      compact
                      onPress={() => setCategoryFilter(groupId)}
                    />
                  ))}
                </ScrollView>
              ) : null}
            </Animated.View>
          ) : null}
        </View>
      }
    >
      {isSearching ? (
        filteredHubItems.length === 0 && filteredSettings.length === 0 ? (
          <EmptyState
            icon="search-outline"
            title="No matches found"
            body="Try searching for splits, alerts, tax, reports, MCP, theme, currency, or backup."
            actionLabel="Clear search"
            onAction={closeSearch}
          />
        ) : (
          <View style={styles.sectionStack}>
            {filteredHubItems.length > 0 ? (
              <View style={styles.groupBlock}>
                <GroupLabel title="Features & tools" count={filteredHubItems.length} />
                <Card padding={0}>
                  {filteredHubItems.map((item, idx) => {
                    const badge = getItemBadge(item);
                    return (
                      <ListItem
                        key={item.id}
                        title={item.title}
                        subtitle={getItemSubtitle(item)}
                        icon={item.icon}
                        iconTone={colors[item.toneKey]}
                        trailing={<SettingValue label={badge.label} dotColor={badge.tone} />}
                        chevron
                        divider={idx < filteredHubItems.length - 1}
                        onPress={() => openHubItem(item)}
                      />
                    );
                  })}
                </Card>
              </View>
            ) : null}
            {filteredSettings.length > 0 ? (
              <View style={styles.groupBlock}>
                <GroupLabel title="Settings" count={filteredSettings.length} />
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
          {/* Revolut 1327194006 + Airbnb 1382587954: swap only the body below the anchored
              search + switcher + pill rail; zero lateral/vertical travel under reduced motion. */}
          <Animated.View
            key={categoryFilter}
            entering={
              reduceMotion
                ? undefined
                : FadeInDown.duration(190).easing(EASE_OUT)
            }
            exiting={reduceMotion ? undefined : FadeOut.duration(110)}
            style={styles.sectionStack}
          >
            {categoryFilter === 'ALL' ? (
              <AnimatedGroup index={0} reduceMotion={reduceMotion}>
                <View style={singleColumn ? styles.spotlightStack : styles.spotlightRow}>
                  <SpotlightCard
                    title="fynd.money AI"
                    subtitle="Chat, scan receipts & log entries instantly"
                    icon="sparkles-outline"
                    tone={colors.equity}
                    badge={aiReady === null ? undefined : aiReady ? 'Ready' : 'Set up'}
                    badgeTone={aiReady === null ? undefined : aiReady ? colors.income : colors.warning}
                    fullWidth={singleColumn}
                    onPress={() => router.push('/ai-agent')}
                  />
                  <SpotlightCard
                    title="Alert Capture"
                    subtitle={
                      pendingAlerts > 0
                        ? `${pendingAlerts} alert${pendingAlerts === 1 ? '' : 's'} ready to review`
                        : captureStatus.appCount > 0
                          ? `Watching ${captureStatus.appCount} app${captureStatus.appCount === 1 ? '' : 's'}`
                          : 'Auto-capture UPI & bank alerts'
                    }
                    icon="notifications-outline"
                    tone={colors.warning}
                    badge={
                      pendingAlerts > 0
                        ? `${pendingAlerts} queued`
                        : captureStatus.enabled
                          ? 'Live'
                          : 'Setup'
                    }
                    badgeTone={
                      pendingAlerts > 0
                        ? colors.warning
                        : captureStatus.enabled
                          ? colors.income
                          : colors.primary
                    }
                    fullWidth={singleColumn}
                    onPress={() => router.push('/automation')}
                  />
                </View>
              </AnimatedGroup>
            ) : null}

            {displayedHubGroups.map(({ groupId, meta, items }, groupIndex) => (
              <AnimatedGroup
                key={groupId}
                index={categoryFilter === 'ALL' ? groupIndex + 1 : groupIndex}
                reduceMotion={reduceMotion}
              >
                <GroupLabel title={meta.title} hint={meta.hint} count={items.length} />
                <View style={singleColumn ? styles.singleColGrid : styles.bentoGrid}>
                  {items.map((item) => {
                    const badge = getItemBadge(item);
                    return (
                      <FeatureBentoCard
                        key={item.id}
                        item={item}
                        subtitle={getItemSubtitle(item)}
                        tone={colors[item.toneKey]}
                        badge={badge.label}
                        badgeTone={badge.tone}
                        singleColumn={singleColumn}
                        onPress={() => openHubItem(item)}
                      />
                    );
                  })}
                </View>
              </AnimatedGroup>
            ))}

            {categoryFilter === 'ALL' ? (
              <AnimatedGroup index={displayedHubGroups.length + 1} reduceMotion={reduceMotion}>
                <Card padding={0}>
                  <ListItem
                    title="Customize Hub & tabs"
                    subtitle="Reorder groups, toggle modules or pin bottom tabs"
                    icon="options-outline"
                    iconTone={colors.primary}
                    chevron
                    divider
                    onPress={() => router.push('/customize-navigation')}
                  />
                  <ListItem
                    title="User guide & docs"
                    subtitle="Simple guides for splits, budgets, alerts & AI"
                    icon="book-outline"
                    iconTone={colors.info}
                    chevron
                    divider
                    onPress={() => void openDocsGuide()}
                  />
                  <ListItem
                    title="App settings"
                    subtitle="Theme, AI keys, security, storage & backups"
                    icon="settings-outline"
                    iconTone={colors.mutedForeground}
                    chevron
                    onPress={() => switchSection('SETTINGS')}
                  />
                </Card>
              </AnimatedGroup>
            ) : null}
          </Animated.View>
        </SubTabScene>
      ) : (
        <SubTabScene tabKey="SETTINGS" direction={tabDir} style={styles.sectionStack}>
          {groupedSettings.map((group, groupIndex) => (
            <AnimatedGroup key={group.groupId} index={groupIndex} reduceMotion={reduceMotion}>
              <GroupLabel title={group.label} />
              <Card padding={0}>
                {group.items.map((item, idx) =>
                  renderSettingRow(item, idx, group.items.length),
                )}
              </Card>
            </AnimatedGroup>
          ))}

          <AnimatedGroup index={groupedSettings.length} reduceMotion={reduceMotion}>
            <GroupLabel title="App & updates" />
            <Card padding={0}>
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
                  `Runtime ${otaDiag.runtimeVersion} · ${otaDiag.channel}${otaDiag.shortUpdateId && !otaDiag.isEmbeddedLaunch ? ` · ${otaDiag.shortUpdateId}` : ''}`
                }
                icon={updateDownloaded ? 'sparkles-outline' : 'refresh-circle-outline'}
                iconTone={updateDownloaded ? colors.income : colors.primary}
                meta={`v${otaDiag.appVersion}`}
                chevron
                onPress={() => void handleCheckForUpdates()}
              />
            </Card>
          </AnimatedGroup>

          <View style={styles.footer}>
            <Text variant="caption" tone="muted">
              fynd.money {formatOtaStatusLabel(otaDiag)} · {isLocalMode ? 'Encrypted SQLCipher vault' : 'Cloud synced'}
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
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  miniAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  miniAvatarDot: {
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
  avatarWrap: {
    position: 'relative',
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarDot: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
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
  spotlightRow: {
    flexDirection: 'row',
    gap: space.sm,
  },
  spotlightStack: {
    gap: space.sm,
  },
  spotlightHalf: {
    flex: 1,
    minWidth: 0,
  },
  spotlightFull: {
    width: '100%',
  },
  spotlightCard: {
    borderRadius: radius.xl,
    borderCurve: 'continuous',
    borderWidth: 1,
    padding: space.md,
    minHeight: 118,
    justifyContent: 'space-between',
    gap: space.md,
    overflow: 'hidden',
  },
  spotlightTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.xs,
  },
  spotlightIcon: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: 88,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  liveBadgeText: {
    fontSize: 10.5,
    lineHeight: 13,
  },
  filterChipsRow: {
    gap: space.xs + 2,
    paddingRight: space.md,
  },
  bentoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
  },
  bentoCell: {
    width: '48.6%',
    flexGrow: 1,
    minWidth: 146,
  },
  bentoCard: {
    flex: 1,
    minHeight: 114,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    padding: space.md,
    justifyContent: 'space-between',
    gap: space.sm,
    overflow: 'hidden',
  },
  bentoTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: space.xs,
  },
  bentoSub: {
    lineHeight: 16,
  },
  singleColGrid: {
    gap: space.xs + 2,
  },
  featureRowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md,
    paddingVertical: space.sm + 4,
  },
  featureIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
  },
  miniBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  miniBadgeText: {
    fontSize: 10.5,
    lineHeight: 13,
  },
  sectionStack: {
    gap: space.lg + 2,
  },
  groupBlock: {
    gap: space.xs + 2,
  },
  groupHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: space.xs,
    gap: space.sm,
  },
  groupLabel: {
    letterSpacing: 0.7,
  },
  groupHint: {
    fontSize: 11.5,
  },
  groupCount: {
    fontSize: 11.5,
    fontWeight: '600',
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
