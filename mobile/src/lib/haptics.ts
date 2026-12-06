import { NativeModules, Platform, Vibration } from 'react-native';
import * as ExpoHaptics from 'expo-haptics';

const isWeb = () => Platform.OS === 'web';
const isAndroid = () => Platform.OS === 'android';
const noop = () => Promise.resolve();

export const ImpactFeedbackStyle = ExpoHaptics.ImpactFeedbackStyle;
export const NotificationFeedbackType = ExpoHaptics.NotificationFeedbackType;

export const selectionAsync = () => (isWeb() ? noop() : ExpoHaptics.selectionAsync());
export const impactAsync = (style?: ExpoHaptics.ImpactFeedbackStyle) =>
    isWeb() ? noop() : ExpoHaptics.impactAsync(style);
export const notificationAsync = (type?: ExpoHaptics.NotificationFeedbackType) =>
    isWeb() ? noop() : ExpoHaptics.notificationAsync(type);

let hapticsEnabled = true;

export function setHapticsEnabled(enabled: boolean) {
    hapticsEnabled = enabled;
}

export function isHapticsEnabled(): boolean {
    return hapticsEnabled;
}

interface TouchHapticsNative {
    selection?: () => void;
    impact?: (style: string) => void;
    success?: () => void;
    setBypassOsTouchMute?: (bypass: boolean) => void;
    getDiagnostics?: () => Promise<HapticDiagnostics>;
    testChannel?: (channel: string) => Promise<string>;
}

export interface HapticDiagnostics {
    platform: string;
    appEnabled: boolean;
    nativeLoaded: boolean;
    hasVibrator: boolean | null;
    hasAmplitudeControl: boolean | null;
    systemHapticEnabled: boolean | null;
    masterVibrateOn?: number | null;
    touchIntensity?: number | null;
    mediaIntensity?: number | null;
    alarmIntensity?: number | null;
    notifIntensity?: number | null;
    batterySaver?: boolean | null;
    dndActive?: boolean | null;
    ringerMode?: string | null;
    hasVibratePermission?: boolean | null;
    bypassOsTouchMute?: boolean | null;
    sdkInt: number | null;
}

function nativeTouchHaptics(): TouchHapticsNative | undefined {
    return (NativeModules as { TouchHaptics?: TouchHapticsNative })?.TouchHaptics;
}

export function setBypassOsTouchMute(bypass: boolean) {
    const touch = nativeTouchHaptics();
    try {
        touch?.setBypassOsTouchMute?.(bypass);
    } catch {
        // Ignore if older native build lacks method.
    }
}

function vibrateAndroid(pattern: number | number[]) {
    try {
        if (typeof Vibration?.vibrate === 'function') {
            Vibration.vibrate(pattern);
            return true;
        }
    } catch {
        // Ignore if vibrator service is unavailable.
    }
    return false;
}

export function selectionHaptic() {
    if (!hapticsEnabled || isWeb()) return noop();
    if (isAndroid()) {
        const touch = nativeTouchHaptics();
        if (touch?.selection) {
            touch.selection();
            return noop();
        }
        if (vibrateAndroid(12)) return noop();
    }
    return Promise.resolve(ExpoHaptics.selectionAsync?.()).catch(() => {
        vibrateAndroid(12);
    });
}

export function impactHaptic(style: ExpoHaptics.ImpactFeedbackStyle = ExpoHaptics.ImpactFeedbackStyle.Medium) {
    if (!hapticsEnabled || isWeb()) return noop();
    if (isAndroid()) {
        const touch = nativeTouchHaptics();
        if (touch?.impact) {
            touch.impact(String(style));
            return noop();
        }
        const ms =
            style === ExpoHaptics.ImpactFeedbackStyle.Heavy
                ? 22
                : style === ExpoHaptics.ImpactFeedbackStyle.Light || style === ExpoHaptics.ImpactFeedbackStyle.Soft
                  ? 10
                  : 15;
        if (vibrateAndroid(ms)) return noop();
    }
    return Promise.resolve(ExpoHaptics.impactAsync?.(style)).catch(() => {
        vibrateAndroid(15);
    });
}

