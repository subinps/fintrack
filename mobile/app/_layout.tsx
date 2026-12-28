import { Stack, usePathname, useRouter, type ErrorBoundaryProps } from 'expo-router';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { STARTUP_FONTS } from '../src/design-system/fontLoader';
import { AuthProvider, useAuth } from '../src/context/AuthContext';
import { AlertProvider } from '../src/context/AlertContext';
import { FloatingAiButton } from '../src/components/FloatingAiButton';
import api from '../src/lib/api';
import {
  DEFAULT_PUSH_PREFERENCES,
  ensureNotificationChannelsAsync,
  registerForPushNotificationsDetailed,
  routeFromNotificationData,
  syncLocalBillReminders,
} from '../src/services/pushNotifications';
import {
  buildWidgetSnapshot,
  getHomeWidgetStatus,
  hasNativeWidgetSupport,
  syncHomeWidgets,
} from '../src/services/widgets';
import { useGetAccounts, useTransactionFeed } from '../src/hooks/useQueries';
import { useTransactionAutomation } from '../src/hooks/useTransactionAutomation';
import { useSafeToSpend } from '../src/hooks/useBudgets';
import { useSplitGroups } from '../src/hooks/useSplits';
import { configureReanimatedLogger, ReanimatedLogLevel } from 'react-native-reanimated';
import BiometricLock from '../src/components/BiometricLock';
import { AppVersionPrompt } from '../src/components/AppVersionPrompt';
import { OtaUpdatePrompt } from '../src/components/OtaUpdatePrompt';
import StoreRecoveryGate from '../src/components/StoreRecoveryGate';
import LocalMigrationDialog from '../src/components/LocalMigrationDialog';
import { initConnectivity } from '../src/services/connectivity';
import { setOutboxSuccessHandler, startOutboxAutoReplay } from '../src/services/outbox';
import { hydrateQueryCache, startQueryCachePersistence } from '../src/services/queryCachePersistence';
import { AppErrorBoundary, CrashFallback } from '../src/components/AppErrorBoundary';
import { LogBox, Platform, AppState, useColorScheme, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import { COLORS, PortalHost, SnackbarProvider, ThemeProvider, useTheme } from '../src/design-system';
import {
  consumeDeferredSharePayload,
  enqueueSharedPayload,
  peekPendingShare,
  startShareIntentListener,
  subscribePendingShare,
  syncPendingShareFromNative,
} from '../src/services/shareIntent';
import { shareChatId } from '../src/services/chatHistory';

configureReanimatedLogger({
  level: ReanimatedLogLevel.warn,
  strict: false,
});

LogBox.ignoreLogs(['You are setting the style `{ shadowOffset: ... }` as a prop']);

Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const content = notification.request.content;
    const type = String((content.data as Record<string, unknown> | undefined)?.type ?? '').toLowerCase();
    const isSilent = type === 'share_progress' || (content.sound as unknown) === false;
    return {
      shouldShowAlert: true,
      shouldPlaySound: !isSilent,
      shouldSetBadge: false,
      ...(isSilent ? { priority: Notifications.AndroidNotificationPriority.LOW } : {}),
    };
  },
});

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

