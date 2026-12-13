const {
  withAndroidManifest,
  withDangerousMod,
  withMainActivity,
  withMainApplication,
} = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

function buildShareIntentKotlinSource(safePkg) {
  return `package ${safePkg}

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.provider.OpenableColumns
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ViewManager
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.util.LinkedHashSet
import java.util.UUID
import java.util.concurrent.Executors

internal object FinTrackShareStore {
  private const val EVENT_NAME = "FinTrackShareReceived"
  private const val EXTRA_HANDLED = "fintrack_share_handled"
  private const val MAX_IMAGES = 3
  private const val MAX_RAW_BYTES = 20 * 1024 * 1024
  private const val MAX_IMAGE_DIM = 1400

  private val executor = Executors.newSingleThreadExecutor()

  @Volatile
  var reactContext: ReactApplicationContext? = null

  @Volatile
  private var pendingPayloadJson: String? = null

  @Volatile
  private var lastPayloadId: String? = null

  fun handleIntent(context: Context, intent: Intent?) {
    if (intent == null) return
    val action = intent.action ?: return
    val isShareAction =
      action == Intent.ACTION_SEND ||
      action == Intent.ACTION_SEND_MULTIPLE ||
      action == Intent.ACTION_PROCESS_TEXT
    if (!isShareAction) return
    if (intent.getBooleanExtra(EXTRA_HANDLED, false)) return
    intent.putExtra(EXTRA_HANDLED, true)

    val rawProcessText = if (action == Intent.ACTION_PROCESS_TEXT) {
      intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()?.trim()?.takeIf { it.isNotEmpty() }
    } else {
      null
    }
    val rawExtraText = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.trim()?.takeIf { it.isNotEmpty() }
    val rawHtmlText = if (rawExtraText == null && rawProcessText == null) {
      intent.getStringExtra(Intent.EXTRA_HTML_TEXT)
        ?.replace(Regex("<[^>]+>"), " ")
        ?.replace(Regex("\\\\s+"), " ")
        ?.trim()
        ?.takeIf { it.isNotEmpty() }
    } else {
      null
    }
    val subject = intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT)?.toString()?.trim()?.takeIf { it.isNotEmpty() }

    val uris = LinkedHashSet<Uri>()
    if (action == Intent.ACTION_SEND) {
      @Suppress("DEPRECATION")
      val singleUri = intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
      if (singleUri != null) uris.add(singleUri)
    } else if (action == Intent.ACTION_SEND_MULTIPLE) {
      @Suppress("DEPRECATION")
      val multiUris = intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)
      if (multiUris != null) {
        for (u in multiUris) {
          if (u != null) uris.add(u)
        }
      }
    }

    val clipTexts = ArrayList<String>()
    val clipData = intent.clipData
    if (clipData != null) {
      for (i in 0 until clipData.itemCount) {
        val item = clipData.getItemAt(i)
        val u = item?.uri
        if (u != null) {
          uris.add(u)
        } else {
          val coerced = item?.coerceToText(context)?.toString()?.trim()?.takeIf { it.isNotEmpty() }
          if (coerced != null) clipTexts.add(coerced)
        }
      }
    }

    val text = rawProcessText ?: rawExtraText ?: rawHtmlText
      ?: clipTexts.joinToString("\n").trim().takeIf { it.isNotEmpty() }

    if (uris.isEmpty() && text == null) return

    val appContext = context.applicationContext
    val capturedUris = uris.take(MAX_IMAGES)

    executor.execute {
      try {
        val shareDir = File(appContext.cacheDir, "fintrack-share")
        if (!shareDir.exists()) shareDir.mkdirs()
        pruneOldCacheFiles(shareDir)

        val filesJson = JSONArray()
        var idx = 0
        for (uri in capturedUris) {
          val fileObj = materializeSharedUri(appContext, shareDir, uri, idx)
          if (fileObj != null) {
            filesJson.put(fileObj)
            idx += 1
          }
        }

        if (filesJson.length() == 0 && text == null) return@execute

        val now = System.currentTimeMillis()
        val id = "share_\${now}_\${UUID.randomUUID().toString().take(8)}"
        val payload = JSONObject().apply {
          put("id", id)
          put("createdAt", now)
          if (text != null) put("text", text)
          if (subject != null) put("subject", subject)
          put("files", filesJson)
        }
        val json = payload.toString()
        pendingPayloadJson = json
        lastPayloadId = id
        emitToJs(json)
      } catch (_: Throwable) {
        // Ignore malformed share intents gracefully
      }
    }
  }

  private fun pruneOldCacheFiles(dir: File) {
    val cutoff = System.currentTimeMillis() - 24L * 60L * 60L * 1000L
    dir.listFiles()?.forEach { file ->
      if (file.isFile && file.lastModified() < cutoff) {
        file.delete()
      }
    }
  }

  private fun queryDisplayName(context: Context, uri: Uri): String? {
    return try {
      context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
        if (cursor.moveToFirst()) {
          val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
          if (idx >= 0) cursor.getString(idx) else null
        } else {
          null
        }
      }
    } catch (_: Throwable) {
      null
    }
  }

  private fun readLimitedBytes(context: Context, uri: Uri): ByteArray? {
    return try {
      context.contentResolver.openInputStream(uri)?.use { input ->
        val buffer = ByteArray(16 * 1024)
        val out = ByteArrayOutputStream()
        var total = 0
        while (true) {
          val read = input.read(buffer)
          if (read <= 0) break
          total += read
          if (total > MAX_RAW_BYTES) return null
          out.write(buffer, 0, read)
        }
        out.toByteArray()
      }
    } catch (_: Throwable) {
      null
    }
  }

  private fun materializeSharedUri(
    context: Context,
    shareDir: File,
    uri: Uri,
    index: Int
  ): JSONObject? {
    val rawBytes = readLimitedBytes(context, uri) ?: return null
    if (rawBytes.isEmpty()) return null

    val mime = (context.contentResolver.getType(uri) ?: "image/jpeg").lowercase()
    val rawName = queryDisplayName(context, uri)?.takeIf { it.isNotBlank() }
      ?: "upi-screenshot-\${index + 1}.jpg"

    val ts = System.currentTimeMillis()
    val isImageHint = mime.startsWith("image/") ||
      rawName.matches(Regex(".*\\\\.(png|jpe?g|webp|heic|heif)$", RegexOption.IGNORE_CASE))

    if (isImageHint) {
      val resized = tryResizeToJpeg(rawBytes)
      if (resized != null) {
        val baseName = rawName.replace(Regex("\\\\.[^.]+$"), "")
        val safeBase = baseName.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifBlank { "shared-image" }
        val outFile = File(shareDir, "share-\${ts}-\${index}-\${safeBase}.jpg")
        FileOutputStream(outFile).use { it.write(resized) }
        return JSONObject().apply {
          put("uri", Uri.fromFile(outFile).toString())
          put("name", "\${baseName}.jpg")
          put("mimeType", "image/jpeg")
          put("size", resized.size)
        }
      }
    }

    val safeName = rawName.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifBlank { "shared-\${ts}.bin" }
    val outFile = File(shareDir, "share-\${ts}-\${index}-\${safeName}")
    FileOutputStream(outFile).use { it.write(rawBytes) }
    return JSONObject().apply {
      put("uri", Uri.fromFile(outFile).toString())
      put("name", rawName)
      put("mimeType", mime)
      put("size", rawBytes.size)
    }
  }

  private fun tryResizeToJpeg(rawBytes: ByteArray): ByteArray? {
    return try {
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size, bounds)
      val origW = bounds.outWidth
      val origH = bounds.outHeight
      if (origW <= 0 || origH <= 0) return null

      var sampleSize = 1
      while ((origW / sampleSize) > MAX_IMAGE_DIM * 2 || (origH / sampleSize) > MAX_IMAGE_DIM * 2) {
        sampleSize *= 2
      }

      val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sampleSize }
      val decoded = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size, decodeOpts) ?: return null

      val curW = decoded.width
      val curH = decoded.height
      val maxSide = maxOf(curW, curH)
      val finalBitmap = if (maxSide > MAX_IMAGE_DIM) {
        val scale = MAX_IMAGE_DIM.toFloat() / maxSide.toFloat()
        val dstW = maxOf(1, (curW * scale).toInt())
        val dstH = maxOf(1, (curH * scale).toInt())
        val scaled = Bitmap.createScaledBitmap(decoded, dstW, dstH, true)
        if (scaled !== decoded) decoded.recycle()
        scaled
      } else {
        decoded
      }

      val baos = ByteArrayOutputStream()
      finalBitmap.compress(Bitmap.CompressFormat.JPEG, 85, baos)
      finalBitmap.recycle()
      baos.toByteArray()
    } catch (_: Throwable) {
      null
    }
  }

  private fun emitToJs(json: String) {
    val ctx = reactContext ?: return
    if (!ctx.hasActiveReactInstance()) return
    try {
      ctx
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit(EVENT_NAME, json)
    } catch (_: Throwable) {
      // JS can still read pendingPayloadJson via getPendingShare()
    }
  }

  fun readPending(): String? = pendingPayloadJson

  fun clearPending(id: String?) {
    if (id.isNullOrBlank() || id == lastPayloadId) {
      pendingPayloadJson = null
    }
  }
}

class FinTrackShareIntentModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  init {
    FinTrackShareStore.reactContext = reactContext
  }

  override fun getName(): String = "FinTrackShareIntent"

  override fun initialize() {
    super.initialize()
    FinTrackShareStore.reactContext = reactContext
    val activity = reactContext.currentActivity
    if (activity != null) {
      FinTrackShareStore.handleIntent(reactContext, activity.intent)
    }
  }

  @ReactMethod
  fun getPendingShare(promise: Promise) {
    val activity = reactContext.currentActivity
    if (FinTrackShareStore.readPending() == null && activity != null) {
      FinTrackShareStore.handleIntent(reactContext, activity.intent)
    }
    promise.resolve(FinTrackShareStore.readPending())
  }

  @ReactMethod
  fun clearPendingShare(id: String?, promise: Promise) {
    FinTrackShareStore.clearPending(id)
    promise.resolve(true)
  }

  @ReactMethod
  fun addListener(eventName: String) {
    // Required for NativeEventEmitter compatibility
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    // Required for NativeEventEmitter compatibility
  }
}

class FinTrackShareIntentPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(FinTrackShareIntentModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;
}

function addShareIntentFilters(mainActivity) {
  if (!Array.isArray(mainActivity['intent-filter'])) {
    mainActivity['intent-filter'] = [];
  }
  const filters = mainActivity['intent-filter'];

  const hasActionMime = (actionName, mimeType) =>
    filters.some((f) => {
      const actions = f.action || [];
      const data = f.data || [];
      return (
        actions.some((a) => a.$ && a.$['android:name'] === actionName) &&
        data.some((d) => d.$ && d.$['android:mimeType'] === mimeType)
      );
    });

  if (!hasActionMime('android.intent.action.SEND', 'image/*')) {
    filters.push({
      action: [{ $: { 'android:name': 'android.intent.action.SEND' } }],
      category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
      data: [{ $: { 'android:mimeType': 'image/*' } }],
    });
  }

  if (!hasActionMime('android.intent.action.SEND_MULTIPLE', 'image/*')) {
    filters.push({
      action: [{ $: { 'android:name': 'android.intent.action.SEND_MULTIPLE' } }],
      category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
      data: [{ $: { 'android:mimeType': 'image/*' } }],
    });
  }

  if (!hasActionMime('android.intent.action.SEND', 'text/plain')) {
    filters.push({
      action: [{ $: { 'android:name': 'android.intent.action.SEND' } }],
      category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
      data: [{ $: { 'android:mimeType': 'text/plain' } }],
    });
  }

  if (!hasActionMime('android.intent.action.SEND', 'text/html')) {
    filters.push({
      action: [{ $: { 'android:name': 'android.intent.action.SEND' } }],
      category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
      data: [{ $: { 'android:mimeType': 'text/html' } }],
    });
  }

  if (!hasActionMime('android.intent.action.PROCESS_TEXT', 'text/plain')) {
    filters.push({
      action: [{ $: { 'android:name': 'android.intent.action.PROCESS_TEXT' } }],
      category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
      data: [{ $: { 'android:mimeType': 'text/plain' } }],
    });
  }
}

function patchMainActivityKotlin(contents) {
  let out = contents;
  if (!out.includes('import android.content.Intent')) {
    out = out.replace('import android.os.Build', 'import android.content.Intent\nimport android.os.Build');
  }

  if (!out.includes('FinTrackShareStore.handleIntent')) {
    out = out.replace(
      'super.onCreate(null)',
      'super.onCreate(null)\n    FinTrackShareStore.handleIntent(this, intent)',
    );
  }

  if (!out.includes('override fun onNewIntent')) {
    out = out.replace(
      'override fun getMainComponentName(): String = "main"',
      `override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    FinTrackShareStore.handleIntent(this, intent)
  }

  override fun getMainComponentName(): String = "main"`,
    );
  }

  return out;
}

const withAndroidShareIntent = (config) => {
  config = withAndroidManifest(config, (modConfig) => {
    const application = modConfig.modResults.manifest.application[0];
    const activities = application.activity || [];
    const mainActivity =
      activities.find((a) => a.$ && a.$['android:name'] === '.MainActivity') || activities[0];
    if (mainActivity) {
      addShareIntentFilters(mainActivity);
    }
    return modConfig;
  });

  config = withMainActivity(config, (modConfig) => {
    if (modConfig.modResults.language === 'kt') {
      modConfig.modResults.contents = patchMainActivityKotlin(modConfig.modResults.contents);
    }
    return modConfig;
  });

  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const pkg = (modConfig.android && modConfig.android.package) || 'in.subinps.fintrack';
      const safePkg = pkg
        .split('.')
        .map((seg) => (seg === 'in' ? '`in`' : seg))
        .join('.');

      const mainDir = path.join(modConfig.modRequest.platformProjectRoot, 'app', 'src', 'main');
      const javaDir = path.join(mainDir, 'java', ...pkg.split('.'));
      fs.mkdirSync(javaDir, { recursive: true });
      fs.writeFileSync(
        path.join(javaDir, 'FinTrackShareIntentPackage.kt'),
        buildShareIntentKotlinSource(safePkg),
        'utf8',
      );

      const proguardPath = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'proguard-rules.pro',
      );
      if (fs.existsSync(proguardPath)) {
        const keepRule = `-keep class ${pkg}.FinTrack** { *; }`;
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
    if (!contents.includes('FinTrackShareIntentPackage')) {
      if (contents.includes('val packages = PackageList(this).packages.toMutableList()')) {
        contents = contents.replace(
          'return packages',
          'packages.add(FinTrackShareIntentPackage())\n            return packages',
        );
      } else if (contents.includes('val packages = PackageList(this).packages')) {
        contents = contents.replace(
          /val packages = PackageList\(this\)\.packages(?!\.toMutableList\(\))/,
          'val packages = PackageList(this).packages.toMutableList()\n            packages.add(FinTrackShareIntentPackage())',
        );
      } else if (contents.includes('val packages: MutableList<ReactPackage> = PackageList(this).packages')) {
        contents = contents.replace(
          'val packages: MutableList<ReactPackage> = PackageList(this).packages',
          'val packages: MutableList<ReactPackage> = PackageList(this).packages\n            packages.add(FinTrackShareIntentPackage())',
        );
      }
      modConfig.modResults.contents = contents;
    }
    return modConfig;
  });

  return config;
};

withAndroidShareIntent.buildShareIntentKotlinSource = buildShareIntentKotlinSource;
withAndroidShareIntent.addShareIntentFilters = addShareIntentFilters;
withAndroidShareIntent.patchMainActivityKotlin = patchMainActivityKotlin;

module.exports = withAndroidShareIntent;
