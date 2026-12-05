import React, { createContext, useContext } from 'react';
import { StyleSheet, View } from 'react-native';
import { NavigationContext } from '@react-navigation/native';

const TabFocusContext = createContext<boolean>(true);
const InsideTabContext = createContext<boolean>(false);

export function useIsInsideTab(): boolean {
  return useContext(InsideTabContext);
}

export function TabFocusProvider({ focused, children }: { focused: boolean; children: React.ReactNode }) {
  return (
    <InsideTabContext.Provider value>
      <TabFocusContext.Provider value={focused}>{children}</TabFocusContext.Provider>
    </InsideTabContext.Provider>
  );
}

/**
 * Marks a tab page's accessibility visibility inside the native tab navigator.
 * Reads navigation focus when rendered inside React Navigation and falls back
 * gracefully in isolated tests.
 */
export function TabScene({ children }: { children: React.ReactNode }) {
  const ctxFocused = useContext(TabFocusContext);
  const navigation = useContext(NavigationContext);
  const focused = navigation ? navigation.isFocused() : ctxFocused;

  return (
    <InsideTabContext.Provider value>
      <View
        style={styles.root}
        accessibilityElementsHidden={!focused}
        importantForAccessibility={focused ? 'auto' : 'no-hide-descendants'}
      >
        {children}
      </View>
    </InsideTabContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
