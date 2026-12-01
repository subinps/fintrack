import React, { useState } from 'react';
import {
  StyleProp,
  StyleSheet,
  TextInput,
  TextInputProps,
  View,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from './ThemeProvider';
import { Text, fontScaleFactor } from './Text';
import { figures, fontFamily, radius, space, typeScale } from './tokens';

export interface TextFieldProps extends Omit<TextInputProps, 'style'> {
  label?: string;
  hint?: string;
  error?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  /** Money entry: mono figures at display size. */
  amount?: boolean;
  prefix?: string;
  suffix?: string;
  containerStyle?: StyleProp<ViewStyle>;
  /** Renders a flat field with no border, for sheets and inline editing. */
  bare?: boolean;
  /** Trailing control inside the field, e.g. a password reveal toggle. */
  trailing?: React.ReactNode;
}

export function TextField({
  label,
  hint,
  error,
  icon,
  amount = false,
  prefix,
  suffix,
  containerStyle,
  bare,
  trailing,
  onFocus,
  onBlur,
  ...rest
}: TextFieldProps) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const borderColor = error ? colors.expense : focused ? colors.primary : bare ? 'transparent' : colors.border;

  return (
    <View style={[{ gap: space.xs }, containerStyle]}>
      <View style={styles.stack}>
      <View
        style={[
          styles.field,
          {
            borderColor,
            backgroundColor: bare ? 'transparent' : colors.surface,
            minHeight: amount ? 74 : 52,
            paddingHorizontal: space.lg,
          },
        ]}
      >
        {icon ? <Ionicons name={icon} size={18} color={colors.mutedForeground} /> : null}
        {prefix ? (
          <Text variant={amount ? 'h1' : 'body'} tone="muted" tabular={amount} monoSize={amount ? 'h1' : undefined}>
            {prefix}
          </Text>
        ) : null}
        <TextInput
          {...rest}
          allowFontScaling={false}
          accessibilityLabel={rest.accessibilityLabel ?? label}
          aria-label={label}
          placeholderTextColor={colors.mutedForeground}
          selectionColor={colors.primary}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[
            styles.input,
            {
              color: error ? colors.expense : colors.foreground,
              fontFamily: amount ? figures.h2.family : fontFamily.regular,
              fontSize: (amount ? figures.h2.size : typeScale.body.size) * fontScaleFactor(),
              lineHeight: (amount ? figures.h2.lineHeight : typeScale.body.lineHeight) * fontScaleFactor(),
              letterSpacing: amount ? figures.h2.tracking : 0,
              paddingVertical: amount ? space.md : 0,
            },
          ]}
        />
        {trailing}
        {suffix ? (
          <Text variant="label" tone="muted">
            {suffix}
          </Text>
        ) : null}
      </View>
      {label ? (
        <Text variant="caption" tone="muted">
          {label}
        </Text>
      ) : null}
      </View>
      {error ? (
        <Text variant="caption" tone="expense">
          {error}
        </Text>
      ) : hint ? (
        <Text variant="caption" tone="muted">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    flexDirection: 'column-reverse',
    gap: space.xs,
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderWidth: 1,
    borderRadius: radius.sm,
  },
  input: {
    flex: 1,
    padding: 0,
    margin: 0,
  },
});
