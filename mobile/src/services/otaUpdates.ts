import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';

export interface OtaDiagnostics {
  isEnabled: boolean;
  isEmbeddedLaunch: boolean;
  appVersion: string;
  runtimeVersion: string;
  channel: string;
  updateId: string | null;
  shortUpdateId: string | null;
  createdAt: string | null;
}

export type OtaCheckResult =
  | { status: 'disabled'; reason: string }
  | { status: 'up_to_date' }
  | {
      status: 'downloaded';
      isRollBackToEmbedded?: boolean;
      message?: string | null;
      updateId?: string | null;
    }
  | { status: 'error'; message: string };

function extractManifestMessage(manifest: unknown): string | null {
  if (!manifest || typeof manifest !== 'object') return null;
  const rec = manifest as Record<string, unknown>;
  const extra = rec.extra && typeof rec.extra === 'object' ? (rec.extra as Record<string, unknown>) : null;
  const expoClient =
    extra?.expoClient && typeof extra.expoClient === 'object'
      ? (extra.expoClient as Record<string, unknown>)
      : null;
  const expoClientExtra =
    expoClient?.extra && typeof expoClient.extra === 'object'
      ? (expoClient.extra as Record<string, unknown>)
      : null;
  const metadata =
    rec.metadata && typeof rec.metadata === 'object' ? (rec.metadata as Record<string, unknown>) : null;
  const candidates = [
    rec.message,
    extra?.message,
    extra?.changelog,
    extra?.releaseNotes,
    expoClientExtra?.message,
    expoClientExtra?.changelog,
    metadata?.message,
  ];
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return null;
}

function extractManifestUpdateId(manifest: unknown): string | null {
  if (!manifest || typeof manifest !== 'object') return null;
  const id = (manifest as Record<string, unknown>).id;
  return typeof id === 'string' && id.trim() ? id.trim() : null;
}

let checkInFlight: Promise<OtaCheckResult> | null = null;

export function getOtaDiagnostics(): OtaDiagnostics {
  const appVersion = Constants.expoConfig?.version || '1.0.0';
  const runtimeVersion =
    (typeof Updates.runtimeVersion === 'string' && Updates.runtimeVersion.trim()) ||
    appVersion;
  const channel =
    (typeof Updates.channel === 'string' && Updates.channel.trim()) ||
    'unknown';
  const updateId =
    typeof Updates.updateId === 'string' && Updates.updateId.trim()
      ? Updates.updateId.trim()
      : null;
  const createdAt =
    Updates.createdAt instanceof Date
      ? Updates.createdAt.toISOString()
      : null;
  const isEnabled = Platform.OS !== 'web' && !__DEV__ && Boolean(Updates.isEnabled);

  return {
    isEnabled,
    isEmbeddedLaunch: Boolean(Updates.isEmbeddedLaunch),
    appVersion,
    runtimeVersion,
    channel,
    updateId,
    shortUpdateId: updateId ? updateId.slice(0, 8) : null,
    createdAt,
  };
}

export function formatOtaStatusLabel(diag: OtaDiagnostics): string {
  if (!diag.isEnabled) {
    return `v${diag.appVersion} · Dev build`;
  }
  if (diag.shortUpdateId && !diag.isEmbeddedLaunch) {
    return `v${diag.appVersion} · OTA ${diag.shortUpdateId}`;
  }
  return `v${diag.appVersion} · Embedded`;
}

export async function checkAndFetchOtaUpdate(): Promise<OtaCheckResult> {
  if (Platform.OS === 'web') {
    return { status: 'disabled', reason: 'OTA updates are only available on mobile.' };
  }
  if (__DEV__ || !Updates.isEnabled) {
    return { status: 'disabled', reason: 'Updates are disabled in development builds.' };
  }
  if (checkInFlight) return checkInFlight;

  const task = (async (): Promise<OtaCheckResult> => {
    try {
      const check = await Updates.checkForUpdateAsync();
      if (!check.isAvailable && !check.isRollBackToEmbedded) {
        return { status: 'up_to_date' };
      }
      const fetched = await Updates.fetchUpdateAsync();
      if (fetched.isNew || fetched.isRollBackToEmbedded) {
        const message =
          extractManifestMessage(fetched.manifest) ?? extractManifestMessage(check.manifest);
        const updateId =
          extractManifestUpdateId(fetched.manifest) ?? extractManifestUpdateId(check.manifest);
        return {
          status: 'downloaded',
          isRollBackToEmbedded: Boolean(fetched.isRollBackToEmbedded),
          ...(message ? { message } : {}),
          ...(updateId ? { updateId } : {}),
        };
      }
      return { status: 'up_to_date' };
    } catch (error) {
      const message =
        error instanceof Error && error.message.trim()
          ? error.message.trim()
          : 'Could not check for updates right now.';
      return { status: 'error', message };
    }
  })();

  checkInFlight = task.finally(() => {
    checkInFlight = null;
  });
  return checkInFlight;
}

export async function applyOtaUpdate(): Promise<void> {
  if (Platform.OS === 'web' || __DEV__ || !Updates.isEnabled) return;
  await Updates.reloadAsync();
}
