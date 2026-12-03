import { Stack, useRouter, type ErrorBoundaryProps } from 'expo-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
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
import { LogBox, useColorScheme, View } from 'react-native';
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
  const { colors, dark } = useTheme();
  const router = useRouter();
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <AppErrorBoundary onGoHome={() => router.replace('/(tabs)')}>
        <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
          animation: 'ios_from_right',
          gestureEnabled: true,
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="trash" />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="insights" />
        <Stack.Screen name="reports" />
        <Stack.Screen name="tax" />
        <Stack.Screen name="recurring" />
        <Stack.Screen name="shared" />
        <Stack.Screen name="splits" />
        <Stack.Screen name="splits/[id]" />
        <Stack.Screen name="budget/[id]" />
        <Stack.Screen name="search" options={{ animation: 'fade_from_bottom' }} />
        <Stack.Screen name="import" />
        <Stack.Screen name="reconcile" />
        <Stack.Screen name="connect-ai" />
        <Stack.Screen name="design" />
        <Stack.Screen name="auth/login" options={{ animation: 'fade' }} />
        <Stack.Screen name="auth/register" />
        <Stack.Screen name="auth/forgot-password" />
        <Stack.Screen name="auth/local-setup" />
        <Stack.Screen name="add-transaction" options={{ presentation: 'modal', animation: 'fade_from_bottom' }} />
        <Stack.Screen name="add-account" options={{ presentation: 'modal', animation: 'fade_from_bottom' }} />
        <Stack.Screen name="add-investment" options={{ presentation: 'modal', animation: 'fade_from_bottom' }} />
        <Stack.Screen name="edit-transaction/[id]" options={{ presentation: 'modal', animation: 'fade_from_bottom' }} />
        <Stack.Screen name="edit-account/[id]" options={{ presentation: 'modal', animation: 'fade_from_bottom' }} />
        <Stack.Screen name="edit-investment/[id]" options={{ presentation: 'modal', animation: 'fade_from_bottom' }} />
        </Stack>
      </AppErrorBoundary>
      <PortalHost />
    </View>
  );
}

export default function RootLayout() {
  const scheme = useColorScheme();
  const [fontsLoaded] = useFonts({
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
