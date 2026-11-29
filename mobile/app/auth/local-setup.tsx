import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../src/context/AuthContext';
import { useAlert } from '../../src/context/AlertContext';
import { Button, Text, TextField, useTheme } from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import { AuthScaffold } from '../../src/features/auth/AuthScaffold';

export default function LocalSetup() {
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const { enterLocalMode } = useAuth();
  const router = useRouter();
  const { showAlert } = useAlert();
  const { colors } = useTheme();

  const handleContinue = async () => {
    if (!name.trim()) {
      showAlert('Error', 'Please enter your name to continue.');
      return;
    }
    setLoading(true);
    try {
      await enterLocalMode(name.trim());
    } catch {
      showAlert('Error', 'Could not set up the offline profile.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthScaffold
      title="Use it offline"
      subtitle="Your ledger stays on this phone. You can connect a server later from Settings."
      icon="phone-portrait-outline"
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/auth/login'))}
    >
      <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
        <Ionicons name="information-circle-outline" size={18} color={colors.mutedForeground} />
        <Text variant="caption" tone="muted" style={{ flex: 1 }}>
          Offline mode keeps accounts, transactions and budgets on the device only. Nothing syncs until
          you sign in to a server.
        </Text>
      </View>

      <TextField
        label="Your name"
        icon="person-outline"
        placeholder="What should the ledger call you?"
        value={name}
        onChangeText={setName}
        autoCapitalize="words"
        autoComplete="name"
        returnKeyType="done"
        onSubmitEditing={() => void handleContinue()}
      />

      <Button
        label={loading ? 'Setting up…' : 'Start with this device'}
        size="lg"
        fullWidth
        loading={loading}
        disabled={loading}
        onPress={() => void handleContinue()}
      />
      <Button
        label="Back to sign in"
        variant="ghost"
        fullWidth
        onPress={() => router.replace('/auth/login')}
      />
    </AuthScaffold>
  );
}
