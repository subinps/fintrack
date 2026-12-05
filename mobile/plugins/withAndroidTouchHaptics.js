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
import android.view.HapticFeedbackConstants
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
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

  private fun triggerTouch(viewConstant: Int, predefinedEffect: Int, fallbackMs: Long) {
    val decorView = currentActivity?.window?.decorView
    if (decorView != null) {
      decorView.post {
        val handled = decorView.performHapticFeedback(
          viewConstant,
          HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING
        )
        if (!handled) {
          vibrateWithTouchAttributes(predefinedEffect, fallbackMs)
        }
      }
      return
    }
    vibrateWithTouchAttributes(predefinedEffect, fallbackMs)
  }

  private fun vibrateWithTouchAttributes(predefinedEffect: Int, fallbackMs: Long) {
    val vibrator = getVibrator() ?: return
    if (!vibrator.hasVibrator()) return

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      val effect = if (predefinedEffect >= 0) {
        VibrationEffect.createPredefined(predefinedEffect)
      } else {
        VibrationEffect.createOneShot(fallbackMs, VibrationEffect.DEFAULT_AMPLITUDE)
      }
      val attrs = VibrationAttributes.Builder()
        .setUsage(VibrationAttributes.USAGE_TOUCH)
        .build()
      vibrator.vibrate(effect, attrs)
    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      val effect = if (predefinedEffect >= 0) {
        VibrationEffect.createPredefined(predefinedEffect)
      } else {
        VibrationEffect.createOneShot(fallbackMs, VibrationEffect.DEFAULT_AMPLITUDE)
      }
      @Suppress("DEPRECATION")
      val audioAttrs = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()
      @Suppress("DEPRECATION")
      vibrator.vibrate(effect, audioAttrs)
    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      vibrator.vibrate(VibrationEffect.createOneShot(fallbackMs, VibrationEffect.DEFAULT_AMPLITUDE))
    } else {
      @Suppress("DEPRECATION")
      vibrator.vibrate(fallbackMs)
    }
  }

  @ReactMethod
  fun selection() {
    val effect = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) VibrationEffect.EFFECT_TICK else -1
    triggerTouch(HapticFeedbackConstants.CLOCK_TICK, effect, 32L)
  }

  @ReactMethod
  fun impact(style: String) {
    val viewConstant = when (style) {
      "heavy", "rigid" -> HapticFeedbackConstants.LONG_PRESS
      else -> HapticFeedbackConstants.KEYBOARD_TAP
    }
    val effect = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      when (style) {
        "heavy", "rigid" -> VibrationEffect.EFFECT_HEAVY_CLICK
        "light", "soft" -> VibrationEffect.EFFECT_TICK
        else -> VibrationEffect.EFFECT_CLICK
      }
    } else {
      -1
    }
    val fallbackMs = when (style) {
      "heavy", "rigid" -> 55L
      "light", "soft" -> 30L
      else -> 42L
    }
    triggerTouch(viewConstant, effect, fallbackMs)
  }

  @ReactMethod
  fun success() {
    val viewConstant = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      HapticFeedbackConstants.CONFIRM
    } else {
      HapticFeedbackConstants.KEYBOARD_TAP
    }
    val effect = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) VibrationEffect.EFFECT_DOUBLE_CLICK else -1
    triggerTouch(viewConstant, effect, 48L)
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
