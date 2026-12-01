import { View, ActivityIndicator } from 'react-native';
import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import * as SecureStore from '../src/lib/secureStore';
import * as LocalAuthentication from 'expo-local-authentication';
import { useTheme } from '../src/design-system';

export default function IndexScreen() {
    const router = useRouter();
    const { colors } = useTheme();

    useEffect(() => {
        checkAuth();
    }, []);

    const checkAuth = async () => {
        try {
            // Local (offline) mode has no server tokens; AuthContext restores its user.
            const mode = await SecureStore.getItemAsync('app_mode');
            if (mode === 'local') {
                router.replace('/(tabs)');
                return;
            }

            // Access token is what the API client restores on startup ('token' was never written).
            const accessToken = await SecureStore.getItemAsync('accessToken');
            if (!accessToken) {
                router.replace('/auth/login');
                return;
            }

            const biometricEnabled = await SecureStore.getItemAsync('biometric_enabled');
            if (biometricEnabled === 'true') {
                const result = await LocalAuthentication.authenticateAsync({
                    promptMessage: 'Unlock FinTrack',
                    disableDeviceFallback: false,
                });

                if (result.success) {
                    router.replace('/(tabs)');
                } else {
                    // Biometric failed or cancelled, go to login to enter password
                    router.replace('/auth/login');
                }
            } else {
                router.replace('/(tabs)');
            }
        } catch (e) {
            router.replace('/auth/login');
        }
    };

    return (
        <View style={{ flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' }}>
            <ActivityIndicator size="large" color={colors.primary} />
        </View>
    );
}
