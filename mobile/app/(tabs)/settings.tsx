import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  ACCENT_PRESETS,
  AccordionSection,
  Card,
  EmptyState,
  ListItem,
  Screen,
  Text,
  TextField,
  useTheme,
} from '../../src/design-system';
import { TabScene } from '../../src/design-system/TabScene';
import { alpha, space } from '../../src/design-system/tokens';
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

type AccordionId = 'everyday' | 'wealth' | 'insights' | 'automation' | 'extras' | 'settings';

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

const HUB_ACCORDION_DEFS: readonly {
  id: Exclude<AccordionId, 'settings'>;
  groupId?: HubGroupId;
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  toneKey: 'primary' | 'income' | 'investments' | 'warning' | 'info' | 'mutedForeground';
  itemIds: readonly string[];
}[] = [
  {
    id: 'everyday',
    groupId: 'daily',
    title: 'Everyday',
    icon: 'calendar-outline',
    toneKey: 'primary',
    itemIds: ['splits', 'recurring', 'receipts', 'reconcile', 'globalSearch', 'notifications'],
  },
  {
    id: 'wealth',
    groupId: 'wealth',
    title: 'Money & wealth',
    icon: 'wallet-outline',
    toneKey: 'income',
    itemIds: ['accounts', 'investments', 'debts', 'chartOfAccounts', 'categories'],
  },
  {
    id: 'insights',
    groupId: 'insights',
    title: 'Reports & tax',
    icon: 'bar-chart-outline',
    toneKey: 'investments',
    itemIds: ['insights', 'analytics', 'reports', 'tax'],
  },
  {
    id: 'automation',
    groupId: 'automation',
    title: 'AI & automation',
    icon: 'sparkles-outline',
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
    title: 'More tools',
    icon: 'layers-outline',
    toneKey: 'mutedForeground',
    itemIds: ['widgets', 'guidedSetup', 'trash'],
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
          style={{ color: colors.mutedForeground, maxWidth: 108 }}
        >
          {label}
        </Text>
      ) : null}
    </View>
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
  } = useTheme();

  const splitInvites = useSplitInvites(enabledModules.splits && !isLocalMode);
  const inviteCount = splitInvites.data?.length ?? 0;
  const pendingAlerts = captureStatus.pendingCount + captureStatus.proposalCount;

  // Single-open accordion (adapted from Amie 1317709420): opening one group smoothly
  // closes the previous so the screen stays compact and scannable at a glance.
  const [openSection, setOpenSection] = useState<AccordionId | null>(() =>
    section?.toLowerCase() === 'settings' ? 'settings' : null,
  );
  const [search, setSearch] = useState('');
  const [aiReady, setAiReady] = useState<boolean | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateStatusNote, setUpdateStatusNote] = useState<string | null>(null);
  const [updateDownloaded, setUpdateDownloaded] = useState(false);
  const otaDiag = useMemo(() => getOtaDiagnostics(), []);

  useEffect(() => {
    const normalized = section?.toLowerCase();
    if (normalized === 'settings') setOpenSection('settings');
    else if (normalized === 'tools' || normalized === 'explore') setOpenSection('everyday');
  }, [section]);

  const toggleSection = useCallback((id: AccordionId) => {
    setOpenSection((cur) => (cur === id ? null : id));
  }, []);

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

  useNativeBackHandler(Boolean(search.trim()) || openSection !== null, () => {
    if (search.trim()) {
      closeSearch();
      return true;
    }
    if (openSection !== null) {
      setOpenSection(null);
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

  const hubSections = useMemo(
    () =>
      HUB_ACCORDION_DEFS.filter(
        (def) => !def.groupId || !hubLayout.hiddenGroups.includes(def.groupId),
      )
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

  const normalizedQuery = search.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;

  const visibleSettings = useMemo(() => settingEntries.filter((e) => !e.hidden), [settingEntries]);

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

  const openHubItem = useCallback(
    (item: HubScreenDef) => {
      if (item.isTabRoute) router.navigate(item.route as never);
      else router.push(item.route as never);
    },
    [router],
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
            <TrailingMeta label={actionable.label} dotColor={actionable.dotColor} />
          ) : undefined
        }
        chevron
        divider={idx < total - 1}
        onPress={() => openHubItem(item)}
      />
    );
  };

  const renderSettingRow = (item: SettingEntry, idx: number, total: number) => (
    <ListItem
      key={item.id}
      title={item.title}
      subtitle={item.subtitle}
      subtitleNumberOfLines={1}
      titleNumberOfLines={1}
      icon={item.icon}
      iconTone={item.iconTone}
      trailing={<TrailingMeta label={item.value} dotColor={item.statusTone} />}
      chevron
      divider={idx < total - 1}
      onPress={() => router.push(item.route as never)}
    />
  );

  return (
    <Screen
      title="Hub"
      refreshing={userRefreshing}
      onRefresh={() => {
        if (!isLocalMode) void refetchUser();
        void captureStatus.reload();
      }}
      onSwipeRight={!isSearching ? swipePrevTab : undefined}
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
          <View style={styles.stack}>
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
          </View>
        )
      ) : (
        <View style={styles.stack}>
          {/* Actionable notice shown only when alerts or split invites need attention */}
          {pendingAlerts > 0 ? (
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

          <View style={styles.accordionList}>
            {hubSections.map((group) => {
              const dotColor =
                group.id === 'automation' && pendingAlerts > 0
                  ? colors.warning
                  : group.id === 'everyday' && inviteCount > 0
                    ? colors.primary
                    : undefined;
              return (
                <AccordionSection
                  key={group.id}
                  title={group.title}
                  meta={`${group.items.length}`}
                  icon={group.icon}
                  iconTone={colors[group.toneKey]}
                  badgeDotColor={dotColor}
                  expanded={openSection === group.id}
                  onToggle={() => toggleSection(group.id)}
                >
                  {group.items.map((item, idx) =>
                    renderHubRow(item, idx, group.items.length),
                  )}
                  {group.id === 'extras' ? (
                    <>
                      <View
                        style={[
                          styles.inlineRule,
                          { backgroundColor: alpha(colors.foreground, 0.08) },
                        ]}
                      />
                      <ListItem
                        title="Customize tabs & Hub"
                        subtitle="Pin tabs, hide modules or reorder groups"
                        subtitleNumberOfLines={1}
                        titleNumberOfLines={1}
                        icon="options-outline"
                        iconTone={colors.primary}
                        chevron
                        onPress={() => router.push('/customize-navigation')}
                      />
                    </>
                  ) : null}
                </AccordionSection>
              );
            })}

            <AccordionSection
              title="Settings"
              meta={`${visibleSettings.length + 1}`}
              icon="settings-outline"
              iconTone={colors.mutedForeground}
              badgeDotColor={updateDownloaded ? colors.income : undefined}
              expanded={openSection === 'settings'}
              onToggle={() => toggleSection('settings')}
            >
              {visibleSettings.map((item, idx) =>
                renderSettingRow(item, idx, visibleSettings.length + 1),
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
                subtitleNumberOfLines={1}
                titleNumberOfLines={1}
                icon={updateDownloaded ? 'sparkles-outline' : 'refresh-circle-outline'}
                iconTone={updateDownloaded ? colors.income : colors.mutedForeground}
                trailing={
                  updateDownloaded ? <TrailingMeta dotColor={colors.income} /> : undefined
                }
                chevron
                onPress={() => void handleCheckForUpdates()}
              />
            </AccordionSection>
          </View>

          <View style={styles.footer}>
            <Text variant="caption" tone="muted">
              fynd.money {formatOtaStatusLabel(otaDiag)} ·{' '}
              {isLocalMode ? 'On-device vault' : 'Cloud synced'}
            </Text>
            <View style={styles.footerLinks}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="User guide"
                hitSlop={4}
                style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: space.xs }}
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
                style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: space.xs }}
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
                style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: space.xs }}
                onPress={() => void Linking.openURL('https://fynd.money/terms')}
              >
                <Text variant="caption" tone="primary">
                  Terms
                </Text>
              </Pressable>
            </View>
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
  stack: {
    gap: space.lg,
  },
  accordionList: {
    gap: space.sm,
  },
  resultGroup: {
    gap: space.xs + 2,
  },
  resultLabel: {
    paddingHorizontal: space.sm,
    letterSpacing: 0.7,
  },
  inlineRule: {
    height: StyleSheet.hairlineWidth,
  },
  footer: {
    alignItems: 'center',
    gap: 6,
    paddingTop: space.sm,
  },
  footerLinks: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
});
