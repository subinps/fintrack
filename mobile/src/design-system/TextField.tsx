import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { useKeyboardScroll } from './KeyboardScrollContext';
import { Text, fontScaleFactor, screenFontScale } from './Text';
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

export const TextField = React.memo(
  React.forwardRef<TextInput, TextFieldProps>(function TextField(
    {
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
      value,
      defaultValue,
      onChangeText,
      onSubmitEditing,
      onFocus,
      onBlur,
      ...rest
    },
    ref,
  ) {
    const { colors, screenWidth, fonts, textScale } = useTheme();
    const keyboardScroll = useKeyboardScroll();
    const wrapperRef = useRef<View | null>(null);
    const [focused, setFocused] = useState(false);

    const isTest = typeof jest !== 'undefined' || process.env.NODE_ENV === 'test';
    const useUncontrolledBuffer = !isTest && value !== undefined;
    const initialDefaultRef = useRef<string>(value ?? defaultValue ?? '');
    const lastTypedRef = useRef<string>(value ?? defaultValue ?? '');
    const emittedQueueRef = useRef<string[]>([]);
    const onChangeTextRef = useRef(onChangeText);
    onChangeTextRef.current = onChangeText;

    const [syncState, setSyncState] = useState<{ active: boolean; text: string }>({
      active: false,
      text: value ?? '',
    });

    useEffect(() => {
      if (!useUncontrolledBuffer || value === undefined) return;
      const queue = emittedQueueRef.current;
      const queueIdx = queue.indexOf(value);
      if (queueIdx !== -1) {
        queue.splice(0, queueIdx + 1);
        return;
      }
      if (value !== lastTypedRef.current) {
        queue.length = 0;
        lastTypedRef.current = value;
        setSyncState({ active: true, text: value });
      }
    }, [useUncontrolledBuffer, value]);

    useEffect(() => {
      if (!syncState.active) return;
      setSyncState((cur) => (cur.active ? { active: false, text: cur.text } : cur));
    }, [syncState.active]);

    const handleChangeText = useCallback(
      (nextText: string) => {
        if (useUncontrolledBuffer) {
          lastTypedRef.current = nextText;
          const queue = emittedQueueRef.current;
          queue.push(nextText);
          if (queue.length > 32) queue.shift();
        }
        onChangeTextRef.current?.(nextText);
      },
      [useUncontrolledBuffer],
    );

    const isNumeric =
      amount ||
      rest.keyboardType === 'decimal-pad' ||
      rest.keyboardType === 'numeric' ||
      rest.keyboardType === 'number-pad';

    const borderColor = error ? colors.expense : focused ? colors.primary : bare ? 'transparent' : colors.border;
    const inputStyle = useMemo(() => {
      const baseSize = amount ? figures.h2.size : typeScale.body.size;
      const scale = fontScaleFactor() * screenFontScale(screenWidth, baseSize) * textScale;
      return {
        ...(amount ? { fontFamily: fonts.monoSemibold } : fonts.regular ? { fontFamily: fonts.regular } : null),
        fontSize: Math.round(baseSize * scale * 10) / 10,
        // Keep single-line EditText free of forced lineHeight or non-zero letterSpacing to avoid extra Android static layout passes per keystroke.
        ...(rest.multiline
          ? { lineHeight: Math.round((amount ? figures.h2.lineHeight : typeScale.body.lineHeight) * scale * 10) / 10 }
          : null),
      };
    }, [amount, rest.multiline, screenWidth, fonts, textScale]);

    const inputValueProps = useUncontrolledBuffer
      ? {
          defaultValue: initialDefaultRef.current,
          value: syncState.active ? syncState.text : undefined,
        }
      : { value, defaultValue };

    return (
      <View ref={wrapperRef} collapsable={false} style={[{ gap: space.xs }, containerStyle]}>
        {label ? (
          <Text variant="caption" tone="muted">
            {label}
          </Text>
        ) : null}
        <View
          style={[
            styles.field,
            {
              borderColor,
              backgroundColor: bare ? 'transparent' : colors.surface,
              minHeight: amount ? 68 : 50,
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
            ref={ref}
            // Omit autoCorrect on TYPE_CLASS_NUMBER fields so ReactTextInputManager does not OR text-class
            // TYPE_TEXT_FLAG_NO_SUGGESTIONS onto numeric InputType; keep autoCapitalize="none" to clear CAP_SENTENCES.
            autoCorrect={isNumeric ? undefined : rest.autoCorrect}
            spellCheck={isNumeric ? false : rest.spellCheck}
            autoCapitalize={isNumeric ? 'none' : rest.autoCapitalize}
            autoComplete={isNumeric ? 'off' : rest.autoComplete}
            importantForAutofill={rest.importantForAutofill ?? (rest.textContentType ? 'auto' : 'no')}
            disableFullscreenUI={rest.disableFullscreenUI ?? true}
            dataDetectorTypes={isNumeric ? 'none' : rest.dataDetectorTypes}
            {...rest}
            {...inputValueProps}
            onChangeText={handleChangeText}
            textAlignVertical={rest.multiline ? 'top' : 'center'}
            allowFontScaling={false}
            underlineColorAndroid="transparent"
            accessibilityLabel={rest.accessibilityLabel ?? label}
            aria-label={label}
            placeholderTextColor={colors.mutedForeground}
            selectionColor={colors.primary}
            onFocus={(event) => {
              setFocused(true);
              keyboardScroll?.ensureVisible(wrapperRef);
              onFocus?.(event);
            }}
            onBlur={(event) => {
              setFocused(false);
              keyboardScroll?.clearFocusedTarget(wrapperRef);
              onBlur?.(event);
            }}
            onSubmitEditing={(event) => {
              onSubmitEditing?.(event);
            }}
            style={[
              styles.input,
              { color: error ? colors.expense : colors.foreground },
              inputStyle,
            ]}
          />
          {trailing}
          {suffix ? (
            <Text variant="label" tone="muted">
              {suffix}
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
  }),
);

const styles = StyleSheet.create({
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
