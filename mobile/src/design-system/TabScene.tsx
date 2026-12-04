import React, { createContext, useContext } from 'react';
import { StyleSheet, View } from 'react-native';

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
 * Marks a tab page's accessibility visibility inside the horizontal tab pager.
 * Unlike `display: 'none'`, keeping mounted pages laid out side-by-side lets the pager
 * track finger swipes 1:1 at 60/120fps without a jump.
 */
export function TabScene({ children }: { children: React.ReactNode }) {
  const focused = useContext(TabFocusContext);
  return (
    <View
      style={styles.root}
      accessibilityElementsHidden={!focused}
      importantForAccessibility={focused ? 'auto' : 'no-hide-descendants'}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
