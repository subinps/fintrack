import { useState, useEffect, useRef } from 'react';
import { View, AppState, AppStateStatus, Platform } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from '../lib/secureStore';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Text, useTheme } from '../design-system';

export default function BiometricLock({ children }: { children: React.ReactNode }) {
    const { colors } = useTheme();
    const [isLocked, setIsLocked] = useState(false);
    const [isEnabled, setIsEnabled] = useState(false);
    const appState = useRef(AppState.currentState);
    const insets = useSafeAreaInsets();

    useEffect(() => {
        checkBiometricStatus();

        const subscription = AppState.addEventListener('change', handleAppStateChange);

        return () => {
            subscription.remove();
        };
    }, []);

    const checkBiometricStatus = async () => {
        const enabled = await SecureStore.getItemAsync('biometric_enabled');
        setIsEnabled(enabled === 'true');
    };

    const handleAppStateChange = async (nextAppState: AppStateStatus) => {
        if (
            appState.current.match(/inactive|background/) &&
            nextAppState === 'active'
        ) {
            // App coming to foreground
            const enabled = await SecureStore.getItemAsync('biometric_enabled');
            if (enabled === 'true') {
                setIsLocked(true);
                authenticate();
            }
        }
        appState.current = nextAppState;
    };

    const authenticate = async () => {
        try {
            const hasHardware = await LocalAuthentication.hasHardwareAsync();
            const isEnrolled = await LocalAuthentication.isEnrolledAsync();

            if (!hasHardware || !isEnrolled) {
                // Fallback or disable if not available
                setIsLocked(false);
                return;
            }

            const result = await LocalAuthentication.authenticateAsync({
                promptMessage: 'Unlock FinTrack',
                fallbackLabel: 'Use Passcode',
                disableDeviceFallback: false,
            });

            if (result.success) {
                setIsLocked(false);
            }
        } catch (error) {
            console.error("Authentication error:", error);
        }
    };

    if (isLocked) {
        return (
            <View style={{ flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
                <View style={{ alignItems: 'center', gap: 12 }}>
                    <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                        <Ionicons name="lock-closed" size={40} color={colors.primaryStrong} />
                    </View>
                    <Text variant="h2">FinTrack is locked</Text>
                    <Text variant="body" tone="muted" style={{ textAlign: 'center', marginBottom: 12 }}>
                        Unlock to get back to your ledger. Balances stay hidden until you do.
                    </Text>
                    <Button
                        label="Unlock"
                        icon="finger-print"
                        size="lg"
                        onPress={authenticate}
                    />
                </View>
            </View>
        );
    }

    return <>{children}</>;
}
