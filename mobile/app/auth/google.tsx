import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Text, useTheme } from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import { useAuth } from '../../src/context/AuthContext';
import { exchangeGoogleCode } from '../../src/services/googleAuth';

export default function GoogleAuthCallbackScreen() {
  const { exchange, error } = useLocalSearchParams<{ exchange?: string; error?: string }>();
  const { signIn } = useAuth();
  const router = useRouter();
  const { colors } = useTheme();
  const [message, setMessage] = useState<string | null>(
    error ? `Google sign-in could not finish (${String(error)}).` : null,
  );

  useEffect(() => {
    let active = true;
    if (!exchange || error) return;
    void (async () => {
      try {
        const session = await exchangeGoogleCode(String(exchange));
        if (!active) return;
        await signIn(session.accessToken, session.refreshToken, session.user);
      } catch (err: unknown) {
        if (!active) return;
        setMessage((err as Error)?.message || 'Could not complete Google sign-in.');
      }
    })();
    return () => {
      active = false;
    };
  }, [exchange, error, signIn]);

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.background,
        alignItems: 'center',
        justifyContent: 'center',
        padding: space.xl,
        gap: space.md,
      }}
    >
      {message ? (
        <>
          <Text variant="h3" align="center">
            Google sign-in interrupted
          </Text>
          <Text variant="body" tone="muted" align="center">
            {message}
          </Text>
          <Button label="Back to sign in" onPress={() => router.replace('/auth/login')} />
        </>
      ) : (
        <>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text variant="body" tone="muted">
            Completing Google sign-in…
          </Text>
        </>
      )}
    </View>
  );
}
