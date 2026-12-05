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

interface TouchHapticsNative {
    selection?: () => void;
    impact?: (style: string) => void;
    success?: () => void;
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
        // Fallback for unpatched native builds: 35ms DEFAULT_AMPLITUDE fires ERM & LRA motors.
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
