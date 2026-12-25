import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAlert } from '../../src/context/AlertContext';
import { Button, Text, TextField, useTheme } from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import api from '../../src/lib/api';
import { errorMessage } from '../../src/lib/notify';
import { AuthScaffold } from '../../src/features/auth/AuthScaffold';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const { showAlert } = useAlert();
  const { colors } = useTheme();

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/auth/login'));
  const handleReset = async () => {
    setError(null);
    if (!email) {
      setError('Enter the email address on your account');
      return;
    }
    if (!/\S+@\S+\.\S+/.test(email)) {
      setError('That does not look like an email address');
      return;
    }
    setLoading(true);
    try {
      await api.post('/auth/forgot-password', { email });
      setSuccess(true);
    } catch (requestError: any) {
      setError(errorMessage(requestError, 'Could not send the reset link. Try again.'));
    } finally {
      setLoading(false);
    }
  };

  const handleResendLink = async () => {
    setResending(true);
    try {
      await api.post('/auth/forgot-password', { email });
      showAlert('Sent', 'Reset link sent again.');
    } catch (requestError: any) {
      showAlert('Error', errorMessage(requestError, 'Could not resend the link'));
    } finally {
      setResending(false);
    }
  };

  if (success) {
    return (
      <AuthScaffold
        title="Check your inbox"
        icon="mail-open-outline"
        subtitle={`If an account exists for ${email}, a reset link is on its way.`}
        footer={
          <>
            <Button label="Back to sign in" size="lg" fullWidth onPress={goBack} />
            <Button
              label={resending ? 'Sending…' : 'Resend link'}
              variant="outline"
              fullWidth
              loading={resending}
              onPress={() => void handleResendLink()}
            />
          </>
        }
      >
        <Text variant="body" tone="muted">
          The link works once and expires in an hour. Nothing arrived? Check spam, or resend above.
        </Text>
      </AuthScaffold>
    );
  }

  return (
    <AuthScaffold
      title="Reset your password"
      subtitle="Enter your email and we send a one-time link to set a new password."
      onBack={goBack}
      footer={
        <>
          <Button
            label={loading ? 'Sending…' : 'Send reset link'}
            size="lg"
            fullWidth
            loading={loading}
            disabled={loading}
            onPress={() => void handleReset()}
          />
          <Button label="Back to sign in" variant="ghost" fullWidth onPress={goBack} />
        </>
      }
    >
      {error ? (
        <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
          <Ionicons name="alert-circle" size={18} color={colors.expense} />
          <Text variant="caption" tone="expense" style={{ flex: 1 }}>
            {error}
          </Text>
        </View>
      ) : null}

      <TextField
        label="Email"
        icon="mail-outline"
        placeholder="name@example.com"
        value={email}
        onChangeText={(value) => {
          setEmail(value);
          if (error) setError(null);
        }}
        error={error ?? undefined}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
        returnKeyType="send"
        onSubmitEditing={() => void handleReset()}
      />
    </AuthScaffold>
  );
}
