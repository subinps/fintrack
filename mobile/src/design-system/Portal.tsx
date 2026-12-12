import React, {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { StyleSheet, View } from 'react-native';

interface PortalStore {
  set: (id: string, node: React.ReactNode) => void;
  remove: (id: string) => void;
  getEntries: () => Array<[string, React.ReactNode]>;
  getVersion: () => number;
  subscribe: (listener: () => void) => () => void;
  acquireHost: () => () => void;
  hasExternalHost: () => boolean;
  subscribeHost: (listener: () => void) => () => void;
}

function createPortalStore(): PortalStore {
  const nodes = new Map<string, React.ReactNode>();
  const listeners = new Set<() => void>();
  const hostListeners = new Set<() => void>();
  let externalHostCount = 0;
  let version = 0;

  const notify = () => {
    version += 1;
    listeners.forEach((listener) => listener());
  };
  const notifyHosts = () => {
    hostListeners.forEach((listener) => listener());
  };

  return {
    set(id, node) {
      nodes.set(id, node);
      notify();
    },
    remove(id) {
      if (nodes.delete(id)) {
        notify();
      }
    },
    getEntries() {
      return Array.from(nodes.entries());
    },
    getVersion() {
      return version;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    acquireHost() {
      externalHostCount += 1;
      notifyHosts();
      return () => {
        externalHostCount = Math.max(0, externalHostCount - 1);
        notifyHosts();
      };
    },
    hasExternalHost() {
      return externalHostCount > 0;
    },
    subscribeHost(listener) {
      hostListeners.add(listener);
      return () => {
        hostListeners.delete(listener);
      };
    },
  };
}

const PortalContext = createContext<PortalStore | null>(null);

function PortalEntries({ store }: { store: PortalStore }) {
  const [version, setVersion] = useState(() => store.getVersion());

  useLayoutEffect(() => {
    const sync = () => setVersion(store.getVersion());
    sync();
    return store.subscribe(sync);
  }, [store]);

  void version;
  const entries = store.getEntries();
  if (entries.length === 0) return null;

  return (
    <View style={styles.host} pointerEvents="box-none">
      {entries.map(([id, node]) => (
        <View key={id} style={StyleSheet.absoluteFill} pointerEvents="box-none">
          {node}
        </View>
      ))}
    </View>
  );
}

function FallbackPortalHost({ store }: { store: PortalStore }) {
  const [hasExternal, setHasExternal] = useState(() => store.hasExternalHost());

  useLayoutEffect(() => {
    const sync = () => setHasExternal(store.hasExternalHost());
    sync();
    return store.subscribeHost(sync);
  }, [store]);

  if (hasExternal) return null;
  return <PortalEntries store={store} />;
}

/** Provides an isolated portal store per ThemeProvider without re-rendering app trees when sheets update. */
export function PortalProvider({ children }: { children: React.ReactNode }) {
  const storeRef = useRef<PortalStore | null>(null);
  if (!storeRef.current) {
    storeRef.current = createPortalStore();
  }
  const store = useMemo(() => storeRef.current!, []);

  return (
    <PortalContext.Provider value={store}>
      {children}
      <FallbackPortalHost store={store} />
    </PortalContext.Provider>
  );
}

/**
 * Renders portaled overlays (such as bottom sheets) inside the main window above navigation stacks
 * so Android Fabric ScrollViews inside sheets never hit ReactModalHostView touch-drop bugs.
 */
export function PortalHost() {
  const store = useContext(PortalContext);

  useLayoutEffect(() => {
    if (!store) return;
    return store.acquireHost();
  }, [store]);

  if (!store) return null;
  return <PortalEntries store={store} />;
}

export function Portal({ active = true, children }: { active?: boolean; children: React.ReactNode }) {
  const store = useContext(PortalContext);
  const id = useId();

  useLayoutEffect(() => {
    if (!store) return;
    if (!active) {
      store.remove(id);
      return;
    }
    store.set(id, children);
  }, [store, id, active, children]);

  useLayoutEffect(() => {
    return () => {
      store?.remove(id);
    };
  }, [store, id]);

  if (!store) {
    if (!active) return null;
    return (
      <View style={styles.host} pointerEvents="box-none">
        {children}
      </View>
    );
  }

  return null;
}

const styles = StyleSheet.create({
  host: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 40,
    elevation: 8,
  },
});
