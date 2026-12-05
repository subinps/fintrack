const { withDangerousMod, withMainApplication } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

function buildKotlinSource(pkg) {
  return `package ${pkg}

import android.content.Context
import android.media.AudioAttributes
import android.os.Build
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import android.view.HapticFeedbackConstants
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager

class TouchHapticsModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "TouchHaptics"

  private fun getVibrator(): Vibrator? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val manager = reactContext.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
      manager?.defaultVibrator
    } else {
      @Suppress("DEPRECATION")
      reactContext.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
    }

  private fun vibrateTouchOneShot(durationMs: Long, amplitude: Int) {
    val vibrator = getVibrator()
    if (vibrator == null || !vibrator.hasVibrator()) {
      performViewHaptic(HapticFeedbackConstants.KEYBOARD_TAP)
      return
    }
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        val amp = if (vibrator.hasAmplitudeControl()) amplitude else VibrationEffect.DEFAULT_AMPLITUDE
        val effect = VibrationEffect.createOneShot(durationMs, amp)
        val attrs = VibrationAttributes.Builder()
          .setUsage(VibrationAttributes.USAGE_TOUCH)
          .build()
        vibrator.vibrate(effect, attrs)
      } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val amp = if (vibrator.hasAmplitudeControl()) amplitude else VibrationEffect.DEFAULT_AMPLITUDE
        val effect = VibrationEffect.createOneShot(durationMs, amp)
        @Suppress("DEPRECATION")
        val audioAttrs = AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build()
        @Suppress("DEPRECATION")
        vibrator.vibrate(effect, audioAttrs)
      } else {
        @Suppress("DEPRECATION")
        vibrator.vibrate(durationMs)
      }
    } catch (_: Throwable) {
      performViewHaptic(HapticFeedbackConstants.KEYBOARD_TAP)
    }
  }

  private fun vibrateTouchWaveform(timings: LongArray, amplitudes: IntArray) {
    val vibrator = getVibrator()
    if (vibrator == null || !vibrator.hasVibrator()) {
      performViewHaptic(HapticFeedbackConstants.KEYBOARD_TAP)
      return
    }
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        val effect = if (vibrator.hasAmplitudeControl()) {
          VibrationEffect.createWaveform(timings, amplitudes, -1)
        } else {
          VibrationEffect.createWaveform(timings, -1)
        }
        val attrs = VibrationAttributes.Builder()
          .setUsage(VibrationAttributes.USAGE_TOUCH)
          .build()
        vibrator.vibrate(effect, attrs)
      } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val effect = if (vibrator.hasAmplitudeControl()) {
          VibrationEffect.createWaveform(timings, amplitudes, -1)
        } else {
          VibrationEffect.createWaveform(timings, -1)
        }
        @Suppress("DEPRECATION")
        val audioAttrs = AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build()
        @Suppress("DEPRECATION")
        vibrator.vibrate(effect, audioAttrs)
      } else {
        @Suppress("DEPRECATION")
        vibrator.vibrate(timings, -1)
      }
    } catch (_: Throwable) {
      performViewHaptic(HapticFeedbackConstants.KEYBOARD_TAP)
    }
  }

  private fun performViewHaptic(constant: Int) {
    val decorView = reactContext.currentActivity?.window?.decorView ?: return
    decorView.post {
      @Suppress("DEPRECATION")
      val flags = HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING or HapticFeedbackConstants.FLAG_IGNORE_GLOBAL_SETTING
      decorView.performHapticFeedback(constant, flags)
    }
  }

  @ReactMethod
  fun selection() {
    vibrateTouchOneShot(28L, 190)
  }

  @ReactMethod
  fun impact(style: String) {
    when (style) {
      "heavy", "rigid" -> vibrateTouchOneShot(55L, 255)
      "light", "soft" -> vibrateTouchOneShot(24L, 170)
      else -> vibrateTouchOneShot(38L, 225)
    }
  }

  @ReactMethod
  fun success() {
    vibrateTouchWaveform(longArrayOf(0, 28, 52, 42), intArrayOf(0, 195, 0, 245))
  }

  @ReactMethod
  fun getDiagnostics(promise: Promise) {
    try {
      val vibrator = getVibrator()
      val hasVibrator = vibrator?.hasVibrator() == true
      val hasAmplitudeControl = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && vibrator != null) {
        vibrator.hasAmplitudeControl()
      } else {
        false
      }
      val systemTouch = try {
        Settings.System.getInt(reactContext.contentResolver, Settings.System.HAPTIC_FEEDBACK_ENABLED, 1) == 1
      } catch (_: Throwable) {
        true
      }
      val map = Arguments.createMap()
      map.putBoolean("nativeLoaded", true)
      map.putBoolean("hasVibrator", hasVibrator)
      map.putBoolean("hasAmplitudeControl", hasAmplitudeControl)
      map.putBoolean("systemHapticEnabled", systemTouch)
      map.putInt("sdkInt", Build.VERSION.SDK_INT)
      promise.resolve(map)
    } catch (t: Throwable) {
      promise.reject("HAPTIC_DIAG_ERR", t.message, t)
    }
  }

  @ReactMethod
  fun testChannel(channel: String, promise: Promise) {
    try {
      when (channel) {
        "touchUsage" -> vibrateTouchOneShot(45L, 240)
        "performHaptic" -> performViewHaptic(HapticFeedbackConstants.KEYBOARD_TAP)
        else -> vibrateTouchOneShot(50L, 255)
      }
      promise.resolve(channel)
    } catch (t: Throwable) {
      promise.reject("HAPTIC_TEST_ERR", t.message, t)
    }
  }
}

class TouchHapticsPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(TouchHapticsModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;
}

module.exports = function withAndroidTouchHaptics(config) {
  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const pkg = (modConfig.android && modConfig.android.package) || 'in.subinps.fintrack';
      const safePkg = pkg
        .split('.')
        .map((seg) => (seg === 'in' ? '`in`' : seg))
        .join('.');
      const targetDir = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'java',
        ...pkg.split('.'),
      );
      fs.mkdirSync(targetDir, { recursive: true });
      fs.writeFileSync(path.join(targetDir, 'TouchHapticsPackage.kt'), buildKotlinSource(safePkg), 'utf8');
      return modConfig;
    },
  ]);

  config = withMainApplication(config, (modConfig) => {
    let contents = modConfig.modResults.contents;
    if (!contents.includes('TouchHapticsPackage')) {
      contents = contents.replace(
        'val packages = PackageList(this).packages',
        'val packages = PackageList(this).packages.toMutableList()\n            packages.add(TouchHapticsPackage())',
      );
      contents = contents.replace(
        'val packages: MutableList<ReactPackage> = PackageList(this).packages',
        'val packages: MutableList<ReactPackage> = PackageList(this).packages\n            packages.add(TouchHapticsPackage())',
      );
      modConfig.modResults.contents = contents;
    }
    return modConfig;
  });

  return config;
};
