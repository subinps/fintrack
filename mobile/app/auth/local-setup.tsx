import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../src/context/AuthContext';
import { Button, Text, TextField, useTheme } from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import { AuthScaffold } from '../../src/features/auth/AuthScaffold';

export default function LocalSetup() {
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const { enterLocalMode } = useAuth();
  const router = useRouter();
  const { colors } = useTheme();

  const handleContinue = async () => {
    if (!name.trim()) {
      setNameError('Please enter your name to continue.');
      setSubmitError(null);
      return;
    }
    setNameError(null);
    setSubmitError(null);
    setLoading(true);
    try {
      await enterLocalMode(name.trim());
    } catch (err) {
      const msg =
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : 'Could not set up the offline profile. Please try again.';
      setSubmitError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthScaffold
      title="Use it offline"
      subtitle="Always free. Your ledger stays on this phone, and you can upgrade to fynd Plus later from Settings."
      icon="phone-portrait-outline"
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/auth/login'))}
      footer={
        <>
          <Button
            label={loading ? 'Setting up…' : 'Start with this device'}
            size="lg"
            fullWidth
            loading={loading}
            disabled={loading || !name.trim()}
            onPress={() => void handleContinue()}
          />
          <Button
            label="Back to sign in"
            variant="ghost"
            fullWidth
            onPress={() => router.replace('/auth/login')}
          />
        </>
      }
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
          we'll offer to import it, and you can export a backup any time from Settings → Backups.
        </Text>
      </View>

      <TextField
        label="Your name"
        icon="person-outline"
        placeholder="What should the ledger call you?"
        value={name}
        error={nameError ?? undefined}
        onChangeText={(next) => {
          setName(next);
          if (nameError && next.trim()) setNameError(null);
          if (submitError) setSubmitError(null);
        }}
        autoCapitalize="words"
        autoComplete="name"
        returnKeyType="done"
        onSubmitEditing={() => void handleContinue()}
      />

      {submitError ? (
        <View style={{ flexDirection: 'row', gap: space.xs, alignItems: 'flex-start' }}>
          <Ionicons name="alert-circle" size={16} color={colors.expense} />
          <Text variant="caption" color={colors.expense} accessibilityLiveRegion="polite" style={{ flex: 1 }}>
            {submitError}
          </Text>
        </View>
      ) : null}

      {!name.trim() && !nameError ? (
        <Text variant="caption" tone="muted" accessibilityLiveRegion="polite">
          Enter your name to continue.
        </Text>
      ) : null}
    </AuthScaffold>
  );
}