export function successHaptic() {
    if (!hapticsEnabled || isWeb()) return noop();
    if (isAndroid()) {
        const touch = nativeTouchHaptics();
        if (touch?.success) {
            touch.success();
            return noop();
        }
        if (vibrateAndroid([0, 12, 40, 16])) return noop();
    }
    return Promise.resolve(
        ExpoHaptics.notificationAsync?.(ExpoHaptics.NotificationFeedbackType.Success),
    ).catch(() => {
        vibrateAndroid([0, 12, 40, 16]);
    });
}

export function errorHaptic() {
    if (!hapticsEnabled || isWeb()) return noop();
    if (isAndroid()) {
        const touch = nativeTouchHaptics();
        if (touch?.impact) {
            touch.impact('heavy');
            return noop();
        }
        if (vibrateAndroid([0, 18, 40, 18])) return noop();
    }
    return Promise.resolve(
        ExpoHaptics.notificationAsync?.(ExpoHaptics.NotificationFeedbackType.Error),
    ).catch(() => {
        vibrateAndroid([0, 18, 40, 18]);
    });
}

export async function getHapticDiagnostics(): Promise<HapticDiagnostics> {
    const touch = nativeTouchHaptics();
    if (isAndroid() && touch?.getDiagnostics) {
        try {
            const info = await touch.getDiagnostics();
            return {
                ...info,
                platform: Platform.OS,
                appEnabled: hapticsEnabled,
                nativeLoaded: true,
            };
        } catch {
            // fall through
        }
    }
    return {
        platform: Platform.OS,
        appEnabled: hapticsEnabled,
        nativeLoaded: Boolean(touch),
        hasVibrator: null,
        hasAmplitudeControl: null,
        systemHapticEnabled: null,
        sdkInt: typeof Platform.Version === 'number' ? Platform.Version : null,
    };
}

export type HapticTestChannel =
    | 'selection'
    | 'impact'
    | 'success'
    | 'touchUsage'
    | 'mediaUsage'
    | 'alarmUsage'
    | 'predefinedClick'
    | 'performHaptic'
    | 'rawVibration'
    | 'expoHaptics';

export async function testHapticChannel(channel: HapticTestChannel): Promise<string> {
    if (isWeb()) return 'Haptics are unavailable on web';
    if (channel === 'selection') {
        await selectionHaptic();
        return nativeTouchHaptics()
            ? 'Triggered TouchHaptics.selection()'
            : 'Triggered JS Vibration(42ms) — TouchHaptics native module NOT loaded in this APK';
    }
    if (channel === 'impact') {
        await impactHaptic(ExpoHaptics.ImpactFeedbackStyle.Medium);
        return nativeTouchHaptics()
            ? 'Triggered TouchHaptics.impact(medium)'
            : 'Triggered JS Vibration(48ms) — TouchHaptics native module NOT loaded in this APK';
    }
    if (channel === 'success') {
        await successHaptic();
        return nativeTouchHaptics()
            ? 'Triggered TouchHaptics.success()'
            : 'Triggered JS Vibration waveform — TouchHaptics native module NOT loaded in this APK';
    }
    if (channel === 'rawVibration') {
        const ok = vibrateAndroid(80);
        return ok ? 'Triggered RN Vibration.vibrate(80ms)' : 'Vibration.vibrate API unavailable';
    }
    if (channel === 'expoHaptics') {
        try {
            await Promise.resolve(ExpoHaptics.impactAsync?.(ExpoHaptics.ImpactFeedbackStyle.Heavy));
            return 'Triggered ExpoHaptics.impactAsync(Heavy)';
        } catch (err) {
            return `ExpoHaptics error: ${err instanceof Error ? err.message : String(err)}`;
        }
    }
    const touch = nativeTouchHaptics();
    if (!touch?.testChannel) {
        return 'TouchHaptics native module is NOT in this APK (rebuild native APK after prebuild)';
    }
    try {
        const detail = await touch.testChannel(channel);
        return `Native [${channel}] -> ${detail}`;
    } catch (err) {
        return `Native [${channel}] error: ${err instanceof Error ? err.message : String(err)}`;
    }
}