// H13: connectivity drives React Query's onlineManager; the outbox replays
// queued writes on reconnect; the query cache persists so server-mode reads
// survive offline launches.
initConnectivity();
setOutboxSuccessHandler(() => {
  void queryClient.invalidateQueries();
});
startOutboxAutoReplay();
void hydrateQueryCache(queryClient);
startQueryCachePersistence(queryClient);

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <ThemeProvider>
        <CrashFallback details={{ error, source: 'render' }} onRetry={retry} />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function PushNotificationBridge() {
  const { token, isLocalMode } = useAuth();
  const router = useRouter();
  const client = useQueryClient();
  const lastRegisteredTokenRef = useRef<string | null>(null);
  const handledResponseIdRef = useRef<string | null>(null);

  useEffect(() => {
    void ensureNotificationChannelsAsync();
  }, []);

  useEffect(() => {
    if (!token) {
      lastRegisteredTokenRef.current = null;
      return;
    }

    if (isLocalMode) {
      void (async () => {
        try {
          const [prefsRes, recurringRes] = await Promise.all([
            api.get('/notifications/preferences'),
            api.get('/recurring'),
          ]);
          const prefs = { ...DEFAULT_PUSH_PREFERENCES, ...(prefsRes.data ?? {}) };
          const rules = Array.isArray(recurringRes.data?.data) ? recurringRes.data.data : [];
          await syncLocalBillReminders(rules, Boolean(prefs.enabled && prefs.billsDue));
        } catch {
          // Local reminder sync is best-effort on launch.
        }
      })();
      return;
    }

    if (lastRegisteredTokenRef.current === token) return;
    lastRegisteredTokenRef.current = token;
    void registerForPushNotificationsDetailed({ promptPermission: true, isLocalMode: false })
      .then((res) => {
        if (res.status !== 'registered' && res.errorMessage) {
          console.warn('Push registration skipped/failed:', res.status, res.errorMessage);
        }
      })
      .catch((err) => {
        console.warn('Push registration failed:', err);
      });
  }, [token, isLocalMode]);

  useEffect(() => {
    let coldStartTimer: ReturnType<typeof setTimeout> | null = null;
    const navigateFromResponse = (response: Notifications.NotificationResponse | null, fromColdStart = false) => {
      if (!response) return;
      const identifier = response.notification.request.identifier;
      if (handledResponseIdRef.current === identifier) return;
      handledResponseIdRef.current = identifier;

      const data = response.notification.request.content.data as Record<string, unknown> | undefined;
      const target = routeFromNotificationData(data);
      if (!target) return;
      if (fromColdStart) {
        // Wait for Expo Router stack + auth layout to mount on cold launch.
        coldStartTimer = setTimeout(() => {
          router.push(target as never);
        }, 180);
      } else {
        router.push(target as never);
      }
    };

    void Notifications.getLastNotificationResponseAsync()
      .then((response) => navigateFromResponse(response, true))
      .catch(() => undefined);

    const receivedSub = Notifications.addNotificationReceivedListener((notification) => {
      const data = notification.request.content.data as Record<string, unknown> | undefined;
      const type = typeof data?.type === 'string' ? data.type.toLowerCase() : '';
      client.invalidateQueries({ queryKey: ['notifications'] });
      if (type.startsWith('split_')) {
        client.invalidateQueries({ queryKey: ['splits'] });
      } else if (type.startsWith('recurring')) {
        client.invalidateQueries({ queryKey: ['recurring'] });
        client.invalidateQueries({ queryKey: ['transactions'] });
      } else if (type === 'budget') {
        client.invalidateQueries({ queryKey: ['budgets'] });
      } else if (type === 'parsed_alert' || type === 'share_draft' || type === 'notification_parsed') {
        client.invalidateQueries({ queryKey: ['transactions'] });
        client.invalidateQueries({ queryKey: ['accounts'] });
      }
    });

    const responseSub = Notifications.addNotificationResponseReceivedListener((response) => {
      navigateFromResponse(response, false);
    });

    return () => {
      if (coldStartTimer) clearTimeout(coldStartTimer);
      receivedSub.remove();
      responseSub.remove();
    };
  }, [client, router]);

  return null;
}

function WidgetBridgeSyncInner() {
  const { privacy, currency, locale } = useTheme();
  const accounts = useGetAccounts();
  // Unify limit=200 with (tabs)/index so Overview & Widget sync share one React Query entry.
  const transactions = useTransactionFeed({ limit: 200 });
  const safeToSpend = useSafeToSpend();
  const splitGroups = useSplitGroups();

  useEffect(() => {
    const snapshot = buildWidgetSnapshot({
      accounts: accounts.data ?? [],
      transactions: transactions.data ?? [],
      safeToSpend: safeToSpend.data ?? null,
      splitGroups: splitGroups.data ?? [],
      privacy,
      currency,
      locale,
    });
    void syncHomeWidgets(snapshot);
  }, [
    accounts.data,
    transactions.data,
    safeToSpend.data,
    splitGroups.data,
    privacy,
    currency,
    locale,
  ]);

  return null;
}

function WidgetBridgeCheck() {
  const [hasPinnedWidgets, setHasPinnedWidgets] = useState(false);

  useEffect(() => {
    let alive = true;
    const refreshStatus = () => {
      void getHomeWidgetStatus().then((status) => {
        if (!alive) return;
        setHasPinnedWidgets(status.balanceCount + status.quickActionsCount + status.pulseCount > 0);
      });
    };
    refreshStatus();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshStatus();
    });
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);

  if (!hasPinnedWidgets) return null;
  return <WidgetBridgeSyncInner />;
}

