import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import RNInstalledApplication from 'react-native-installed-application';

export interface InstalledApp {
  appName: string;
  packageName: string;
  isSystem?: boolean;
}

type RawAppEntry = {
  appName?: string | null;
  packageName?: string | null;
};

// Module-level cache avoids re-querying PackageManager (which converts icons to
// base64 PNGs inside the native module) every time the user switches tabs.
let cachedNonSystemApps: InstalledApp[] | null = null;
let cachedSystemApps: InstalledApp[] | null = null;

function normalizeApps(raw: unknown, isSystem: boolean): InstalledApp[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: InstalledApp[] = [];
  for (const entry of raw as RawAppEntry[]) {
    const packageName = String(entry?.packageName ?? '').trim();
    if (!packageName || seen.has(packageName)) continue;
    seen.add(packageName);
    const label = String(entry?.appName ?? '').trim();
    out.push({
      appName: label || packageName,
      packageName,
      isSystem,
    });
  }
  return out;
}

function mergeAndSort(nonSystem: InstalledApp[], system: InstalledApp[]): InstalledApp[] {
  const byPkg = new Map<string, InstalledApp>();
  for (const app of nonSystem) byPkg.set(app.packageName, app);
  for (const app of system) {
    if (!byPkg.has(app.packageName)) byPkg.set(app.packageName, app);
  }
  return Array.from(byPkg.values()).sort((a, b) => a.appName.localeCompare(b.appName));
}

export const useInstalledApps = (includeSystemApps = false) => {
  const [apps, setApps] = useState<InstalledApp[]>(() => {
    if (!cachedNonSystemApps) return [];
    if (includeSystemApps && cachedSystemApps) {
      return mergeAndSort(cachedNonSystemApps, cachedSystemApps);
    }
    return [...cachedNonSystemApps].sort((a, b) => a.appName.localeCompare(b.appName));
  });
  const [systemAppCount, setSystemAppCount] = useState<number>(() => cachedSystemApps?.length ?? 0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const loadApps = useCallback(
    async (force = false) => {
      if (Platform.OS !== 'android') {
        setError('Only supported on Android');
        setIsLoading(false);
        return;
      }

      const requestId = ++requestIdRef.current;
      setIsLoading(true);
      setError(null);

      try {
        // Always load non-system apps first (fast, small list).
        if (force || !cachedNonSystemApps) {
          const rawUserApps = await RNInstalledApplication.getNonSystemApps();
          if (requestId !== requestIdRef.current) return;
          cachedNonSystemApps = normalizeApps(rawUserApps, false);
        }

        const userApps = cachedNonSystemApps ?? [];

        if (!includeSystemApps) {
          setApps([...userApps].sort((a, b) => a.appName.localeCompare(b.appName)));
          setSystemAppCount(0);
          return;
        }

        // Load system apps separately so we can merge with cached user apps
        // and fall back cleanly if one native query fails on a device ROM.
        if (force || !cachedSystemApps) {
          try {
            const rawSystem = await RNInstalledApplication.getSystemApps();
            if (requestId !== requestIdRef.current) return;
            cachedSystemApps = normalizeApps(rawSystem, true);
          } catch {
            const rawAll = await RNInstalledApplication.getApps();
            if (requestId !== requestIdRef.current) return;
            const userPkgSet = new Set(userApps.map((a) => a.packageName));
            cachedSystemApps = normalizeApps(rawAll, true).filter(
              (a) => !userPkgSet.has(a.packageName),
            );
          }
        }

        const sysApps = cachedSystemApps ?? [];
        setSystemAppCount(sysApps.length);
        setApps(mergeAndSort(userApps, sysApps));
      } catch (err) {
        if (requestId !== requestIdRef.current) return;
        console.error('Failed to load installed apps', err);
        const fallback = cachedNonSystemApps ?? [];
        if (fallback.length > 0) {
          setApps([...fallback].sort((a, b) => a.appName.localeCompare(b.appName)));
        }
        setError(
          includeSystemApps
            ? 'Could not load system apps on this device. Tap Retry to try again.'
            : 'Could not load installed apps. Tap Retry to try again.',
        );
      } finally {
        if (requestId === requestIdRef.current) {
          setIsLoading(false);
        }
      }
    },
    [includeSystemApps],
  );

  useEffect(() => {
    void loadApps(false);
  }, [loadApps]);

  const refetch = useCallback(() => loadApps(true), [loadApps]);

  return { apps, systemAppCount, isLoading, error, refetch };
};
