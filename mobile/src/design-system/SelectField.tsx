import React, { useMemo, useState } from 'react';
import { Keyboard, Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { Ionicons } from '@expo/vector-icons';
import { Sheet } from './Sheet';
import { Text } from './Text';
import { TextField } from './TextField';
import { ListItem } from './ListItem';
import { Card } from './Card';
import { useTheme } from './ThemeProvider';
import { radius, space } from './tokens';
import { selectionHaptic } from '../lib/haptics';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  subtitle?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  tone?: string;
}

export interface SelectFieldProps<T extends string = string> {
  label?: string;
  value: T | '';
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  error?: string;
  searchable?: boolean;
  sheetTitle?: string;
  sheetDescription?: string;
  containerStyle?: StyleProp<ViewStyle>;
  disabled?: boolean;
}

/**
 * Outlined Material dropdown trigger backed by a searchable bottom Sheet.
 */
export function SelectField<T extends string = string>({
  label,
  value,
  options,
  onChange,
  placeholder = 'Select…',
  icon,
  error,
  searchable = false,
  sheetTitle,
  sheetDescription,
  containerStyle,
  disabled = false,
}: SelectFieldProps<T>) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const selected = useMemo(() => options.find((opt) => opt.value === value), [options, value]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) => opt.label.toLowerCase().includes(q) || opt.subtitle?.toLowerCase().includes(q),
    );
  }, [options, query]);

  return (
    <View style={[{ gap: space.xs }, containerStyle]}>
      {label ? (
        <Text variant="caption" tone="muted">
          {label}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label ?? placeholder}${selected ? `, ${selected.label}` : ''}`}
        disabled={disabled}
        android_ripple={{ color: colors.borderStrong }}
        onPress={() => {
          Keyboard.dismiss();
          void selectionHaptic();
          setQuery('');
          setOpen(true);
        }}
        style={({ pressed }) => [
          styles.trigger,
          {
            borderColor: error ? colors.expense : open ? colors.primary : colors.border,
            backgroundColor: colors.surface,
            opacity: disabled ? 0.5 : pressed ? 0.88 : 1,
          },
        ]}
      >
        {selected?.icon || icon ? (
          <Ionicons
            name={selected?.icon ?? icon ?? 'chevron-down'}
            size={18}
            color={selected?.tone ?? colors.mutedForeground}
          />
        ) : null}
        <Text
          variant="body"
          color={selected ? colors.foreground : colors.mutedForeground}
          numberOfLines={1}
          style={styles.value}
        >
          {selected ? selected.label : placeholder}
        </Text>
        <Ionicons name="chevron-down" size={16} color={colors.mutedForeground} />
      </Pressable>
      {error ? (
        <Text variant="caption" tone="expense">
          {error}
        </Text>
      ) : null}

      <Sheet
        visible={open}
        onClose={() => setOpen(false)}
        title={sheetTitle ?? label ?? 'Choose an option'}
        description={sheetDescription}
        scroll={false}
        height={options.length > 7 ? '72%' : undefined}
      >
        <View style={[styles.sheetBody, options.length > 7 ? styles.sheetFill : null]}>
          {searchable ? (
            <TextField
              placeholder="Search…"
              value={query}
              onChangeText={setQuery}
              icon="search-outline"
              autoCorrect={false}
            />
          ) : null}
          <ScrollView
            style={options.length > 7 ? styles.sheetFill : styles.list}
            keyboardShouldPersistTaps="always"
            removeClippedSubviews={false}
            showsVerticalScrollIndicator={false}
          >
            <Card padding={0}>
              {filtered.map((opt, index) => {
                const active = opt.value === value;
                return (
                  <ListItem
                    key={opt.value}
                    title={opt.label}
                    subtitle={opt.subtitle}
                    icon={opt.icon ?? (active ? 'checkmark-circle' : 'ellipse-outline')}
                    iconTone={active ? colors.primary : opt.tone ?? colors.mutedForeground}
                    trailing={active ? <Ionicons name="checkmark" size={18} color={colors.primaryStrong} /> : undefined}
                    divider={index < filtered.length - 1}
                    onPress={() => {
                      Keyboard.dismiss();
                      onChange(opt.value);
                      setOpen(false);
                    }}
                  />
                );
              })}
              {filtered.length === 0 ? (
                <View style={styles.empty}>
                  <Text variant="caption" tone="muted">
                    No matching option
                  </Text>
                </View>
              ) : null}
            </Card>
          </ScrollView>
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 52,
    paddingHorizontal: space.lg,
    borderWidth: 1,
    borderRadius: radius.sm,
  },
  value: { flex: 1 },
  sheetBody: { gap: space.md },
  sheetFill: { flex: 1, minHeight: 0 },
  list: { maxHeight: 360 },
  empty: { padding: space.lg, alignItems: 'center' },
});