function WidgetBridgeSync() {
  const { token, isLocalMode } = useAuth();
  if (!(token || isLocalMode) || !hasNativeWidgetSupport()) return null;
  return <WidgetBridgeCheck />;
}

function AutomationBridgeInner() {
  useTransactionAutomation();
  return null;
}

function AutomationBridge() {
  const { token, isLocalMode } = useAuth();
  if (!(token || isLocalMode) || Platform.OS !== 'android') return null;
  return <AutomationBridgeInner />;
}

function ShareIntentBridge() {
  const { token, isLocalMode } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  const authenticated = Boolean(token || isLocalMode);
  const authRef = useRef(authenticated);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    authRef.current = authenticated;
  }, [authenticated]);

  const openAgentIfNeeded = () => {
    if (!authRef.current) return;
    const curPath = pathnameRef.current;
    // Wait for splash/biometric route (/) and auth flows before opening AI Agent
    if (!curPath || curPath === '/' || curPath.startsWith('/auth')) return;
    const pending = peekPendingShare();
    if (!pending) {
      void consumeDeferredSharePayload().then((deferred) => {
        if (!deferred) return;
        enqueueSharedPayload(deferred);
      });
      return;
    }
    const chatRoute = `/ai-agent?chatId=${encodeURIComponent(shareChatId(pending.id))}&shareId=${encodeURIComponent(pending.id)}`;
    if (pathnameRef.current !== '/ai-agent') {
      router.push(chatRoute as never);
    }
  };

  useEffect(() => {
    if (Platform.OS !== 'android') return;

    const stopNative = startShareIntentListener();
    const stopSubscribe = subscribePendingShare(() => {
      openAgentIfNeeded();
    });

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void syncPendingShareFromNative().then(() => openAgentIfNeeded());
      }
    });

    void syncPendingShareFromNative().then(() => openAgentIfNeeded());

    return () => {
      stopSubscribe();
      stopNative();
      appStateSub.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    openAgentIfNeeded();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authenticated, pathname]);

  return null;
}

