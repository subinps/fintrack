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
            const token = await SecureStore.getItemAsync('token');
            if (token) {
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
            } else {
                router.replace('/auth/login');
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
