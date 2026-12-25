import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Linking, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import axios from 'axios';
import { useAuth } from '../../context/AuthContext';
import { useAlert } from '../../context/AlertContext';
import {
  Button,
  Chip,
  Dialog,
  Text,
  TextField,
  useTheme,
} from '../../design-system';
import { radius, space } from '../../design-system/tokens';
import api, { getApiBaseUrl, setApiBaseUrl } from '../../lib/api';
import { errorMessage } from '../../lib/notify';
import * as SecureStore from '../../lib/secureStore';
import { GoogleAuthCancelledError, signInWithGoogleBrowser } from '../../services/googleAuth';
import { detectDeviceTimeZone } from '../../lib/timezone';
import { AuthScaffold } from './AuthScaffold';
import {
  FloatingSphereOrb,
  LiquidAuthHeroHeader,
  LiquidWaveOverlay,
  type AuthMode,
} from './LiquidOrbStage';

export function AuthFlowScreen({ initialMode }: { initialMode: AuthMode }) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [waveActive, setWaveActive] = useState(false);
  const [waveDirection, setWaveDirection] = useState<'toRegister' | 'toLogin'>('toRegister');
  const pendingModeRef = useRef<AuthMode | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(true);
  const [smtpConfigured, setSmtpConfigured] = useState(true);
  const [passwordSetupEmail, setPasswordSetupEmail] = useState<string | null>(null);
  const [sendingSetup, setSendingSetup] = useState(false);
  const [setupSent, setSetupSent] = useState(false);
  const [registerSuccess, setRegisterSuccess] = useState(false);
  const [resending, setResending] = useState(false);
  const [errors, setErrors] = useState<{
    name?: string;
    email?: string;
    password?: string;
    general?: string;
  }>({});

  const [showSettings, setShowSettings] = useState(false);
  const [customUrl, setCustomUrl] = useState('');
  const [testingConnection, setTestingConnection] = useState(false);
  const [testResult, setTestResult] = useState<'success' | 'error' | null>(null);

  const { signIn } = useAuth();
  const router = useRouter();
  const { showAlert } = useAlert();
  const { colors, reduceMotion } = useTheme();

  const isLogin = mode === 'login';

  const refreshCapabilities = useCallback(async () => {
    try {
      const res = await api.get('/auth/capabilities', { timeout: 5000 });
      if (typeof res.data?.googleEnabled === 'boolean') setGoogleEnabled(res.data.googleEnabled);
      if (typeof res.data?.smtpConfigured === 'boolean') setSmtpConfigured(res.data.smtpConfigured);
    } catch {
      // Keep defaults when offline or pointing at an older server.
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const savedUrl = await SecureStore.getItemAsync('custom_api_url');
      setCustomUrl(savedUrl || api.defaults.baseURL || '');
    })();
    void refreshCapabilities();
  }, [refreshCapabilities]);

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

  const switchModeWithWave = (next: AuthMode) => {
    if (waveActive || next === mode) return;
    setErrors({});
    setPasswordSetupEmail(null);
    setSetupSent(false);
    setRegisterSuccess(false);

    if (reduceMotion) {
      setMode(next);
      return;
    }

    pendingModeRef.current = next;
    setWaveDirection(next === 'register' ? 'toRegister' : 'toLogin');
    setWaveActive(true);
  };

  const handleWaveMidpoint = () => {
    if (pendingModeRef.current) {
      setMode(pendingModeRef.current);
      pendingModeRef.current = null;
    }
  };

  const strength = (() => {
    if (password.length === 0) return { label: '', ratio: 0, color: colors.border };
    if (password.length < 6) return { label: 'Weak', ratio: 0.25, color: colors.expense };
    const hasNumber = /\d/.test(password);
    const hasSpecial = /[!@#$%^&*(),.?":{}|<>]/.test(password);
    if (password.length >= 10 && hasNumber && hasSpecial) {
      return { label: 'Strong', ratio: 1, color: colors.income };
    }
    if (password.length >= 8 && hasNumber) {
      return { label: 'Good', ratio: 0.75, color: colors.primary };
    }
    return { label: 'Fair', ratio: 0.5, color: colors.warning };
  })();

  const saveCustomUrl = async () => {
    try {
      await setApiBaseUrl(customUrl || null);
    } catch (error: unknown) {
      const msg =
        error instanceof Error
          ? error.message
          : 'Enter a full URL starting with http:// or https://';
      showAlert('Invalid server URL', msg);
      return;
    }
    setShowSettings(false);
    void refreshCapabilities();
    showAlert('Saved', 'Server URL updated. Restart the app if the connection still fails.');
  };

  const resetToDefault = async () => {
    setTestResult(null);
    await setApiBaseUrl(null);
    setCustomUrl((await getApiBaseUrl()) || '');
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
    setResending(true);
    try {
      await api.post('/auth/resend-verification', { email });
      showAlert('Sent', 'Verification email sent. Check your inbox.');
    } catch (error: any) {
      showAlert('Error', errorMessage(error, 'Failed to send email.'));
    } finally {
      setResending(false);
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
      showAlert('Error', errorMessage(error, 'Could not send password setup link.'));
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
      // errorMessage surfaces the lockout wait ("Try again in Xs") on 429.
      const message = errorMessage(error, 'Connection failed. Check the server URL.');
      if (code === 'PASSWORD_NOT_SET') {
        setPasswordSetupEmail(email.trim());
        setErrors({ general: message });
      } else if (
        code === 'EMAIL_NOT_VERIFIED' ||
        (status === 403 && /verif|confirm.*email/i.test(String(message)))
      ) {
        const verifyMsg = 'Please verify your email address before signing in.';
        setErrors({ general: verifyMsg });
        showAlert('Verify your email', verifyMsg, [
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

  const handleSignUp = async () => {
    setErrors({});
    setPasswordSetupEmail(null);
    setSetupSent(false);
    const next: typeof errors = {};
    if (!name.trim()) next.name = 'Your name is required';
    if (!email) next.email = 'Email address is required';
    else if (!/\S+@\S+\.\S+/.test(email)) next.email = 'Please enter a valid email';
    if (!password) next.password = 'Password is required';
    else if (password.length < 8) next.password = 'Use at least 8 characters';
    if (Object.keys(next).length > 0) {
      setErrors(next);
      return;
    }
    if (!agreed) {
      setErrors({ general: 'Agree to the terms to create an account.' });
      return;
    }

    setLoading(true);
    try {
      const res = await api.post('/auth/register', {
        name: name.trim(),
        email,
        password,
        timezone: detectDeviceTimeZone(),
      });
      if (res.data?.requiresVerification === false) {
        showAlert('Account created', res.data?.message || 'You can sign in now with your email and password.');
        setPassword('');
        setMode('login');
      } else {
        setRegisterSuccess(true);
      }
    } catch (error: any) {
      const code = error.response?.data?.code;
      const message = errorMessage(error, 'Could not create the account');
      if (code === 'PASSWORD_NOT_SET') {
        setPasswordSetupEmail(email.trim());
      }
      setErrors({ general: message });
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleAuth = async () => {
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

  if (registerSuccess) {
    return (
      <AuthScaffold
        title="Check your inbox"
        icon="mail-outline"
        subtitle={`We sent a verification link to ${email}. Open it, then sign in.`}
        footer={
          <>
            <Button
              label="Go to sign in"
              size="lg"
              fullWidth
              onPress={() => {
                setRegisterSuccess(false);
                switchModeWithWave('login');
              }}
            />
            <Button
              label={resending ? 'Sending…' : 'Resend email'}
              variant="outline"
              fullWidth
              loading={resending}
              onPress={() => void handleResendVerification()}
            />
          </>
        }
      >
        <Text variant="body" tone="muted">
          The link expires in 24 hours. If it does not arrive, check spam or resend it.
        </Text>
      </AuthScaffold>
    );
  }

  return (
    <AuthScaffold
      title={isLogin ? 'Welcome back' : 'Create your account'}
      hero={
        <LiquidAuthHeroHeader
          mode={mode}
          eyebrow={isLogin ? 'RETURNING SESSION' : 'NEW WORKSPACE'}
          title={isLogin ? 'Welcome back' : 'Start your ledger'}
          subtitle={
            isLogin
              ? 'Sign in to keep your ledger balanced.'
              : 'One ledger for spending, income and every transfer.'
          }
          onBack={!isLogin && router.canGoBack() ? () => router.back() : undefined}
          onSwitchMode={() => switchModeWithWave(isLogin ? 'register' : 'login')}
        />
      }
      overlay={
        <LiquidWaveOverlay
          active={waveActive}
          direction={waveDirection}
          onMidpoint={handleWaveMidpoint}
          onComplete={() => setWaveActive(false)}
        />
      }
      footer={
        isLogin ? (
          <>
            <Button
              label={loading ? 'Signing in…' : 'Sign in'}
              size="lg"
              fullWidth
              loading={loading}
              disabled={loading || googleLoading}
              onPress={() => void handleLogin()}
            />
            <Button
              label="Create an account"
              variant="outline"
              fullWidth
              icon="person-add-outline"
              disabled={waveActive}
              onPress={() => switchModeWithWave('register')}
            />
            <View style={styles.chipRow}>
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
        ) : (
          <>
            <Button
              label={loading ? 'Creating…' : 'Create account'}
              size="lg"
              fullWidth
              loading={loading}
              disabled={loading || googleLoading}
              onPress={() => void handleSignUp()}
            />
            <Pressable
              accessibilityRole="link"
              accessibilityLabel="Already have an account, sign in"
              disabled={waveActive}
              onPress={() => switchModeWithWave('login')}
              style={({ pressed }) => [styles.centerLink, { opacity: pressed ? 0.6 : 1 }]}
              android_ripple={{ color: colors.borderStrong, borderless: true, radius: 20 }}
            >
              <Text variant="label" tone="muted">
                Already have an account?{' '}
                <Text variant="label" color={colors.primaryStrong}>
                  Sign in
                </Text>
              </Text>
            </Pressable>
          </>
        )
      }
    >
      <View style={styles.formInner}>
        <FloatingSphereOrb
          size={62}
          variant="subtle"
          durationMs={4100}
          style={[styles.formOrb, isLogin ? { right: -22, bottom: -10 } : { left: -22, bottom: -10 }]}
        />

        {passwordSetupEmail ? (
          <View
            style={[
              styles.setupBanner,
              { borderColor: colors.primary, backgroundColor: colors.surface },
            ]}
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
          <View style={styles.errorRow}>
            <Ionicons name="alert-circle" size={18} color={colors.expense} />
            <Text variant="caption" tone="expense" style={{ flex: 1 }}>
              {errors.general}
            </Text>
          </View>
        ) : null}

        {!isLogin ? (
          <Animated.View
            key="field-name"
            entering={reduceMotion ? undefined : FadeInDown.delay(40).duration(220)}
          >
            <TextField
              label="Full name"
              icon="person-outline"
              placeholder="Your name"
              value={name}
              onChangeText={(value) => {
                setName(value);
                if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
              }}
              error={errors.name}
              autoCapitalize="words"
              autoComplete="name"
              textContentType="name"
              returnKeyType="next"
            />
          </Animated.View>
        ) : null}

        <Animated.View
          key={`field-email-${mode}`}
          entering={reduceMotion ? undefined : FadeInDown.delay(isLogin ? 30 : 80).duration(220)}
        >
          <TextField
            label="Email"
            icon="mail-outline"
            placeholder="name@example.com"
            value={email}
            onChangeText={(value) => {
              setEmail(value);
              if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
            }}
            error={errors.email}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            returnKeyType="next"
          />
        </Animated.View>

        <Animated.View
          key={`field-pass-${mode}`}
          entering={reduceMotion ? undefined : FadeInDown.delay(isLogin ? 70 : 120).duration(220)}
          style={{ gap: space.xs }}
        >
          <TextField
            label="Password"
            icon="lock-closed-outline"
            placeholder={isLogin ? 'Your password' : 'At least 8 characters'}
            value={password}
            onChangeText={(value) => {
              setPassword(value);
              if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
            }}
            error={errors.password}
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            autoComplete={isLogin ? 'password' : 'password-new'}
            textContentType={isLogin ? 'password' : 'newPassword'}
            returnKeyType="go"
            onSubmitEditing={() => void (isLogin ? handleLogin() : handleSignUp())}
            trailing={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                hitSlop={8}
                onPress={() => setShowPassword((value) => !value)}
                style={({ pressed }) => [
                  {
                    width: 48,
                    height: 48,
                    marginRight: -space.md,
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: pressed ? 0.6 : 1,
                  },
                ]}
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
          {!isLogin && password.length > 0 ? (
            <View style={styles.strengthRow}>
              <View style={[styles.strengthTrack, { backgroundColor: colors.surfaceStrong }]}>
                <View
                  style={[
                    styles.strengthFill,
                    { backgroundColor: strength.color, width: `${Math.round(strength.ratio * 100)}%` },
                  ]}
                />
              </View>
              <Text variant="caption" color={strength.color}>
                {strength.label}
              </Text>
            </View>
          ) : null}
        </Animated.View>

        {!isLogin ? (
          <Animated.View
            key="field-agree"
            entering={reduceMotion ? undefined : FadeInDown.delay(150).duration(220)}
          >
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: agreed }}
              accessibilityLabel="Agree to the terms of service and privacy policy"
              onPress={() => {
                setAgreed((value) => !value);
                if (errors.general) setErrors((prev) => ({ ...prev, general: undefined }));
              }}
              style={({ pressed }) => [styles.agree, { opacity: pressed ? 0.6 : 1 }]}
              android_ripple={{ color: colors.borderStrong, borderless: true, radius: 20 }}
            >
              <View
                style={[
                  styles.checkbox,
                  {
                    borderColor: agreed ? colors.primary : colors.borderStrong,
                    backgroundColor: agreed ? colors.primarySolid : 'transparent',
                  },
                ]}
              >
                {agreed ? <Ionicons name="checkmark" size={14} color={colors.onPrimary} /> : null}
              </View>
              <Text variant="caption" tone="muted" style={{ flex: 1 }}>
                I agree to the{' '}
                <Text variant="caption" color={colors.primaryStrong} onPress={() => Linking.openURL('https://fynd.money/terms')}>
                  terms
                </Text>{' '}
                and{' '}
                <Text
                  variant="caption"
                  color={colors.primaryStrong}
                  onPress={() => Linking.openURL('https://fynd.money/privacy')}
                >
                  privacy policy
                </Text>
                .
              </Text>
            </Pressable>
          </Animated.View>
        ) : null}

        {googleEnabled || (isLogin && smtpConfigured) ? (
          <Animated.View
            key={`field-actions-${mode}`}
            entering={reduceMotion ? undefined : FadeInDown.delay(isLogin ? 110 : 180).duration(220)}
            style={styles.actionsStack}
          >
            {googleEnabled ? (
              <Button
                label={googleLoading ? 'Connecting Google…' : 'Continue with Google'}
                variant="outline"
                size="lg"
                fullWidth
                icon="logo-google"
                loading={googleLoading}
                disabled={loading || googleLoading}
                onPress={() => void handleGoogleAuth()}
              />
            ) : null}

            {isLogin && smtpConfigured ? (
              <Pressable
                accessibilityRole="link"
                accessibilityLabel="Forgot password"
                onPress={() => router.push('/auth/forgot-password')}
                style={({ pressed }) => [styles.forgotLink, { minHeight: 48, justifyContent: 'center', opacity: pressed ? 0.6 : 1 }]}
                android_ripple={{ color: colors.borderStrong, borderless: true, radius: 20 }}
              >
                <Text variant="label" color={colors.primaryStrong}>
                  Forgot password?
                </Text>
              </Pressable>
            ) : null}
          </Animated.View>
        ) : null}
      </View>

      <Dialog
        visible={showSettings}
        title="Server settings"
        message="Point the app at your fynd.money API. Leave the default for the hosted server."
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

const styles = StyleSheet.create({
  formInner: {
    position: 'relative',
    gap: space.lg,
  },
  formOrb: {
    position: 'absolute',
    opacity: 0.35,
  },
  setupBanner: {
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    gap: space.sm,
  },
  errorRow: {
    flexDirection: 'row',
    gap: space.sm,
    alignItems: 'flex-start',
  },
  actionsStack: {
    gap: space.md,
  },
  chipRow: {
    flexDirection: 'row',
    gap: space.sm,
    justifyContent: 'center',
    flexWrap: 'wrap',
  },
  centerLink: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  forgotLink: {
    alignSelf: 'center',
    minHeight: 44,
    justifyContent: 'center',
  },
  strengthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  strengthTrack: {
    flex: 1,
    height: 4,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  strengthFill: {
    height: 4,
    borderRadius: radius.pill,
  },
  agree: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.sm,
    minHeight: 44,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: radius.xs - 2,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
});
