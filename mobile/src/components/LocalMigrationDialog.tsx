import React, { useState } from 'react';
import { Dialog, useTheme } from '../design-system';
import { errorMessage, notifyError, notifySuccess } from '../lib/notify';
import { useAuth } from '../context/AuthContext';

/**
 * Sign-in-time offer to bring an on-device ledger into the server account
 * (H13/L31). The local copy is kept either way; dismissing only hides the
 * offer for this session's sign-in.
 */
export default function LocalMigrationDialog() {
    const { colors } = useTheme();
    const { localMigrationOffer, importLocalLedgerToServer, dismissLocalMigration } = useAuth();
    const [busy, setBusy] = useState(false);

    if (!localMigrationOffer) return null;

    const runImport = async () => {
        setBusy(true);
        try {
            await importLocalLedgerToServer();
            notifySuccess('Your offline ledger was imported into this account');
        } catch (error) {
            notifyError(
                errorMessage(
                    error,
                    'The import did not finish. Your offline ledger is untouched - you can export it from Settings → Backups and import it there.',
                ),
            );
        } finally {
            setBusy(false);
        }
    };

    return (
        <Dialog
            visible
            title="Bring your offline ledger with you?"
            message="This phone has a ledger that only lives on this device. Import its accounts and transactions into the account you just signed into? The on-device copy stays where it is."
            icon="cloud-upload-outline"
            iconColor={colors.primary}
            onClose={() => void dismissLocalMigration()}
            actions={[
                { label: 'Not now', onPress: () => void dismissLocalMigration(), variant: 'outline' },
                { label: 'Import my ledger', onPress: () => void runImport(), loading: busy },
            ]}
        />
    );
}
