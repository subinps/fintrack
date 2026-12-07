import React, { useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../src/context/AuthContext';
import { useAlert } from '../../src/context/AlertContext';
import { Button, Text, TextField, useTheme } from '../../src/design-system';
import { radius, space } from '../../src/design-system/tokens';
import api from '../../src/lib/api';
import { AuthScaffold } from '../../src/features/auth/AuthScaffold';
import { GoogleAuthCancelledError, signInWithGoogleBrowser } from '../../src/services/googleAuth';

export default function Register() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [passwordSetupEmail, setPasswordSetupEmail] = useState<string | null>(null);
  const [sendingSetup, setSendingSetup] = useState(false);
  const [setupSent, setSetupSent] = useState(false);
  const [success, setSuccess] = useState(false);
  const [resending, setResending] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; email?: string; password?: string; general?: string }>({});
  const { signIn } = useAuth();
  const router = useRouter();
  const { showAlert } = useAlert();
  const { colors } = useTheme();

  const strength = (() => {
    if (password.length === 0) return { label: '', ratio: 0, color: colors.border };
    if (password.length < 6) return { label: 'Weak', ratio: 0.25, color: colors.expense };
    const hasNumber = /\d/.test(password);
    const hasSpecial = /[!@#$%^&*(),.?":{}|<>]/.test(password);
    if (password.length >= 10 && hasNumber && hasSpecial) return { label: 'Strong', ratio: 1, color: colors.income };
    if (password.length >= 8 && hasNumber) return { label: 'Good', ratio: 0.75, color: colors.primary };
    return { label: 'Fair', ratio: 0.5, color: colors.warning };
  })();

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
      await api.post('/auth/register', { name: name.trim(), email, password });
      setSuccess(true);
    } catch (error: any) {
      const code = error.response?.data?.code;
      const message = error.response?.data?.error || 'Could not create the account';
      if (code === 'PASSWORD_NOT_SET') {
        setPasswordSetupEmail(email.trim());
      }
      setErrors({ general: message });
    } finally {
      setLoading(false);
    }
  };

  const handleSendPasswordSetup = async () => {
    const targetEmail = (passwordSetupEmail || email).trim();
    if (!targetEmail) return;
    setSendingSetup(true);
    try {
      await api.post('/auth/request-password-setup', { email: targetEmail });
      setSetupSent(true);
      showAlert('Check your inbox', `We sent a link to ${targetEmail} to create your password.`);
    } catch (error: any) {
      showAlert('Error', error.response?.data?.error || 'Could not send password setup link');
    } finally {
      setSendingSetup(false);
    }
  };

  const handleResendVerification = async () => {
    setResending(true);
    try {
      await api.post('/auth/resend-verification', { email });
      showAlert('Sent', 'Verification email sent again.');
    } catch (error: any) {
      showAlert('Error', error.response?.data?.error || 'Could not resend the email');
    } finally {
      setResending(false);
    }
  };

  const handleGoogleSignUp = async () => {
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

  if (success) {
    return (
      <AuthScaffold
        title="Check your inbox"
        icon="mail-outline"
        subtitle={`We sent a verification link to ${email}. Open it, then sign in.`}
        footer={
          <>
            <Button label="Go to sign in" size="lg" fullWidth onPress={() => router.replace('/auth/login')} />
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
      title="Create your account"
      subtitle="One ledger for spending, income and every transfer between accounts."
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/auth/login'))}
      footer={
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Already have an account, sign in"
          onPress={() => router.replace('/auth/login')}
          style={({ pressed }) => [ styles.centerLink, { opacity: pressed ? 0.6 : 1 } ]}
      android_ripple={{ color: colors.borderStrong, borderless: true, radius: 20 }}
    >
          <Text variant="label" tone="muted">
            Already have an account?{' '}
            <Text variant="label" color={colors.primaryStrong}>
              Sign in
            </Text>
          </Text>
        </Pressable>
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
              ? 'We sent a setup link to your inbox. Open it to create a password, then sign in.'
              : 'This email is already linked to Google Sign-In. Create a password to also sign in with email, or continue with Google.'}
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

      <TextField
        label="Full name"
        icon="person-outline"
        placeholder="Your name"
        value={name}
        onChangeText={setName}
        error={errors.name}
        autoCapitalize="words"
        autoComplete="name"
        textContentType="name"
        returnKeyType="next"
      />

      <TextField
        label="Email"
        icon="mail-outline"
        placeholder="name@example.com"
        value={email}
        onChangeText={setEmail}
        error={errors.email}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
        returnKeyType="next"
      />

      <View style={{ gap: space.xs }}>
        <TextField
          label="Password"
          icon="lock-closed-outline"
          placeholder="At least 8 characters"
          value={password}
          onChangeText={setPassword}
          error={errors.password}
          secureTextEntry={!showPassword}
          autoCapitalize="none"
          autoComplete="password-new"
          textContentType="newPassword"
          returnKeyType="go"
          onSubmitEditing={() => void handleSignUp()}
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
        {password.length > 0 ? (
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
      </View>

      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: agreed }}
        accessibilityLabel="Agree to the terms of service and privacy policy"
        onPress={() => {
          setAgreed((value) => !value);
          if (errors.general) setErrors((previous) => ({ ...previous, general: undefined }));
        }}
        style={({ pressed }) => [ styles.agree, { opacity: pressed ? 0.6 : 1 } ]}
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
          <Text variant="caption" color={colors.primaryStrong} onPress={() => Linking.openURL('https://fintrack.com/terms')}>
            terms
          </Text>{' '}
          and{' '}
          <Text
            variant="caption"
            color={colors.primaryStrong}
            onPress={() => Linking.openURL('https://fintrack.com/privacy')}
          >
            privacy policy
          </Text>
          .
        </Text>
      </Pressable>

      <Button
        label={loading ? 'Creating…' : 'Create account'}
        size="lg"
        fullWidth
        loading={loading}
        disabled={loading || googleLoading}
        onPress={() => void handleSignUp()}
      />

      <Button
        label={googleLoading ? 'Connecting Google…' : 'Continue with Google'}
        variant="outline"
        size="lg"
        fullWidth
        icon="logo-google"
        loading={googleLoading}
        disabled={loading || googleLoading}
        onPress={() => void handleGoogleSignUp()}
      />
    </AuthScaffold>
  );
}

const styles = StyleSheet.create({
  errorRow: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  centerLink: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  strengthRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  strengthTrack: { flex: 1, height: 4, borderRadius: radius.pill, overflow: 'hidden' },
  strengthFill: { height: 4, borderRadius: radius.pill },
  agree: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, minHeight: 44 },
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
