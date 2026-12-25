import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import {
  ACCENT_PRESETS,
  Card,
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
import { useAttachmentUsage, useGetSessions, useGetUser, usePushPreferences } from '../../src/hooks/useQueries';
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
import { HUB_GROUP_META, HUB_SCREENS } from '../../src/lib/navigationLayout';
import { useNativeBackHandler } from '../../src/lib/navigationBack';
import { useTabNavigation } from '../../src/lib/tabNavigation';

type HubSection = 'SETTINGS' | 'TOOLS';
type SettingGroupId = 'display' | 'intelligence' | 'data' | 'account';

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

function GroupLabel({ title }: { title: string }) {
  return (
    <Text variant="eyebrow" tone="muted" style={styles.groupLabel}>
      {title.toUpperCase()}
    </Text>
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
      entering={FadeInDown.duration(240).delay(index * 40).easing(EASE_OUT)}
      style={styles.groupBlock}
    >
      {children}
    </Animated.View>
  );
}

function QuickLaunchTile({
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
  const { colors, dark, shadow, reduceMotion } = useTheme();
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Animated.View style={[styles.shortcutOuter, animatedStyle]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        unstable_pressDelay={0}
        pressRetentionOffset={8}
        android_ripple={{ color: alpha(tone, 0.14) }}
        onPressIn={() => {
          if (!reduceMotion) scale.value = withSpring(0.94, motion.pressSpring);
        }}
        onPressOut={() => {
          if (!reduceMotion) scale.value = withSpring(1, motion.pressSpring);
        }}
        onPress={() => {
          void selectionHaptic();
          onPress();
        }}
        style={[
          styles.shortcutTile,
          {
            backgroundColor: colors.card,
            borderColor: alpha(colors.foreground, dark ? 0.08 : 0.05),
          },
          shadow(1),
        ]}
      >
        <View style={[styles.shortcutIcon, { backgroundColor: alpha(tone, 0.14) }]}>
          <Ionicons name={icon} size={20} color={tone} />
        </View>
        <Text
          variant="caption"
          weight="600"
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.85}
          style={{ textAlign: 'center' }}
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
  } = useTheme();

  const [tab, setTab] = useState<HubSection>(
    section?.toLowerCase() === 'tools' ? 'TOOLS' : 'SETTINGS',
  );
  const [tabDir, setTabDir] = useState<'next' | 'prev' | 'none'>('none');
  const [search, setSearch] = useState('');
  const [aiReady, setAiReady] = useState<boolean | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateStatusNote, setUpdateStatusNote] = useState<string | null>(null);
  const [updateDownloaded, setUpdateDownloaded] = useState(false);
  const otaDiag = useMemo(() => getOtaDiagnostics(), []);
  const hasInteractedTab = useRef(false);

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

  const closeSearch = useCallback(() => {
    setSearch('');
  }, []);

  const switchSection = useCallback((next: HubSection) => {
    setTab((current) => {
      if (next === current) return current;
      hasInteractedTab.current = true;
      setTabDir(next === 'TOOLS' ? 'next' : 'prev');
      return next;
    });
  }, []);

  useNativeBackHandler(Boolean(search.trim()) || tab === 'TOOLS', () => {
    if (search.trim()) {
      closeSearch();
      return true;
    }
    if (tab === 'TOOLS') {
      switchSection('SETTINGS');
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
        title: 'External AI (MCP)',
        subtitle: 'OAuth 2.1, access tokens & tool logs',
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
        subtitle: isLocalMode ? 'Stored locally on device' : 'Quota, Google Drive or Telegram',
        keywords: 'storage drive google telegram quota receipts files backup',
        icon: 'cloud-upload-outline',
        iconTone: colors.primary,
        route: '/settings/storage',
        value: storageLabel,
        statusTone: !isLocalMode && usage?.activeProvider && usage.activeProvider !== 'platform' ? colors.income : undefined,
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

  const quickShortcuts = useMemo(
    () =>
      [
        {
          id: 'ai',
          label: 'AI Agent',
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
      title={tab === 'TOOLS' ? 'Tools' : 'Settings'}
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
        <IconButton
          icon="options-outline"
          label="Customize navigation"
          onPress={() => router.push('/customize-navigation')}
        />
      }
      headerExtra={
        <View style={{ gap: space.sm + 2, paddingTop: 2 }}>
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

          <TextField
            icon="search"
            placeholder="Search settings or tools…"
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
            <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(160)}>
              <SegmentedControl<HubSection>
                variant="segmented"
                dense
                value={tab}
                onChange={switchSection}
                accessibilityLabel="Settings or Tools"
                options={[
                  { value: 'SETTINGS', label: 'Settings', icon: 'settings-outline' },
                  { value: 'TOOLS', label: 'Tools', icon: 'grid-outline' },
                ]}
              />
            </Animated.View>
          ) : null}
        </View>
      }
    >
      {isSearching ? (
        filteredSettings.length === 0 && filteredHubItems.length === 0 ? (
          <EmptyState
            icon="search-outline"
            title="No matches found"
            body="Try searching for theme, currency, storage, backup, reports, or splits."
            actionLabel="Clear search"
            onAction={closeSearch}
          />
        ) : (
          <View style={styles.sectionStack}>
            {filteredSettings.length > 0 ? (
              <View style={styles.groupBlock}>
                <GroupLabel title="Settings" />
                <Card padding={0}>
                  {filteredSettings.map((item, idx) =>
                    renderSettingRow(item, idx, filteredSettings.length),
                  )}
                </Card>
              </View>
            ) : null}
            {filteredHubItems.length > 0 ? (
              <View style={styles.groupBlock}>
                <GroupLabel title="Tools" />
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
        <SubTabScene tabKey="SETTINGS" direction={hasInteractedTab.current ? tabDir : 'none'} style={styles.sectionStack}>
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
              <Pressable
                hitSlop={8}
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
      ) : (
        <SubTabScene tabKey="TOOLS" direction={tabDir} style={styles.sectionStack}>
          {quickShortcuts.length > 0 ? (
            <AnimatedGroup index={0} reduceMotion={reduceMotion}>
              <GroupLabel title="Quick launch" />
              <View style={styles.shortcutRow}>
                {quickShortcuts.map((item) => (
                  <QuickLaunchTile
                    key={item.id}
                    label={item.label}
                    icon={item.icon}
                    tone={item.tone}
                    onPress={() => router.push(item.route as never)}
                  />
                ))}
              </View>
            </AnimatedGroup>
          ) : null}

          {visibleHubGroups.map(({ groupId, meta, items }, groupIndex) => (
            <AnimatedGroup
              key={groupId}
              index={groupIndex + (quickShortcuts.length > 0 ? 1 : 0)}
              reduceMotion={reduceMotion}
            >
              <GroupLabel title={meta.title} />
              <Card padding={0}>
                {items.map((item, idx) => (
                  <ListItem
                    key={item.id}
                    title={item.title}
                    subtitle={
                      isLocalMode && item.id === 'receipts' && Platform.OS === 'web'
                        ? 'Requires native app or server'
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
            </AnimatedGroup>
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
  shortcutRow: {
    flexDirection: 'row',
    gap: space.sm,
  },
  shortcutOuter: {
    flex: 1,
    minWidth: 0,
  },
  shortcutTile: {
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
    gap: space.xl - 2,
  },
  groupBlock: {
    gap: space.xs + 2,
  },
  groupLabel: {
    paddingHorizontal: space.xs,
    letterSpacing: 0.7,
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
