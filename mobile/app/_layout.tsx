import { Stack, useRouter, type ErrorBoundaryProps } from 'expo-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import {
  Poppins_400Regular,
  Poppins_500Medium,
  Poppins_600SemiBold,
  Poppins_700Bold,
} from '@expo-google-fonts/poppins';
import {
  DMSans_400Regular,
  DMSans_500Medium,
  DMSans_600SemiBold,
  DMSans_700Bold,
} from '@expo-google-fonts/dm-sans';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
} from '@expo-google-fonts/plus-jakarta-sans';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import {
  Lexend_400Regular,
  Lexend_500Medium,
  Lexend_600SemiBold,
  Lexend_700Bold,
} from '@expo-google-fonts/lexend';
import {
  JetBrainsMono_500Medium,
  JetBrainsMono_600SemiBold,
} from '@expo-google-fonts/jetbrains-mono';
import { AuthProvider } from '../src/context/AuthContext';
import { AlertProvider } from '../src/context/AlertContext';
import { configureReanimatedLogger, ReanimatedLogLevel } from 'react-native-reanimated';
import BiometricLock from '../src/components/BiometricLock';
import { AppErrorBoundary, CrashFallback } from '../src/components/AppErrorBoundary';
import { LogBox, Platform, useColorScheme, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import { COLORS, PortalHost, SnackbarProvider, ThemeProvider, useTheme } from '../src/design-system';

configureReanimatedLogger({
  level: ReanimatedLogLevel.warn,
  strict: false,
});

LogBox.ignoreLogs(['You are setting the style `{ shadowOffset: ... }` as a prop']);

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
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

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <ThemeProvider>
        <CrashFallback details={{ error, source: 'render' }} onRetry={retry} />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function Shell() {
  const { colors, dark, reduceMotion } = useTheme();
  const router = useRouter();
  const defaultAnimation = reduceMotion ? 'none' : Platform.OS === 'ios' ? 'default' : 'slide_from_right';
  const modalOptions = {
    presentation: (Platform.OS === 'ios' ? 'modal' : 'card') as 'modal' | 'card',
    animation: (reduceMotion ? 'none' : Platform.OS === 'ios' ? 'default' : 'slide_from_bottom') as
      | 'none'
      | 'default'
      | 'slide_from_bottom',
    animationDuration: 240,
    gestureEnabled: true,
  };
  const fadeBottomOptions = {
    animation: (reduceMotion ? 'none' : 'fade_from_bottom') as 'none' | 'fade_from_bottom',
    animationDuration: 220,
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <AppErrorBoundary onGoHome={() => router.replace('/(tabs)')}>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.background },
            animation: defaultAnimation,
            animationDuration: 240,
            gestureEnabled: true,
            fullScreenGestureEnabled: true,
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false, animation: 'none' }} />
          <Stack.Screen name="trash" />
          <Stack.Screen name="notifications" />
          <Stack.Screen name="insights" />
          <Stack.Screen name="reports" />
          <Stack.Screen name="tax" />
          <Stack.Screen name="recurring" />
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
          <Stack.Screen name="settings/automation-history" />
          <Stack.Screen name="settings/categories" />
          <Stack.Screen name="settings/sessions" />
          <Stack.Screen name="search" options={fadeBottomOptions} />
          <Stack.Screen name="import" />
          <Stack.Screen name="reconcile" />
          <Stack.Screen name="connect-ai" />
          <Stack.Screen name="design" />
          <Stack.Screen name="auth/welcome" options={{ animation: reduceMotion ? 'none' : 'fade' }} />
          <Stack.Screen name="auth/login" options={{ animation: reduceMotion ? 'none' : 'fade' }} />
          <Stack.Screen name="auth/register" />
          <Stack.Screen name="auth/forgot-password" />
          <Stack.Screen name="auth/local-setup" />
          <Stack.Screen name="auth/google" options={{ animation: reduceMotion ? 'none' : 'fade' }} />
          <Stack.Screen name="add-transaction" options={modalOptions} />
          <Stack.Screen name="add-account" options={modalOptions} />
          <Stack.Screen name="add-investment" options={modalOptions} />
          <Stack.Screen name="edit-transaction/[id]" options={modalOptions} />
          <Stack.Screen name="edit-account/[id]" options={modalOptions} />
          <Stack.Screen name="edit-investment/[id]" options={modalOptions} />
        </Stack>
      </AppErrorBoundary>
      <PortalHost />
    </View>
  );
}

export default function RootLayout() {
  const scheme = useColorScheme();
  const [fontsLoaded] = useFonts({
    Poppins_400Regular,
    Poppins_500Medium,
    Poppins_600SemiBold,
    Poppins_700Bold,
    DMSans_400Regular,
    DMSans_500Medium,
    DMSans_600SemiBold,
    DMSans_700Bold,
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Lexend_400Regular,
    Lexend_500Medium,
    Lexend_600SemiBold,
    Lexend_700Bold,
    JetBrainsMono_500Medium,
    JetBrainsMono_600SemiBold,
  });

  if (!fontsLoaded) {
    return <View style={{ flex: 1, backgroundColor: COLORS[scheme === 'light' ? 'light' : 'dark'].background }} />;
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
