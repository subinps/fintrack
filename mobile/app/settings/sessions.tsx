import React, { useState } from 'react';
import { View } from 'react-native';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  InlineBanner,
  ListItem,
  Screen,
  SectionHeader,
  Sheet,
  SkeletonList,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import { useGetSessions, useRevokeOtherSessions, useRevokeSession } from '../../src/hooks/useQueries';
import { useAlert } from '../../src/context/AlertContext';
import { useAuth } from '../../src/context/AuthContext';

const VISIBLE = 4;

function deviceIcon(device: string) {
  const lower = device.toLowerCase();
  if (lower.includes('mobile') || lower.includes('iphone') || lower.includes('android')) return 'phone-portrait-outline' as const;
  if (lower.includes('mac') || lower.includes('windows') || lower.includes('linux')) return 'laptop-outline' as const;
  return 'globe-outline' as const;
}

function ago(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

export default function ActiveSessionsScreen() {
  const { showAlert } = useAlert();
  const { isLocalMode } = useAuth();
  const snackbar = useSnackbar();
  const { data: sessions, isLoading, refetch } = useGetSessions();
  const revokeSession = useRevokeSession();
  const revokeOthers = useRevokeOtherSessions();

  const [showPassword, setShowPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const rows = sessions ?? [];
  const visible = showAll ? rows : rows.slice(0, VISIBLE);

  const confirmRevoke = (id: string, device: string) => {
    showAlert('Log out this device', `${device || 'This device'} loses access immediately.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log out',
        style: 'destructive',
        onPress: async () => {
          try {
            await revokeSession.mutateAsync(id);
            void refetch();
            snackbar.show({ message: 'Device signed out' });
          } catch (error) {
            snackbar.show({ message: 'Could not sign that device out', tone: 'expense' });
          }
        },
      },
    ]);
  };

  const confirmOthers = async () => {
    if (!password) {
      setPasswordError('Enter your password to sign the other devices out.');
      return;
    }
    setPasswordError(null);
    try {
      await revokeOthers.mutateAsync(password);
      setShowPassword(false);
      setPassword('');
      void refetch();
      snackbar.show({ message: 'Other devices signed out' });
    } catch (error) {
      setPasswordError('That password did not work. Try again.');
    }
  };

  return (
    <Screen title="Sessions" eyebrow="Security">
      {isLocalMode ? (
        <InlineBanner
          tone="info"
          icon="cloud-offline-outline"
          title="This device is your only sign-in"
          body="In local mode the ledger lives on this phone: there are no other devices to list and nothing to revoke. Signing in elsewhere needs a FinTrack server."
        />
      ) : (
        <Text variant="body" tone="muted">
          Every sign-in is a row here. Revoke anything you do not recognise; the current device stays signed in.
        </Text>
      )}

      {isLoading ? (
        <SkeletonList rows={3} />
      ) : rows.length === 0 ? (
        <EmptyState icon="shield-checkmark-outline" title="No sessions listed" body="Sign-in records appear here after your next login." />
      ) : (
        <View style={{ gap: space.sm }}>
          <SectionHeader
            title="Signed in"
            hint={`${rows.length} ${rows.length === 1 ? 'device' : 'devices'}`}
          />
          <Card padding={0}>
            {visible.map((session, index) => (
              <ListItem
                key={session.id}
                title={session.device || 'Unknown device'}
                subtitle={`${session.ip} · ${ago(session.lastActive)}`}
                icon={deviceIcon(session.device || '')}
                iconTone={session.isCurrent ? 'primary' : undefined}
                trailing={
                  session.isCurrent ? (
                    <Chip label="This device" tone="primary" />
                  ) : (
                    <Button
                      label="Revoke"
                      variant="ghost"
                      size="sm"
                      icon="log-out-outline"
                      onPress={() => confirmRevoke(session.id, session.device)}
                    />
                  )
                }
                divider={index < visible.length - 1}
              />
            ))}
          </Card>
          {rows.length > VISIBLE ? (
            <Button
              label={showAll ? 'Show fewer' : `Show all ${rows.length} sessions`}
              variant="ghost"
              size="sm"
              onPress={() => setShowAll(!showAll)}
            />
          ) : null}
        </View>
      )}

      {rows.length > 1 ? (
        <Button
          label="Log out all other devices"
          variant="outline"
          icon="shield-outline"
          fullWidth
          onPress={() => {
            setPassword('');
            setPasswordError(null);
            setShowPassword(true);
          }}
        />
      ) : null}

      <Sheet
        visible={showPassword}
        onClose={() => setShowPassword(false)}
        title="Confirm logout"
        description="Your password proves it is really you."
      >
        <View style={{ gap: space.md }}>
          <TextField
            label="Password"
            value={password}
            onChangeText={(text) => {
              setPassword(text);
              setPasswordError(null);
            }}
            secureTextEntry
            autoFocus
            error={passwordError ?? undefined}
          />
          <Button
            label="Log out other devices"
            fullWidth
            variant="danger"
            loading={revokeOthers.isPending}
            onPress={() => void confirmOthers()}
          />
        </View>
      </Sheet>
    </Screen>
  );
}