function Shell() {
  const { colors, dark, reduceMotion } = useTheme();
  const router = useRouter();
  const defaultAnimation = (reduceMotion ? 'none' : Platform.OS === 'ios' ? 'default' : 'ios_from_right') as
    | 'none'
    | 'default'
    | 'ios_from_right';
  const modalOptions = {
    presentation: (Platform.OS === 'ios' ? 'modal' : 'card') as 'modal' | 'card',
    animation: (reduceMotion ? 'none' : Platform.OS === 'ios' ? 'default' : 'slide_from_bottom') as
      | 'none'
      | 'default'
      | 'slide_from_bottom',
    animationDuration: 265,
    gestureEnabled: true,
  };
  const fadeOptions = {
    animation: (reduceMotion ? 'none' : 'fade') as 'none' | 'fade',
    animationDuration: 200,
  };
  const slideUpOptions = {
    animation: (reduceMotion ? 'none' : 'slide_from_bottom') as 'none' | 'slide_from_bottom',
    animationDuration: 260,
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <PushNotificationBridge />
      <AppVersionPrompt />
      <WidgetBridgeSync />
      <AutomationBridge />
      <ShareIntentBridge />
      <AppErrorBoundary onGoHome={() => router.replace('/(tabs)')}>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.background },
            animation: defaultAnimation,
            animationDuration: 260,
            gestureEnabled: Platform.OS === 'ios',
            fullScreenGestureEnabled: Platform.OS === 'ios',
            navigationBarColor: colors.background,
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false, animation: 'none' }} />
          <Stack.Screen name="trash" />
          <Stack.Screen name="notifications" options={fadeOptions} />
          <Stack.Screen name="insights" />
          <Stack.Screen name="reports" />
          <Stack.Screen name="tax" />
          <Stack.Screen name="recurring" />
          <Stack.Screen name="recurring/[id]" />
          <Stack.Screen name="splits" />
          <Stack.Screen name="splits/[id]" />
          <Stack.Screen name="budget/[id]" />
          <Stack.Screen name="chart-of-accounts" />
          <Stack.Screen name="analytics" />
          <Stack.Screen name="account-details/[id]" />
          <Stack.Screen name="account-history/[id]" />
          <Stack.Screen name="ledger/[id]" />
          <Stack.Screen name="automation/index" />
          <Stack.Screen name="automation/settings" />
          <Stack.Screen name="automation/engine-cloud" />
          <Stack.Screen name="automation/safety" />
          <Stack.Screen name="automation/alert-apps" />
          <Stack.Screen name="automation/keywords" />
          <Stack.Screen name="automation/memories" />
          <Stack.Screen name="automation/share-history" />
          <Stack.Screen name="automations/index" />
          <Stack.Screen name="automations/[id]" />
          <Stack.Screen name="settings/automation-history" />
          <Stack.Screen name="settings/categories" />
          <Stack.Screen name="settings/sessions" />
          <Stack.Screen name="settings/appearance" />
          <Stack.Screen name="settings/preferences" />
          <Stack.Screen name="settings/notifications" />
          <Stack.Screen name="settings/push-channels" />
          <Stack.Screen name="settings/account" />
          <Stack.Screen name="settings/billing" />
          <Stack.Screen name="settings/storage" />
          <Stack.Screen name="settings/data-backup" />
          <Stack.Screen name="settings/mcp-audit" />
          <Stack.Screen name="setup-modules" />
          <Stack.Screen name="onboarding-ledger" />
          <Stack.Screen name="customize-navigation" />
          <Stack.Screen name="customize/modules" />
          <Stack.Screen name="customize/tabs" />
          <Stack.Screen name="customize/hub" />
          <Stack.Screen name="customize/home" />
          <Stack.Screen name="widgets" />
          <Stack.Screen name="search" options={fadeOptions} />
          <Stack.Screen name="receipts" />
          <Stack.Screen name="import" />
          <Stack.Screen name="reconcile" />
          <Stack.Screen name="connect-ai" />
          <Stack.Screen name="ai-agent" options={slideUpOptions} />
          <Stack.Screen name="design" />
          <Stack.Screen name="auth/welcome" options={{ animation: reduceMotion ? 'none' : 'fade', animationDuration: 220 }} />
          <Stack.Screen name="auth/login" options={{ animation: reduceMotion ? 'none' : 'fade', animationDuration: 220 }} />
          <Stack.Screen name="auth/register" />
          <Stack.Screen name="auth/forgot-password" />
          <Stack.Screen name="auth/local-setup" />
          <Stack.Screen name="auth/google" options={{ animation: reduceMotion ? 'none' : 'fade', animationDuration: 220 }} />
          <Stack.Screen name="add-transaction" options={modalOptions} />
          <Stack.Screen name="add-account" options={modalOptions} />
          <Stack.Screen name="add-investment" options={modalOptions} />
          <Stack.Screen name="edit-transaction/[id]" options={modalOptions} />
          <Stack.Screen name="edit-account/[id]" options={modalOptions} />
          <Stack.Screen name="edit-investment/[id]" options={modalOptions} />
        </Stack>
      </AppErrorBoundary>
      <FloatingAiButton />
      <OtaUpdatePrompt />
      <PortalHost />
    </View>
  );
}

export default function RootLayout() {
  const scheme = useColorScheme();
  const [fontsLoaded, fontError] = useFonts(STARTUP_FONTS);
  const [fontWatchdogFired, setFontWatchdogFired] = useState(false);

  useEffect(() => {
    if (fontsLoaded || fontError) return;
    const timer = setTimeout(() => {
      setFontWatchdogFired(true);
    }, 5000);
    return () => clearTimeout(timer);
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError && !fontWatchdogFired) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: COLORS[scheme === 'light' ? 'light' : 'dark'].background,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: 12,
            backgroundColor: COLORS[scheme === 'light' ? 'light' : 'dark'].primarySolid,
            opacity: 0.9,
          }}
        />
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <SnackbarProvider>
              <AuthProvider>
                <AlertProvider>
                  <BiometricLock>
                    <Shell />
                    <StoreRecoveryGate />
                    <LocalMigrationDialog />
                  </BiometricLock>
                </AlertProvider>
              </AuthProvider>
            </SnackbarProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
