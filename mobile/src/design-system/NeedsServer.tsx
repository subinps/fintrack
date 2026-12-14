import React from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { Button } from './Button';
import { Card } from './Card';
import { radius, space } from './tokens';

interface needsServerProps {
  /** What cannot run on a device, short: "MCP access", "Passwords". */
  feature: string;
  title: string;
  body: string;
  /** What keeps working on this device; each line is rendered with a check. */
  offlineNotes?: string[];
  /** One step the person can take, e.g. opening Settings. */
  actionLabel?: string;
  onAction?: () => void;
  actionIcon?: keyof typeof Ionicons.glyphMap;
  style?: StyleProp<ViewStyle>;
}

/**
 * Local mode has no server, and some features genuinely need one. This card says which
 * feature, why it cannot work here, and what does - instead of a form that fails on submit.
 */
export function NeedsServer({
  feature,
  title,
  body,
  offlineNotes,
  actionLabel,
  onAction,
  actionIcon = 'settings-outline',
  style,
}: needsServerProps) {
  const { colors } = useTheme();

  return (
    <Card padding={space.lg} style={[{ gap: space.md }, style]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: radius.md,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: `${colors.warning}1F`,
          }}
        >
          <Ionicons name="cloud-offline-outline" size={20} color={colors.warning} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="label" tone="muted">
            {feature} needs a fynd.money server
          </Text>
          <Text variant="title">{title}</Text>
        </View>
      </View>

      <Text variant="body" tone="muted">
        {body}
      </Text>

      {offlineNotes?.length ? (
        <View style={{ gap: space.xs }}>
          <Text variant="caption" tone="muted">
            Still working on this device
          </Text>
          {offlineNotes.map((note) => (
            <View key={note} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm }}>
              <Ionicons name="checkmark-circle-outline" size={16} color={colors.income} style={{ marginTop: 2 }} />
              <Text variant="body" style={{ flex: 1 }}>
                {note}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      <Text variant="caption" tone="muted">
        To turn this on: sign out, tap “Server settings” on the sign-in screen and enter your server address.
        Your ledger stays on this device until then.
      </Text>

      {actionLabel && onAction ? (
        <Button label={actionLabel} variant="outline" size="sm" icon={actionIcon} onPress={onAction} />
      ) : null}
    </Card>
  );
}
