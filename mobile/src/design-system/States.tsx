import React from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text } from './Text';
import { Button } from './Button';
import { radius, space } from './tokens';

interface emptyProps {
  icon?: keyof typeof Ionicons.glyphMap;
  title: string;
  body?: string;
  actionLabel?: string;
  onAction?: () => void;
  /** Secondary line of guidance under the button. */
  hint?: string;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function EmptyState({
  icon = 'sparkles-outline',
  title,
  body,
  actionLabel,
  onAction,
  hint,
  compact,
  style,
}: emptyProps) {
  const { colors, reduceMotion } = useTheme();
  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeInDown.duration(240)}
      style={[{ alignItems: 'center', gap: space.md, paddingVertical: compact ? space.xl : space.huge }, style]}
    >
      <View
        style={{
          width: compact ? 52 : 64,
          height: compact ? 52 : 64,
          borderRadius: radius.lg,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.primarySoft,
        }}
      >
        <Ionicons name={icon} size={compact ? 24 : 28} color={colors.primaryStrong} />
      </View>
      <View style={{ alignItems: 'center', gap: space.xs, maxWidth: 320 }}>
        <Text variant="h3" align="center">
          {title}
        </Text>
        {body ? (
          <Text variant="body" tone="muted" align="center">
            {body}
          </Text>
        ) : null}
      </View>
      {actionLabel && onAction ? (
        <Button
          label={actionLabel}
          onPress={onAction}
          variant="tonal"
          icon="add"
          size="sm"
          style={{ alignSelf: 'center' }}
        />
      ) : null}
      {hint ? (
        <Text variant="caption" tone="muted" align="center" style={{ maxWidth: 300 }}>
          {hint}
        </Text>
      ) : null}
    </Animated.View>
  );
}

export function ErrorState({
  title = 'That did not load',
  message,
  onRetry,
  compact,
  style,
}: {
  title?: string;
  message?: string;
  onRetry?: () => void;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors, reduceMotion } = useTheme();
  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeInDown.duration(220)}
      style={[{ alignItems: 'center', gap: space.md, paddingVertical: compact ? space.xl : space.huge }, style]}
    >
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: radius.lg,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: `${colors.expense}22`,
        }}
      >
        <Ionicons name="cloud-offline-outline" size={26} color={colors.expense} />
      </View>
      <View style={{ alignItems: 'center', gap: space.xs }}>
        <Text variant="h3" align="center">
          {title}
        </Text>
        <Text variant="body" tone="muted" align="center" style={{ maxWidth: 320 }}>
          {message ?? 'Check your connection — your data is safe and nothing was changed.'}
        </Text>
      </View>
      {onRetry ? (
        <Button
          label="Try again"
          variant="outline"
          size="sm"
          icon="refresh"
          onPress={onRetry}
          style={{ alignSelf: 'center' }}
        />
      ) : null}
    </Animated.View>
  );
}

export function InlineBanner({
  tone = 'info',
  icon = 'information-circle',
  title,
  body,
  actionLabel,
  onAction,
}: {
  tone?: 'info' | 'warning' | 'expense' | 'income';
  icon?: keyof typeof Ionicons.glyphMap;
  title: string;
  body?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const { colors } = useTheme();
  const accents = { info: colors.info, warning: colors.warning, expense: colors.expense, income: colors.income };
  const accent = accents[tone];
  return (
    <View
      style={{
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: `${accent}55`,
        backgroundColor: `${accent}14`,
        padding: space.md,
        flexDirection: 'row',
        gap: space.md,
        alignItems: 'flex-start',
      }}
    >
      <Ionicons name={icon} size={18} color={accent} style={{ marginTop: 2 }} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="label">{title}</Text>
        {body ? (
          <Text variant="caption" tone="muted">
            {body}
          </Text>
        ) : null}
      </View>
      {actionLabel && onAction ? (
        <Button label={actionLabel} variant="ghost" size="sm" onPress={onAction} />
      ) : null}
    </View>
  );
}
