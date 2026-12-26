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
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import { useGetSessions, useGetUser, useRevokeOtherSessions, useRevokeSession, type Session } from '../../src/hooks/useQueries';
import { useAlert } from '../../src/context/AlertContext';
import { useAuth } from '../../src/context/AuthContext';

const VISIBLE = 6;

function isMobileDevice(device?: string | null): boolean {
  const lower = (device || '').toLowerCase();
  return (
    lower.includes('mobile') ||
    lower.includes('iphone') ||
    lower.includes('ipad') ||
    lower.includes('android') ||
    lower.includes('ios') ||
    lower.includes('expo') ||
    lower.includes('fynd.money app') ||
    lower.includes('pixel') ||
    lower.includes('samsung') ||
    lower.includes('oneplus') ||
    lower.includes('xiaomi') ||
    lower.includes('redmi')
  );
}

function deviceIcon(device?: string | null) {
  if (isMobileDevice(device)) return 'phone-portrait-outline' as const;
  const lower = (device || '').toLowerCase();
  if (lower.includes('mac') || lower.includes('windows') || lower.includes('linux')) {
    return 'laptop-outline' as const;
  }
  return 'globe-outline' as const;
}

function cleanIp(ip?: string | null): string {
  if (!ip) return 'Unknown IP';
  const trimmed = ip.trim();
  if (trimmed.toLowerCase().startsWith('::ffff:')) return trimmed.slice(7);
  if (trimmed === '::1') return '127.0.0.1';
  return trimmed;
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
  const { data: user } = useGetUser();
  const { data: sessions, isLoading, refetch } = useGetSessions();
  const revokeSession = useRevokeSession();
  const revokeOthers = useRevokeOtherSessions();

  const hasPassword = user?.hasPassword !== false;
  const [showPassword, setShowPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const rows = sessions ?? [];
  const currentSession = rows.find((s) => s.isCurrent);
  const otherSessions = rows.filter((s) => !s.isCurrent);
  const visibleOthers = showAll ? otherSessions : otherSessions.slice(0, VISIBLE);

  const confirmRevoke = (id: string, device?: string | null) => {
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
          } catch {
            snackbar.show({ message: 'Could not sign that device out', tone: 'expense' });
          }
        },
      },
    ]);
  };

  const confirmOthers = async () => {
    if (hasPassword && !password) {
      setPasswordError('Enter your password to sign the other devices out.');
      return;
    }
    setPasswordError(null);
    try {
      await revokeOthers.mutateAsync(hasPassword ? { password } : { confirm: 'REVOKE' });
      setShowPassword(false);
      setPassword('');
      void refetch();
      snackbar.show({ message: 'Other devices signed out' });
    } catch {
      setPasswordError('Could not revoke other sessions. Check your password and try again.');
    }
  };

  const renderSessionRow = (session: Session, index: number, total: number) => (
    <ListItem
      key={session.id}
      title={session.device || 'Unknown device'}
      subtitle={`${cleanIp(session.ip)} · ${session.isCurrent ? 'Active now' : ago(session.lastActive)}`}
      icon={deviceIcon(session.device)}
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
      divider={index < total - 1}
    />
  );

  return (
    <Screen title="Sessions" eyebrow="Security" info="security">
      {isLocalMode ? (
        <InlineBanner
          tone="info"
          icon="cloud-offline-outline"
          title="This device is your only sign-in"
          body="In local mode the ledger lives on this phone: there are no other devices to list and nothing to revoke. Signing in elsewhere needs a fynd.money server."
        />
      ) : (
        <Text variant="body" tone="muted">
          Every signed-in phone and browser appears here. Revoke anything you do not recognise.
        </Text>
      )}

      {isLoading ? (
        <SkeletonList rows={3} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon="shield-checkmark-outline"
          title="No sessions listed"
          body="Sign-in records appear here after your next login."
        />
      ) : (
        <View style={{ gap: space.md }}>
          {currentSession ? (
            <View style={{ gap: space.sm }}>
              <SectionHeader title="Current device" />
              <Card padding={0}>{renderSessionRow(currentSession, 0, 1)}</Card>
            </View>
          ) : null}

          {otherSessions.length > 0 ? (
            <View style={{ gap: space.sm }}>
              <SectionHeader
                title={currentSession ? 'Other devices' : 'Signed-in devices'}
                hint={`${otherSessions.length} ${otherSessions.length === 1 ? 'device' : 'devices'}`}
              />
              <Card padding={0}>
                {visibleOthers.map((session, index) => renderSessionRow(session, index, visibleOthers.length))}
              </Card>
              {otherSessions.length > VISIBLE ? (
                <Button
                  label={showAll ? 'Show fewer' : `Show all ${otherSessions.length} other sessions`}
                  variant="ghost"
                  size="sm"
                  onPress={() => setShowAll(!showAll)}
                />
              ) : null}
            </View>
          ) : null}
        </View>
      )}

      {otherSessions.length > 0 ? (
        <Button
          label="Log out all other devices"
          variant="outline"
          icon="shield-outline"
          fullWidth
          onPress={() => {
            if (!hasPassword) {
              showAlert(
                'Log out all other devices',
                'Every other signed-in browser and phone will lose access immediately.',
                [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Log out others',
                    style: 'destructive',
                    onPress: () => void confirmOthers(),
                  },
                ],
              );
              return;
            }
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
        footer={
          <Button
            label="Log out other devices"
            fullWidth
            variant="danger"
            loading={revokeOthers.isPending}
            onPress={() => void confirmOthers()}
          />
        }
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
        </View>
      </Sheet>
    </Screen>
  );
}
