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
        <Ionicons name="checkmark-circle-outline" size={18} color={colors.income} />
        <Text variant="caption" tone="muted" style={{ flex: 1 }}>
          Next, guided ledger setup lets you pick a starter template, add your own accounts & categories, or import a CSV - nothing leaves your phone.
        </Text>
      </View>
      <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
        <Ionicons name="information-circle-outline" size={18} color={colors.warning} />
        <Text variant="caption" tone="muted" style={{ flex: 1 }}>
          This ledger lives only on this phone and does not sync anywhere. If you sign into a server account later,
          we'll offer to import it — and you can export a backup any time from Settings → Backups.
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
