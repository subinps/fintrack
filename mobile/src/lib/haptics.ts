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
    sdkInt: number | null;
}

function nativeTouchHaptics(): TouchHapticsNative | undefined {
    return (NativeModules as { TouchHaptics?: TouchHapticsNative })?.TouchHaptics;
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
        if (vibrateAndroid(35)) return noop();
    }
    return Promise.resolve(ExpoHaptics.selectionAsync?.()).catch(() => {
        vibrateAndroid(35);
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
                ? 60
                : style === ExpoHaptics.ImpactFeedbackStyle.Light || style === ExpoHaptics.ImpactFeedbackStyle.Soft
                  ? 32
                  : 46;
        if (vibrateAndroid(ms)) return noop();
    }
    return Promise.resolve(ExpoHaptics.impactAsync?.(style)).catch(() => {
        vibrateAndroid(46);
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
        if (vibrateAndroid([0, 35, 65, 48])) return noop();
    }
    return Promise.resolve(
        ExpoHaptics.notificationAsync?.(ExpoHaptics.NotificationFeedbackType.Success),
    ).catch(() => {
        vibrateAndroid([0, 35, 65, 48]);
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
        if (vibrateAndroid([0, 45, 55, 45])) return noop();
    }
    return Promise.resolve(
        ExpoHaptics.notificationAsync?.(ExpoHaptics.NotificationFeedbackType.Error),
    ).catch(() => {
        vibrateAndroid([0, 45, 55, 45]);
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

export async function testHapticChannel(
    channel: 'selection' | 'impact' | 'success' | 'touchUsage' | 'performHaptic' | 'rawVibration' | 'expoHaptics',
): Promise<string> {
    if (isWeb()) return 'Haptics are unavailable on web';
    if (channel === 'selection') {
        await selectionHaptic();
        return nativeTouchHaptics() ? 'Sent TouchHaptics.selection() (USAGE_TOUCH 28ms)' : 'Sent fallback Vibration(35ms)';
    }
    if (channel === 'impact') {
        await impactHaptic(ExpoHaptics.ImpactFeedbackStyle.Medium);
        return nativeTouchHaptics() ? 'Sent TouchHaptics.impact(medium) (38ms)' : 'Sent fallback Vibration(46ms)';
    }
    if (channel === 'success') {
        await successHaptic();
        return nativeTouchHaptics() ? 'Sent TouchHaptics.success() (double click)' : 'Sent fallback pattern';
    }
    if (channel === 'rawVibration') {
        vibrateAndroid(60);
        return 'Sent Vibration.vibrate(60ms) via RN VibrationModule';
    }
    if (channel === 'expoHaptics') {
        await Promise.resolve(ExpoHaptics.impactAsync?.(ExpoHaptics.ImpactFeedbackStyle.Heavy));
        return 'Sent ExpoHaptics.impactAsync(Heavy)';
    }
    const touch = nativeTouchHaptics();
    if (!touch?.testChannel) {
        return 'TouchHaptics native module is not in this APK build (needs Dev/Prod APK rebuild)';
    }
    await touch.testChannel(channel);
    return `Sent TouchHaptics.${channel}() directly`;
}
