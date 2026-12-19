import React, { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Button, Dialog, Text, useTheme } from '../design-system';
import { space } from '../design-system/tokens';
import { notifyError, notifySuccess } from '../lib/notify';
import { useAuth } from '../context/AuthContext';
import {
    acknowledgeRecoveryStartFresh,
    exportRecoveryRaw,
    getStoreRecoveryState,
    restoreFromBackup,
    subscribeStoreRecovery,
    type StoreRecoveryState,
} from '../services/local/store';

/**
 * Blocking recovery surface for the on-device ledger (M49). When the local
 * store quarantines a corrupt payload, loses its encryption key, or cannot
 * persist (web quota), the user is told — with export / restore / start-fresh
 * actions — instead of silently facing an empty or unsaved ledger.
 */
export default function StoreRecoveryGate() {
    const { colors } = useTheme();
    const { isLocalMode } = useAuth();
    const [state, setState] = useState<StoreRecoveryState | null>(() => getStoreRecoveryState());
    const [busy, setBusy] = useState(false);
    const [dismissedPersistWarning, setDismissedPersistWarning] = useState(false);

    useEffect(() => subscribeStoreRecovery(() => setState(getStoreRecoveryState())), []);

    if (!state) return null;
    // Recovery concerns the on-device ledger; server-mode sessions only see
    // it when a local ledger was quarantined before sign-in migration.
    if (!isLocalMode && state.kind === 'persist-failed') return null;

    const exportRaw = async () => {
        setBusy(true);
        try {
            const raw = await exportRecoveryRaw();
            if (!raw) {
                notifyError('There is no quarantined data to export');
                return;
            }
            const filename = `fynd_recovery_${new Date().toISOString().split('T')[0]}.json`;
            if (Platform.OS === 'web' && typeof document !== 'undefined') {
                const blob = new Blob([raw], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = filename;
                link.click();
                URL.revokeObjectURL(url);
                notifySuccess(`Downloaded ${filename}`);
                return;
            }
            const dir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
            if (!dir) throw new Error('No writable directory');
            const uri = `${dir}${filename}`;
            await FileSystem.writeAsStringAsync(uri, raw);
            if (await Sharing.isAvailableAsync()) {
                await Sharing.shareAsync(uri, { mimeType: 'application/json', dialogTitle: 'Export quarantined ledger data' });
            }
        } catch {
            notifyError('Could not export the quarantined data');
        } finally {
            setBusy(false);
        }
    };

    const restore = async () => {
        setBusy(true);
        try {
            const restored = await restoreFromBackup();
            if (restored) {
                notifySuccess('Ledger restored from the last good backup');
            } else {
                notifyError('The backup could not be read either — export the raw data instead');
            }
        } finally {
            setBusy(false);
        }
    };

    const startFresh = async () => {
        setBusy(true);
        try {
            await acknowledgeRecoveryStartFresh();
            notifySuccess('Starting with the recovered ledger');
        } finally {
            setBusy(false);
        }
    };

    if (state.kind === 'persist-failed') {
        if (dismissedPersistWarning) return null;
        return (
            <View
                style={{
                    backgroundColor: colors.warning,
                    paddingHorizontal: space.md,
                    paddingVertical: space.sm,
                    gap: space.xs,
                }}
            >
                <Text variant="label" style={{ color: colors.background }}>
                    Couldn't save on this device
                </Text>
                <Text variant="caption" style={{ color: colors.background }}>
                    Storage may be full. Export a backup now — unsaved changes will be lost when the app closes.
                </Text>
                <View style={{ flexDirection: 'row', gap: space.sm }}>
                    <Button label="Export backup" size="sm" variant="outline" loading={busy} onPress={() => void exportRaw()} />
                    <Button label="Dismiss" size="sm" variant="ghost" onPress={() => setDismissedPersistWarning(true)} />
                </View>
            </View>
        );
    }

    return (
        <Dialog
            visible
            title="Your offline ledger needs attention"
            message={state.detail}
            icon="alert-circle-outline"
            iconColor={colors.warning}
            onClose={() => undefined}
            actions={[
                ...(state.hasBackup
                    ? [{ label: 'Restore last good backup', onPress: () => void restore(), loading: busy }]
                    : []),
                { label: 'Export raw data', onPress: () => void exportRaw(), variant: 'outline' as const, loading: busy },
                {
                    label: state.hasBackup ? 'Keep recovered ledger' : 'Start fresh',
                    onPress: () => void startFresh(),
                    variant: 'ghost' as const,
                    loading: busy,
                },
            ]}
        />
    );
}
