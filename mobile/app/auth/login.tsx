import React, { useCallback, useEffect, useState } from 'react';
import { BackHandler, Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import axios from 'axios';
import { useAuth } from '../../src/context/AuthContext';
import { useAlert } from '../../src/context/AlertContext';
import {
  Button,
  Chip,
  Dialog,
  Text,
  TextField,
  useTheme,
} from '../../src/design-system';
import { radius, space } from '../../src/design-system/tokens';
import api, { getApiBaseUrl, setApiBaseUrl } from '../../src/lib/api';
import * as SecureStore from '../../src/lib/secureStore';
import { AuthScaffold } from '../../src/features/auth/AuthScaffold';
import { GoogleAuthCancelledError, signInWithGoogleBrowser } from '../../src/services/googleAuth';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [passwordSetupEmail, setPasswordSetupEmail] = useState<string | null>(null);
  const [sendingSetup, setSendingSetup] = useState(false);
  const [setupSent, setSetupSent] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string; general?: string }>({});
  const [showSettings, setShowSettings] = useState(false);
  const [customUrl, setCustomUrl] = useState('');
  const [testingConnection, setTestingConnection] = useState(false);
  const [testResult, setTestResult] = useState<'success' | 'error' | null>(null);
  const { signIn } = useAuth();
  const router = useRouter();
  const { showAlert } = useAlert();
  const { colors } = useTheme();

  useEffect(() => {
    void (async () => {
      const savedUrl = await SecureStore.getItemAsync('custom_api_url');
      setCustomUrl(savedUrl || api.defaults.baseURL || '');
    })();
  }, []);

  useEffect(() => {
    const backAction = () => {
      if (showSettings) {
        setShowSettings(false);
        return true;
      }
      return false;
    };
    const handler = BackHandler.addEventListener('hardwareBackPress', backAction);
    return () => handler.remove();
  }, [showSettings]);

  const saveCustomUrl = async () => {
    try {
      await setApiBaseUrl(customUrl || null);
    } catch (error: any) {
      showAlert('Invalid server URL', error?.message || 'Enter a full URL starting with http:// or https://');
      return;
    }
    setShowSettings(false);
    showAlert('Saved', 'Server URL updated. Restart the app if the connection still fails.');
  };

  const resetToDefault = async () => {
    setCustomUrl((await getApiBaseUrl()) || '');
    setTestResult(null);
    await setApiBaseUrl(null);
  };

  const handleTestConnection = async () => {
    if (!customUrl) {
      showAlert('Error', 'Please enter a URL first.');
      return;
    }
    setTestingConnection(true);
    setTestResult(null);
    try {
      const trimmed = customUrl.trim().replace(/\/+$/, '');
      const base = trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
      const response = await axios.get(`${base}/health`, { timeout: 5000 });
      setTestResult(response.status === 200 ? 'success' : 'error');
    } catch {
      setTestResult('error');
    } finally {
      setTestingConnection(false);
    }
  };

  const handleResendVerification = useCallback(async () => {
    if (!email) {
      showAlert('Error', 'Please enter your email address first.');
      return;
    }
    setLoading(true);
    try {
      await api.post('/auth/resend-verification', { email });
      showAlert('Sent', 'Verification email sent. Check your inbox.');
    } catch (error: any) {
      showAlert('Error', error.response?.data?.error || 'Failed to send email.');
    } finally {
      setLoading(false);
    }
  }, [email, showAlert]);

  const handleSendPasswordSetup = useCallback(async () => {
    const targetEmail = (passwordSetupEmail || email).trim();
    if (!targetEmail) {
      showAlert('Error', 'Please enter your email address first.');
      return;
    }
    setSendingSetup(true);
    try {
      await api.post('/auth/request-password-setup', { email: targetEmail });
      setSetupSent(true);
      showAlert('Check your inbox', `We sent a link to ${targetEmail} to create your password.`);
    } catch (error: any) {
      showAlert('Error', error.response?.data?.error || 'Could not send password setup link.');
    } finally {
      setSendingSetup(false);
    }
  }, [email, passwordSetupEmail, showAlert]);

  const handleLogin = async () => {
    setErrors({});
    setPasswordSetupEmail(null);
    setSetupSent(false);
    const next: typeof errors = {};
    if (!email) next.email = 'Email address is required';
    else if (!/\S+@\S+\.\S+/.test(email)) next.email = 'Please enter a valid email';
    if (!password) next.password = 'Password is required';
    if (Object.keys(next).length > 0) {
      setErrors(next);
      return;
    }

    setLoading(true);
    try {
      const response = await api.post('/auth/login', { email, password });
      const { accessToken, refreshToken, user } = response.data;
      await signIn(accessToken, refreshToken, user);
    } catch (error: any) {
      const status = error.response?.status;
      const code = error.response?.data?.code;
      const message = error.response?.data?.error || error.message || 'Connection failed. Check the server URL.';
      if (code === 'PASSWORD_NOT_SET') {
        setPasswordSetupEmail(email.trim());
        setErrors({ general: message });
      } else if (status === 403 && String(message).includes('verify')) {
        showAlert('Email not verified', 'Please verify your email address to sign in.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Resend email', onPress: handleResendVerification },
        ]);
      } else {
        setErrors({ general: message });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrors({});
    setGoogleLoading(true);
    try {
      const session = await signInWithGoogleBrowser();
      await signIn(session.accessToken, session.refreshToken, session.user);
    } catch (error: unknown) {
      if (error instanceof GoogleAuthCancelledError) return;
      setErrors({ general: (error as Error)?.message || 'Could not complete Google sign-in.' });
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <AuthScaffold
      title="Welcome back"
      subtitle="Sign in to keep your ledger balanced."
      footer={
        <>
          <Button
            label="Create an account"
            variant="outline"
            fullWidth
            icon="person-add-outline"
            onPress={() => router.push('/auth/register')}
          />
          <View style={{ flexDirection: 'row', gap: space.sm, justifyContent: 'center', flexWrap: 'wrap' }}>
            <Chip
              label="Server settings"
              icon="settings-outline"
              compact
              onPress={() => setShowSettings(true)}
            />
            <Chip
              label="Use offline"
              icon="phone-portrait-outline"
              compact
              onPress={() => router.replace('/auth/local-setup')}
            />
          </View>
        </>
      }
    >
      {passwordSetupEmail ? (
        <View
          style={{
            padding: space.md,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.primary,
            backgroundColor: colors.surface,
            gap: space.sm,
          }}
        >
          <Text variant="label" color={colors.foreground}>
            Create a password for {passwordSetupEmail}
          </Text>
          <Text variant="caption" tone="muted">
            {setupSent
              ? 'We sent a one-time setup link to your inbox. Create your password there, then sign in.'
              : 'You previously signed in with Google and have no password yet. Send a setup link to create a password, or continue with Google.'}
          </Text>
          <Button
            label={sendingSetup ? 'Sending…' : setupSent ? 'Setup link sent' : 'Send create-password link'}
            size="sm"
            loading={sendingSetup}
            disabled={sendingSetup || setupSent}
            onPress={() => void handleSendPasswordSetup()}
          />
        </View>
      ) : errors.general ? (
        <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
          <Ionicons name="alert-circle" size={18} color={colors.expense} />
          <Text variant="caption" tone="expense" style={{ flex: 1 }}>
            {errors.general}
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
          if (errors.email) setErrors((previous) => ({ ...previous, email: undefined }));
        }}
        error={errors.email}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
        returnKeyType="next"
      />

      <TextField
        label="Password"
        icon="lock-closed-outline"
        placeholder="Your password"
        value={password}
        onChangeText={(value) => {
          setPassword(value);
          if (errors.password) setErrors((previous) => ({ ...previous, password: undefined }));
        }}
        error={errors.password}
        secureTextEntry={!showPassword}
        autoCapitalize="none"
        autoComplete="password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={() => void handleLogin()}
        trailing={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
            hitSlop={10}
            onPress={() => setShowPassword((value) => !value)}
          
      style={({ pressed }) => [{ opacity: pressed ? 0.6 : 1 }]}
      android_ripple={{ color: colors.borderStrong, borderless: true, radius: 20 }}
    >
            <Ionicons
              name={showPassword ? 'eye-off-outline' : 'eye-outline'}
              size={19}
              color={colors.mutedForeground}
            />
          </Pressable>
        }
      />

      <Button
        label={loading ? 'Signing in…' : 'Sign in'}
        size="lg"
        fullWidth
        loading={loading}
        disabled={loading || googleLoading}
        onPress={() => void handleLogin()}
      />

      <Button
        label={googleLoading ? 'Connecting Google…' : 'Continue with Google'}
        variant="outline"
        size="lg"
        fullWidth
        icon="logo-google"
        loading={googleLoading}
        disabled={loading || googleLoading}
        onPress={() => void handleGoogleSignIn()}
      />

      <Pressable
        accessibilityRole="link"
        accessibilityLabel="Forgot password"
        onPress={() => router.push('/auth/forgot-password')}
        style={({ pressed }) => [ {  alignSelf: 'center', minHeight: 44, justifyContent: 'center'  }, { opacity: pressed ? 0.6 : 1 } ]}
      android_ripple={{ color: colors.borderStrong, borderless: true, radius: 20 }}
    >
        <Text variant="label" color={colors.primaryStrong}>
          Forgot password?
        </Text>
      </Pressable>

      <Dialog
        visible={showSettings}
        title="Server settings"
        message="Point the app at your FinTrack API. Leave the default for the hosted server."
        icon="settings-outline"
        onClose={() => setShowSettings(false)}
        actions={[
          { label: 'Cancel', variant: 'ghost', onPress: () => setShowSettings(false) },
          { label: 'Save', variant: 'filled', onPress: () => void saveCustomUrl() },
        ]}
      >
        <View style={{ gap: space.md }}>
          <TextField
            label="API URL"
            placeholder="https://your-api.com/api"
            value={customUrl}
            onChangeText={setCustomUrl}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
          <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
            <Button
              label={testingConnection ? 'Testing…' : 'Test connection'}
              variant="tonal"
              size="sm"
              icon="pulse-outline"
              loading={testingConnection}
              onPress={() => void handleTestConnection()}
            />
            <Button
              label="Reset to default"
              variant="ghost"
              size="sm"
              icon="refresh-outline"
              onPress={() => void resetToDefault()}
            />
          </View>
          {testResult ? (
            <Text variant="caption" tone={testResult === 'success' ? 'income' : 'expense'}>
              {testResult === 'success' ? 'Server answered the health check.' : 'No answer from that URL.'}
            </Text>
          ) : null}
        </View>
      </Dialog>
    </AuthScaffold>
  );
}
