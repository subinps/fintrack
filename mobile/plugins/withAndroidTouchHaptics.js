const { withDangerousMod, withMainApplication } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

function buildKotlinSource(pkg, rawPkg) {
  return `package ${pkg}

import android.Manifest
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioManager
import android.os.Build
import android.os.PowerManager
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

  @Volatile
  private var bypassOsTouchMute: Boolean = true

  override fun getName(): String = "TouchHaptics"

  private fun getVibrator(): Vibrator? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val manager = reactContext.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
      manager?.defaultVibrator
    } else {
      @Suppress("DEPRECATION")
      reactContext.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
    }

  private fun sysInt(name: String, fallback: Int): Int =
    try {
      Settings.System.getInt(reactContext.contentResolver, name, fallback)
    } catch (_: Throwable) {
      fallback
    }

  private fun isPowerSaveMode(): Boolean =
    try {
      val pm = reactContext.getSystemService(Context.POWER_SERVICE) as? PowerManager
      pm?.isPowerSaveMode == true
    } catch (_: Throwable) {
      false
    }

  private fun isDndActive(): Boolean =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      try {
        val nm = reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        val filter = nm?.currentInterruptionFilter ?: NotificationManager.INTERRUPTION_FILTER_ALL
        filter != NotificationManager.INTERRUPTION_FILTER_ALL
      } catch (_: Throwable) {
        false
      }
    } else {
      false
    }

  private fun ringerModeName(): String =
    try {
      val am = reactContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
      when (am?.ringerMode) {
        AudioManager.RINGER_MODE_SILENT -> "silent"
        AudioManager.RINGER_MODE_VIBRATE -> "vibrate"
        AudioManager.RINGER_MODE_NORMAL -> "normal"
        else -> "unknown"
      }
    } catch (_: Throwable) {
      "unknown"
    }

  private fun hasVibratePermission(): Boolean =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      reactContext.checkSelfPermission(Manifest.permission.VIBRATE) == PackageManager.PERMISSION_GRANTED
    } else {
      true
    }

  private fun resolvedUsage(): String {
    if (bypassOsTouchMute) {
      val mediaInt = sysInt("media_vibration_intensity", -1)
      return if (mediaInt == 0) "alarm" else "media"
    }
    val touchOff = sysInt(Settings.System.HAPTIC_FEEDBACK_ENABLED, 1) == 0 ||
      sysInt("haptic_feedback_intensity", -1) == 0 ||
      isPowerSaveMode()
    return if (touchOff) "media" else "touch"
  }

  private fun fireOneShot(durationMs: Long, amplitude: Int, usage: String): String {
    val vibrator = getVibrator()
    if (vibrator == null || !vibrator.hasVibrator()) {
      performViewHaptic(HapticFeedbackConstants.KEYBOARD_TAP)
      return "no-vibrator->view"
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      val amp = if (vibrator.hasAmplitudeControl()) amplitude else VibrationEffect.DEFAULT_AMPLITUDE
      val effect = VibrationEffect.createOneShot(durationMs, amp)
      val attrUsage = when (usage) {
        "alarm" -> VibrationAttributes.USAGE_ALARM
        "media" -> VibrationAttributes.USAGE_MEDIA
        else -> VibrationAttributes.USAGE_TOUCH
      }
      val attrs = VibrationAttributes.Builder().setUsage(attrUsage).build()
      vibrator.vibrate(effect, attrs)
      return "api33:$usage:\${durationMs}ms:amp=$amp"
    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val amp = if (vibrator.hasAmplitudeControl()) amplitude else VibrationEffect.DEFAULT_AMPLITUDE
      val effect = VibrationEffect.createOneShot(durationMs, amp)
      val audioUsage = when (usage) {
        "alarm" -> AudioAttributes.USAGE_ALARM
        "media" -> AudioAttributes.USAGE_MEDIA
        else -> AudioAttributes.USAGE_ASSISTANCE_SONIFICATION
      }
      @Suppress("DEPRECATION")
      val audioAttrs = AudioAttributes.Builder()
        .setUsage(audioUsage)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()
      @Suppress("DEPRECATION")
      vibrator.vibrate(effect, audioAttrs)
      return "api26:$usage:\${durationMs}ms:amp=$amp"
    } else {
      @Suppress("DEPRECATION")
      vibrator.vibrate(durationMs)
      return "legacy:\${durationMs}ms"
    }
  }

  private fun fireWaveform(timings: LongArray, amplitudes: IntArray, usage: String): String {
    val vibrator = getVibrator()
    if (vibrator == null || !vibrator.hasVibrator()) {
      performViewHaptic(HapticFeedbackConstants.KEYBOARD_TAP)
      return "no-vibrator->view"
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      val effect = if (vibrator.hasAmplitudeControl()) {
        VibrationEffect.createWaveform(timings, amplitudes, -1)
      } else {
        VibrationEffect.createWaveform(timings, -1)
      }
      val attrUsage = when (usage) {
        "alarm" -> VibrationAttributes.USAGE_ALARM
        "media" -> VibrationAttributes.USAGE_MEDIA
        else -> VibrationAttributes.USAGE_TOUCH
      }
      val attrs = VibrationAttributes.Builder().setUsage(attrUsage).build()
      vibrator.vibrate(effect, attrs)
      return "api33:$usage:waveform"
    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val effect = if (vibrator.hasAmplitudeControl()) {
        VibrationEffect.createWaveform(timings, amplitudes, -1)
      } else {
        VibrationEffect.createWaveform(timings, -1)
      }
      val audioUsage = when (usage) {
        "alarm" -> AudioAttributes.USAGE_ALARM
        "media" -> AudioAttributes.USAGE_MEDIA
        else -> AudioAttributes.USAGE_ASSISTANCE_SONIFICATION
      }
      @Suppress("DEPRECATION")
      val audioAttrs = AudioAttributes.Builder()
        .setUsage(audioUsage)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()
      @Suppress("DEPRECATION")
      vibrator.vibrate(effect, audioAttrs)
      return "api26:$usage:waveform"
    } else {
      @Suppress("DEPRECATION")
      vibrator.vibrate(timings, -1)
      return "legacy:waveform"
    }
  }

  private fun firePredefined(effectId: Int, fallbackMs: Long, fallbackAmp: Int): String {
    val vibrator = getVibrator()
    if (vibrator == null || !vibrator.hasVibrator()) {
      performViewHaptic(HapticFeedbackConstants.KEYBOARD_TAP)
      return "no-vibrator->view"
    }
    val usage = resolvedUsage()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      val supported = try {
        vibrator.areAllEffectsSupported(effectId)
      } catch (_: Throwable) {
        Vibrator.VIBRATION_EFFECT_SUPPORT_UNKNOWN
      }
      if (supported != Vibrator.VIBRATION_EFFECT_SUPPORT_NO) {
        val effect = VibrationEffect.createPredefined(effectId)
        val attrUsage = when (usage) {
          "alarm" -> VibrationAttributes.USAGE_ALARM
          "media" -> VibrationAttributes.USAGE_MEDIA
          else -> VibrationAttributes.USAGE_TOUCH
        }
        val attrs = VibrationAttributes.Builder().setUsage(attrUsage).build()
        vibrator.vibrate(effect, attrs)
        return "api33:$usage:predefined=$effectId"
      }
      return fireOneShot(fallbackMs, fallbackAmp, usage)
    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      val supported = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        try {
          vibrator.areAllEffectsSupported(effectId)
        } catch (_: Throwable) {
          Vibrator.VIBRATION_EFFECT_SUPPORT_UNKNOWN
        }
      } else {
        Vibrator.VIBRATION_EFFECT_SUPPORT_UNKNOWN
      }
      if (supported != Vibrator.VIBRATION_EFFECT_SUPPORT_NO) {
        val effect = VibrationEffect.createPredefined(effectId)
        val audioUsage = when (usage) {
          "alarm" -> AudioAttributes.USAGE_ALARM
          "media" -> AudioAttributes.USAGE_MEDIA
          else -> AudioAttributes.USAGE_ASSISTANCE_SONIFICATION
        }
        @Suppress("DEPRECATION")
        val audioAttrs = AudioAttributes.Builder()
          .setUsage(audioUsage)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build()
        @Suppress("DEPRECATION")
        vibrator.vibrate(effect, audioAttrs)
        return "api29:$usage:predefined=$effectId"
      }
      return fireOneShot(fallbackMs, fallbackAmp, usage)
    }
    return fireOneShot(fallbackMs, fallbackAmp, usage)
  }

  private fun firePredefinedClick(): String =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      firePredefined(VibrationEffect.EFFECT_CLICK, 14L, 180)
    } else {
      fireOneShot(14L, 180, resolvedUsage())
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
  fun setBypassOsTouchMute(bypass: Boolean) {
    bypassOsTouchMute = bypass
  }

  @ReactMethod
  fun selection() {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        firePredefined(VibrationEffect.EFFECT_TICK, 10L, 140)
      } else {
        fireOneShot(10L, 140, resolvedUsage())
      }
    } catch (_: Throwable) {
      performViewHaptic(HapticFeedbackConstants.CLOCK_TICK)
    }
  }

  @ReactMethod
  fun impact(style: String) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        when (style) {
          "heavy", "rigid" -> firePredefined(VibrationEffect.EFFECT_HEAVY_CLICK, 20L, 220)
          "light", "soft" -> firePredefined(VibrationEffect.EFFECT_TICK, 10L, 150)
          else -> firePredefined(VibrationEffect.EFFECT_CLICK, 14L, 180)
        }
      } else {
        val usage = resolvedUsage()
        when (style) {
          "heavy", "rigid" -> fireOneShot(20L, 220, usage)
          "light", "soft" -> fireOneShot(10L, 150, usage)
          else -> fireOneShot(14L, 180, usage)
        }
      }
    } catch (_: Throwable) {
      performViewHaptic(HapticFeedbackConstants.KEYBOARD_TAP)
    }
  }

  @ReactMethod
  fun success() {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        firePredefined(VibrationEffect.EFFECT_DOUBLE_CLICK, 18L, 200)
      } else {
        fireWaveform(longArrayOf(0, 12, 42, 16), intArrayOf(0, 175, 0, 220), resolvedUsage())
      }
    } catch (_: Throwable) {
      performViewHaptic(HapticFeedbackConstants.KEYBOARD_TAP)
    }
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
      val systemTouch = sysInt(Settings.System.HAPTIC_FEEDBACK_ENABLED, 1) == 1
      val map = Arguments.createMap()
      map.putBoolean("nativeLoaded", true)
      map.putBoolean("hasVibrator", hasVibrator)
      map.putBoolean("hasAmplitudeControl", hasAmplitudeControl)
      map.putBoolean("systemHapticEnabled", systemTouch)
      map.putInt("masterVibrateOn", sysInt("vibrate_on", -1))
      map.putInt("touchIntensity", sysInt("haptic_feedback_intensity", -1))
      map.putInt("mediaIntensity", sysInt("media_vibration_intensity", -1))
      map.putInt("alarmIntensity", sysInt("alarm_vibration_intensity", -1))
      map.putInt("notifIntensity", sysInt("notification_vibration_intensity", -1))
      map.putBoolean("batterySaver", isPowerSaveMode())
      map.putBoolean("dndActive", isDndActive())
      map.putString("ringerMode", ringerModeName())
      map.putBoolean("hasVibratePermission", hasVibratePermission())
      map.putBoolean("bypassOsTouchMute", bypassOsTouchMute)
      map.putInt("sdkInt", Build.VERSION.SDK_INT)
      promise.resolve(map)
    } catch (t: Throwable) {
      promise.reject("HAPTIC_DIAG_ERR", t.message, t)
    }
  }

  @ReactMethod
  fun testChannel(channel: String, promise: Promise) {
    try {
      val detail = when (channel) {
        "touchUsage" -> fireOneShot(50L, 255, "touch")
        "mediaUsage" -> fireOneShot(60L, 255, "media")
        "alarmUsage" -> fireOneShot(160L, 255, "alarm")
        "predefinedClick" -> firePredefinedClick()
        "performHaptic" -> {
          performViewHaptic(HapticFeedbackConstants.KEYBOARD_TAP)
          "decorView.performHapticFeedback(KEYBOARD_TAP)"
        }
        else -> fireOneShot(50L, 255, resolvedUsage())
      }
      promise.resolve(detail)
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
      fs.writeFileSync(path.join(targetDir, 'TouchHapticsPackage.kt'), buildKotlinSource(safePkg, pkg), 'utf8');

      const proguardPath = path.join(modConfig.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
      if (fs.existsSync(proguardPath)) {
        const keepRule = `-keep class ${pkg}.TouchHaptics** { *; }`;
        const current = fs.readFileSync(proguardPath, 'utf8');
        if (!current.includes(keepRule)) {
          const prefix = current.endsWith('\n') || current === '' ? '' : '\n';
          fs.writeFileSync(proguardPath, `${current}${prefix}\n${keepRule}\n`, 'utf8');
        }
      }
      return modConfig;
    },
  ]);

  config = withMainApplication(config, (modConfig) => {
    let contents = modConfig.modResults.contents;
    if (!contents.includes('TouchHapticsPackage')) {
      if (contents.includes('val packages = PackageList(this).packages.toMutableList()')) {
        contents = contents.replace(
          'return packages',
          'packages.add(TouchHapticsPackage())\n            return packages',
        );
      } else {
        contents = contents.replace(
          /val packages = PackageList\(this\)\.packages(?!\.toMutableList\(\))/,
          'val packages = PackageList(this).packages.toMutableList()\n            packages.add(TouchHapticsPackage())',
        );
      }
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
