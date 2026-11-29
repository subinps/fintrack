import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';

/**
 * Wraps a tab screen so only the focused tab lays out.
 *
 * React Navigation keeps every visited tab mounted and, on web, inactive scenes stay in the layout
 * tree underneath the active one: their text is painted over, announced twice by screen readers and
 * counted as overlaps. Hiding the inactive scene keeps its state (scroll position, half-typed form)
 * while taking it out of layout, paint and the accessibility tree.
 */
export function TabScene({ children }: { children: React.ReactNode }) {
  const focused = useIsFocused();
  return (
    <View style={[styles.root, !focused && styles.hidden]} accessibilityElementsHidden={!focused} importantForAccessibility={focused ? 'auto' : 'no-hide-descendants'}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  hidden: { display: 'none' },
});
