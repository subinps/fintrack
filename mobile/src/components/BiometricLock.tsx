import { useState, useEffect, useRef } from 'react';
import { StyleSheet, View, AppState, AppStateStatus } from 'react-native';
import { useRouter } from 'expo-router';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from '../lib/secureStore';
import { Ionicons } from '@expo/vector-icons';
import { Button, Text, useTheme } from '../design-system';
import { useAuth } from '../context/AuthContext';

export default function BiometricLock({ children }: { children: React.ReactNode }) {
    const { colors } = useTheme();
    const { user, isLoading: authLoading, signOut } = useAuth();
    const router = useRouter();
    const [checkingLock, setCheckingLock] = useState(true);
    const [isLocked, setIsLocked] = useState(false);
    const [privacyCover, setPrivacyCover] = useState(false);
    const [authError, setAuthError] = useState<string | null>(null);
    const appState = useRef(AppState.currentState);
    const userRef = useRef(user);
    const biometricEnabledRef = useRef(false);
    const coldCheckDone = useRef(false);
    const authInProgress = useRef(false);
    /** When the app last left the foreground; the grace period is measured from here. */
    const backgroundedAtRef = useRef<number | null>(null);

    userRef.current = user;

    const authenticate = async () => {
        if (authInProgress.current) return;
        authInProgress.current = true;
        try {
            setAuthError(null);
            const hasHardware = await LocalAuthentication.hasHardwareAsync();
            const isEnrolled = await LocalAuthentication.isEnrolledAsync();

            if (!hasHardware || !isEnrolled) {
                // Fail closed: an enabled app lock must never open because biometrics
                // became unavailable. Sign-out is the escape hatch.
                setAuthError('Biometrics are unavailable on this device. Sign out and sign in with your password.');
                return;
            }

            // M50: "biometrics only" setting removes the device-passcode path
            // for users who expect the lock to mean biometrics, not passcode.
            const biometricsOnly =
                (await SecureStore.getItemAsync('biometric_only').catch(() => null)) === 'true';
            const result = await LocalAuthentication.authenticateAsync({
                promptMessage: 'Unlock fynd.money',
                fallbackLabel: biometricsOnly ? '' : 'Use Passcode',
                disableDeviceFallback: biometricsOnly,
            });

            if (result.success) {
                setIsLocked(false);
                setAuthError(null);
            } else {
                setAuthError('Unlock cancelled.');
            }
        } catch {
            setAuthError('Unlock failed. Try again.');
        } finally {
            authInProgress.current = false;
        }
    };

    useEffect(() => {
        if (authLoading || coldCheckDone.current) return;
        coldCheckDone.current = true;
        let cancelled = false;

        (async () => {
            try {
                const enabled = await SecureStore.getItemAsync('biometric_enabled');
                if (cancelled) return;
                biometricEnabledRef.current = enabled === 'true';
                if (enabled === 'true' && userRef.current) {
                    setIsLocked(true);
                    setCheckingLock(false);
                    void authenticate();
                    return;
                }
            } catch {
                // Fall through to safe check below
            }
            if (!cancelled) {
                setIsLocked(false);
                setCheckingLock(false);
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [authLoading]);

    useEffect(() => {
        if (!user) {
            setIsLocked(false);
            setPrivacyCover(false);
            setAuthError(null);
        }
    }, [user]);

    useEffect(() => {
        const handleAppStateChange = async (nextAppState: AppStateStatus) => {
            if (nextAppState.match(/inactive|background/)) {
                backgroundedAtRef.current = Date.now();
                if (biometricEnabledRef.current && userRef.current) {
                    setPrivacyCover(true);
                }
            }
            if (
                appState.current.match(/inactive|background/) &&
                nextAppState === 'active' &&
                !authInProgress.current &&
                userRef.current
            ) {
                const enabled = await SecureStore.getItemAsync('biometric_enabled').catch(() => null);
                biometricEnabledRef.current = enabled === 'true';
                if (enabled === 'true' && userRef.current) {
                    // M50 grace period: quick app-switches (copying a UPI
                    // reference) don't demand a fresh unlock. Default 30s;
                    // 0 means relock immediately. Cold starts always lock.
                    const graceRaw = await SecureStore.getItemAsync('biometric_grace_seconds').catch(() => null);
                    const graceSeconds = graceRaw === null ? 30 : Number(graceRaw);
                    const awayMs =
                        backgroundedAtRef.current === null ? Number.POSITIVE_INFINITY : Date.now() - backgroundedAtRef.current;
                    const withinGrace =
                        Number.isFinite(graceSeconds) && graceSeconds > 0 && awayMs < graceSeconds * 1000;
                    if (!withinGrace) {
                        setIsLocked(true);
                        void authenticate();
                    }
                }
                setPrivacyCover(false);
            } else if (nextAppState === 'active') {
                setPrivacyCover(false);
            }
            appState.current = nextAppState;
        };

        const subscription = AppState.addEventListener('change', handleAppStateChange);
        return () => {
            subscription.remove();
        };
    }, []);

    const handleSignOut = async () => {
        await signOut();
        setIsLocked(false);
        setPrivacyCover(false);
        router.replace('/auth/login');
    };

    // Fail closed during initial auth/biometric preference read while a session may exist
    if (authLoading || checkingLock) {
        return <View style={{ flex: 1, backgroundColor: colors.background }} />;
    }

    if (isLocked && user) {
        return (
            <View style={{ flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
                <View style={{ alignItems: 'center', gap: 12 }}>
                    <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                        <Ionicons name="lock-closed" size={40} color={colors.primaryStrong} />
                    </View>
                    <Text variant="h2">fynd.money is locked</Text>
                    <Text variant="body" tone="muted" style={{ textAlign: 'center', marginBottom: 12 }}>
                        Unlock to get back to your ledger. Balances stay hidden until you do.
                    </Text>
                    {authError ? (
                        <Text variant="caption" tone="muted" style={{ textAlign: 'center', marginBottom: 8 }}>
                            {authError}
                        </Text>
                    ) : null}
                    <Button
                        label="Unlock"
                        icon="finger-print"
                        size="lg"
                        onPress={authenticate}
                    />
                    <Button
                        label="Sign out"
                        variant="ghost"
                        size="md"
                        onPress={handleSignOut}
                    />
                </View>
            </View>
        );
    }

    return (
        <View style={{ flex: 1 }}>
            {children}
            {privacyCover && user ? (
                <View
                    pointerEvents="auto"
                    style={[StyleSheet.absoluteFill, { backgroundColor: colors.background, zIndex: 9999 }]}
                />
            ) : null}
        </View>
    );
}
