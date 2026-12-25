import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import api from '../lib/api';
import * as SecureStore from '../lib/secureStore';
import { useAuth } from '../context/AuthContext';
import { useAlert } from '../context/AlertContext';
import { claimUpdatePrompt, releaseUpdatePrompt } from '../lib/updatePromptLock';
import { evaluateUpdate, type AppVersionsPayload } from '../services/appVersion';

const DISMISSED_VERSION_KEY = 'dismissed_update_version';

/**
 * Launch-time update prompt (audit docs item 5): fetches the public
 * `GET /api/app/versions` once per launch and compares it with the running
 * build's version (`Constants.expoConfig.version`, the same source the
 * design screen shows). Server mode only - a local-mode ledger has no server
 * to ask, and the check must never block or break startup, so every failure
 * is silent. A dismissed soft prompt stays dismissed for that version; a
 * below-minimum build is prompted on every launch.
 */
export function AppVersionPrompt() {
    const { isLocalMode, isLoading } = useAuth();
    const { showAlert } = useAlert();
    const checkedRef = useRef(false);

    useEffect(() => {
        if (isLoading || isLocalMode || checkedRef.current) return;
        checkedRef.current = true;
        void (async () => {
            try {
                const current = Constants.expoConfig?.version;
                const response = await api.get<AppVersionsPayload>('/app/versions');
                const decision = evaluateUpdate(current, response.data, Platform.OS);
                if (decision.kind === 'none') return;
                if (decision.kind === 'soft') {
                    const dismissed = await SecureStore.getItemAsync(DISMISSED_VERSION_KEY).catch(() => null);
                    if (dismissed === decision.latest) return;
                }
                const notes = decision.notes ? `\n\n${decision.notes}` : '';
                if (decision.kind === 'required') {
                    if (!claimUpdatePrompt('store', { force: true })) return;
                    showAlert(
                        'Update required',
                        `This version of fynd.money (${current}) is no longer supported. Update to ${decision.latest} to keep using your server.${notes}`,
                        [{ text: 'OK', onPress: () => releaseUpdatePrompt('store') }],
                    );
                } else {
                    if (!claimUpdatePrompt('store')) return;
                    showAlert(
                        'Update available',
                        `fynd.money ${decision.latest} is available. You're on ${current}.${notes}`,
                        [
                            { text: 'Later', style: 'cancel', onPress: () => releaseUpdatePrompt('store') },
                            {
                                text: 'Dismiss',
                                onPress: () => {
                                    releaseUpdatePrompt('store');
                                    void SecureStore.setItemAsync(DISMISSED_VERSION_KEY, decision.latest).catch(
                                        () => undefined,
                                    );
                                },
                            },
                        ],
                    );
                }
            } catch {
                // Offline, self-hosted server without the endpoint, or a bad
                // payload: no prompt, no error surface.
            }
        })();
    }, [isLoading, isLocalMode, showAlert]);

    return null;
}
