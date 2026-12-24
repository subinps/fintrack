const {
  withAndroidManifest,
  withAndroidStyles,
  withDangerousMod,
  withMainActivity,
  withMainApplication,
} = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

function buildShareIntentKotlinSource(safePkg) {
  return `package ${safePkg}

import android.Manifest
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import android.text.InputType
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.animation.DecelerateInterpolator
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ViewManager
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.LinkedHashSet
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

internal object FyndShareStore {
  private const val EVENT_NAME = "FyndShareReceived"
  private const val EXTRA_HANDLED = "fynd_share_handled"
  private const val PREFS_NAME = "fynd_share_prefs"
  private const val PREF_PENDING_JSON = "pending_share_json"
  private const val PREF_LIVE_STATUS = "live_status_notifications_enabled"
  private const val SHARE_PROGRESS_CHANNEL_ID = "share-progress"
  private const val MAX_IMAGES = 3
  private const val MAX_RAW_BYTES = 20 * 1024 * 1024
  private const val MAX_IMAGE_DIM = 1400
  private const val MAX_TEXT_CHARS = 8192
  private const val MAX_SUBJECT_CHARS = 512
  private val ALLOWED_IMAGE_MIMES = setOf(
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
    "image/heic",
    "image/heif"
  )

  private val executor = Executors.newSingleThreadExecutor()
  private val mainHandler = Handler(Looper.getMainLooper())

  @Volatile
  var reactContext: ReactApplicationContext? = null

  @Volatile
  var activeLatch: CountDownLatch? = null

  @Volatile
  private var pendingPayloadJson: String? = null

  @Volatile
  private var lastPayloadId: String? = null

  fun handleIntent(context: Context, intent: Intent?) {
    prepareShare(context, intent, autoEmit = true, onReady = null)
  }

  fun prepareShare(
    context: Context,
    intent: Intent?,
    autoEmit: Boolean = false,
    onReady: ((json: String?, previewImagePath: String?, previewText: String?, imageCount: Int) -> Unit)? = null
  ) {
    if (intent == null) {
      onReady?.invoke(null, null, null, 0)
      return
    }
    val action = intent.action ?: run {
      onReady?.invoke(null, null, null, 0)
      return
    }
    val isShareAction =
      action == Intent.ACTION_SEND ||
      action == Intent.ACTION_SEND_MULTIPLE ||
      action == Intent.ACTION_PROCESS_TEXT
    if (!isShareAction) {
      onReady?.invoke(null, null, null, 0)
      return
    }
    if (intent.getBooleanExtra(EXTRA_HANDLED, false)) {
      val existing = pendingPayloadJson
      onReady?.invoke(existing, null, null, if (existing != null) 1 else 0)
      return
    }
    intent.putExtra(EXTRA_HANDLED, true)

    val rawProcessText = if (action == Intent.ACTION_PROCESS_TEXT) {
      intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()?.trim()?.take(MAX_TEXT_CHARS)?.takeIf { it.isNotEmpty() }
    } else {
      null
    }
    val rawExtraText = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.trim()?.take(MAX_TEXT_CHARS)?.takeIf { it.isNotEmpty() }
    val rawHtmlText = if (rawExtraText == null && rawProcessText == null) {
      intent.getStringExtra(Intent.EXTRA_HTML_TEXT)
        ?.replace(Regex("<[^>]+>"), " ")
        ?.replace(Regex("\\\\s+"), " ")
        ?.trim()
        ?.take(MAX_TEXT_CHARS)
        ?.takeIf { it.isNotEmpty() }
    } else {
      null
    }
    val subject = intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT)?.toString()?.trim()?.take(MAX_SUBJECT_CHARS)?.takeIf { it.isNotEmpty() }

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

    val text = (rawProcessText ?: rawExtraText ?: rawHtmlText
      ?: clipTexts.joinToString("\\n").trim().takeIf { it.isNotEmpty() })
      ?.take(MAX_TEXT_CHARS)

    if (uris.isEmpty() && text == null) {
      onReady?.invoke(null, null, null, 0)
      return
    }

    val appContext = context.applicationContext
    val capturedUris = uris.take(MAX_IMAGES)
    val latch = CountDownLatch(1)
    activeLatch = latch

    executor.execute {
      var resultJson: String? = null
      var firstLocalPath: String? = null
      var fileCount = 0
      try {
        val shareDir = File(appContext.cacheDir, "fynd-share")
        if (!shareDir.exists()) shareDir.mkdirs()
        pruneOldCacheFiles(shareDir)

        val filesJson = JSONArray()
        var idx = 0
        for (uri in capturedUris) {
          // Use the Activity/receiving context so temporary content:// read grants stay valid
          val fileObj = materializeSharedUri(context, shareDir, uri, idx)
          if (fileObj != null) {
            filesJson.put(fileObj)
            if (firstLocalPath == null) {
              firstLocalPath = fileObj.optString("path").takeIf { it.isNotBlank() }
            }
            idx += 1
          }
        }

        fileCount = filesJson.length()
        if (fileCount == 0 && text == null) return@execute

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
        resultJson = json
        pendingPayloadJson = json
        lastPayloadId = id
        persistPending(appContext, json)
        if (autoEmit) {
          emitToJs(json)
        }
      } catch (_: Throwable) {
        // Ignore malformed share intents gracefully
      } finally {
        latch.countDown()
        if (activeLatch === latch) activeLatch = null
        if (onReady != null) {
          val finalJson = resultJson
          val finalPath = firstLocalPath
          val finalCount = fileCount
          val previewSnippet = listOfNotNull(subject, text).joinToString(" - ").take(180).takeIf { it.isNotBlank() }
          mainHandler.post {
            onReady(finalJson, finalPath, previewSnippet, finalCount)
          }
        }
      }
    }
  }

  fun mergeUserNote(payloadJson: String, userNote: String?): String {
    val clean = userNote?.trim()?.take(1000)?.takeIf { it.isNotEmpty() } ?: return payloadJson
    return try {
      val obj = JSONObject(payloadJson)
      obj.put("userNote", clean)
      obj.toString()
    } catch (_: Throwable) {
      payloadJson
    }
  }

  private fun persistPending(context: Context, json: String?) {
    try {
      val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      if (json == null) {
        prefs.edit().remove(PREF_PENDING_JSON).apply()
      } else {
        prefs.edit().putString(PREF_PENDING_JSON, json).apply()
      }
    } catch (_: Throwable) {
    }
  }

  private fun readPersistedPending(context: Context): String? {
    return try {
      context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).getString(PREF_PENDING_JSON, null)
    } catch (_: Throwable) {
      null
    }
  }

  fun setPendingForUi(context: Context, json: String) {
    pendingPayloadJson = json
    persistPending(context.applicationContext, json)
    emitToJs(json)
  }

  fun setLiveStatusNotificationsEnabled(context: Context, enabled: Boolean) {
    try {
      context.applicationContext
        .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        .edit()
        .putBoolean(PREF_LIVE_STATUS, enabled)
        .apply()
    } catch (_: Throwable) {
    }
  }

  private fun isLiveStatusNotificationsEnabled(context: Context): Boolean {
    return try {
      context.applicationContext
        .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        .getBoolean(PREF_LIVE_STATUS, true)
    } catch (_: Throwable) {
      true
    }
  }

  private fun postInitialProgressNotification(context: Context, payloadJson: String) {
    try {
      val appCtx = context.applicationContext
      if (!isLiveStatusNotificationsEnabled(appCtx)) return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        val granted = ContextCompat.checkSelfPermission(
          appCtx,
          Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
        if (!granted) return
      }

      val obj = JSONObject(payloadJson)
      val shareId = obj.optString("id").trim()
      if (shareId.isEmpty()) return
      val safeId = shareId.replace(Regex("[^a-zA-Z0-9_-]"), "").take(48).ifBlank { "receipt" }
      val tag = "share-live-$safeId"
      val fileCount = obj.optJSONArray("files")?.length() ?: 0

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val nm = appCtx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        if (nm != null && nm.getNotificationChannel(SHARE_PROGRESS_CHANNEL_ID) == null) {
          val channel = NotificationChannel(
            SHARE_PROGRESS_CHANNEL_ID,
            "Receipt Sharing Status",
            NotificationManager.IMPORTANCE_LOW
          ).apply {
            description = "Silent live status while shared receipts are being read and drafted"
            setSound(null, null)
            enableVibration(false)
            setShowBadge(false)
          }
          nm.createNotificationChannel(channel)
        }
      }

      val iconRes = appCtx.applicationInfo.icon.takeIf { it != 0 } ?: android.R.drawable.ic_menu_send
      val notification = NotificationCompat.Builder(appCtx, SHARE_PROGRESS_CHANNEL_ID)
        .setSmallIcon(iconRes)
        .setContentTitle("Processing shared receipt…")
        .setContentText(if (fileCount > 0) "Reading receipt image" else "Analyzing shared payment details")
        .setOngoing(true)
        .setAutoCancel(false)
        .setOnlyAlertOnce(true)
        .setSilent(true)
        .setPriority(NotificationCompat.PRIORITY_LOW)
        .setProgress(0, 0, true)
        .build()

      NotificationManagerCompat.from(appCtx).notify(tag, 0, notification)
    } catch (_: Throwable) {
      // Best-effort status notification; JS headless processing continues regardless.
    }
  }

  fun startHeadlessProcessing(context: Context, payloadJson: String): Boolean {
    return try {
      val appCtx = context.applicationContext
      postInitialProgressNotification(appCtx, payloadJson)
      val serviceIntent = Intent(appCtx, FyndShareHeadlessService::class.java).apply {
        putExtra("payload", payloadJson)
      }
      HeadlessJsTaskService.acquireWakeLockNow(appCtx)
      appCtx.startService(serviceIntent)
      true
    } catch (_: Throwable) {
      false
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

  private fun copyLimitedToFile(context: Context, uri: Uri, dest: File): Long {
    return try {
      context.contentResolver.openInputStream(uri)?.use { input ->
        FileOutputStream(dest).use { out ->
          val buffer = ByteArray(16 * 1024)
          var total = 0L
          while (true) {
            val read = input.read(buffer)
            if (read <= 0) break
            total += read
            if (total > MAX_RAW_BYTES) return -1L
            out.write(buffer, 0, read)
          }
          total
        }
      } ?: -1L
    } catch (_: Throwable) {
      -1L
    }
  }

  private fun materializeSharedUri(
    context: Context,
    shareDir: File,
    uri: Uri,
    index: Int
  ): JSONObject? {
    if (!"content".equals(uri.scheme, ignoreCase = true)) return null
    val resolvedMime = context.contentResolver.getType(uri)?.substringBefore(';')?.trim()?.lowercase()
    if (resolvedMime != null && resolvedMime != "image/*" && !ALLOWED_IMAGE_MIMES.contains(resolvedMime)) {
      return null
    }

    val rawName = queryDisplayName(context, uri)?.takeIf { it.isNotBlank() }
      ?: "upi-screenshot-\${index + 1}.jpg"

    val ts = System.currentTimeMillis()
    val rawTemp = File(shareDir, "raw-\${ts}-\${index}.tmp")
    val baseName = rawName.replace(Regex("\\\\.[^.]+\$"), "")
    val safeBase = baseName.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifBlank { "shared-image" }
    val outFile = File(shareDir, "share-\${ts}-\${index}-\${safeBase}.jpg")

    return try {
      val copied = copyLimitedToFile(context, uri, rawTemp)
      if (copied <= 0L) return null
      val outBytes = tryResizeFileToJpeg(rawTemp, outFile)
      if (outBytes <= 0L) {
        outFile.delete()
        return null
      }
      JSONObject().apply {
        put("uri", Uri.fromFile(outFile).toString())
        put("path", outFile.absolutePath)
        put("name", "\${baseName}.jpg")
        put("mimeType", "image/jpeg")
        put("size", outBytes)
      }
    } finally {
      rawTemp.delete()
    }
  }

  private fun tryResizeFileToJpeg(srcFile: File, outFile: File): Long {
    return try {
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(srcFile.absolutePath, bounds)
      val origW = bounds.outWidth
      val origH = bounds.outHeight
      if (origW <= 0 || origH <= 0) return -1L

      var sampleSize = 1
      while ((origW / sampleSize) > MAX_IMAGE_DIM * 2 || (origH / sampleSize) > MAX_IMAGE_DIM * 2) {
        sampleSize *= 2
      }

      val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sampleSize }
      val decoded = BitmapFactory.decodeFile(srcFile.absolutePath, decodeOpts) ?: return -1L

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

      try {
        FileOutputStream(outFile).use { fos ->
          finalBitmap.compress(Bitmap.CompressFormat.JPEG, 85, fos)
        }
      } finally {
        finalBitmap.recycle()
      }
      outFile.length()
    } catch (_: Throwable) {
      -1L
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

  fun readPending(context: Context? = null): String? {
    val current = pendingPayloadJson
    if (current != null) return current
    if (context != null) {
      val saved = readPersistedPending(context.applicationContext)
      if (saved != null) {
        pendingPayloadJson = saved
        return saved
      }
    }
    return null
  }

  fun clearPending(id: String?, context: Context? = null) {
    if (id.isNullOrBlank() || id == lastPayloadId) {
      pendingPayloadJson = null
      val ctx = context ?: reactContext
      if (ctx != null) {
        persistPending(ctx.applicationContext, null)
      }
    }
  }
}

class FyndShareHeadlessService : HeadlessJsTaskService() {
  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig? {
    val extras = intent?.extras ?: return null
    val payload = extras.getString("payload") ?: return null
    if (payload.isBlank()) return null
    return HeadlessJsTaskConfig(
      "FyndShareHeadlessJs",
      Arguments.fromBundle(extras),
      210000L,
      true
    )
  }
}

class FyndShareActivity : Activity() {
  private val handler = Handler(Looper.getMainLooper())
  private var preparedJson: String? = null
  private var headlessStarted = false
  private var submitted = false
  private var previewBitmap: Bitmap? = null
  private val selectedTags = LinkedHashSet<String>()
  private val chipViews = LinkedHashMap<String, TextView>()

  private var backdropView: FrameLayout? = null
  private var sheetCard: LinearLayout? = null
  private var titleView: TextView? = null
  private var subtitleView: TextView? = null
  private var previewBox: LinearLayout? = null
  private var previewThumbWrap: FrameLayout? = null
  private var previewThumb: ImageView? = null
  private var previewCountBadge: TextView? = null
  private var previewLabelView: TextView? = null
  private var previewTextView: TextView? = null
  private var noteWrap: LinearLayout? = null
  private var noteInput: EditText? = null
  private var chipsScroll: HorizontalScrollView? = null
  private var helperView: TextView? = null
  private var spinnerView: ProgressBar? = null
  private var sendBtn: TextView? = null
  private var openBtn: TextView? = null
  private var actionRow: LinearLayout? = null
  private var confirmBanner: LinearLayout? = null
  private var confirmTextView: TextView? = null

  private val finishAfterConfirmRunnable = Runnable {
    finish()
  }

  private val quickTags = listOf(
    "Split bill",
    "Work expense",
    "Personal",
    "Cash",
    "Credit card",
    "Refund",
    "Transfer"
  )

  private fun isDarkMode(): Boolean {
    val night = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
    return night == Configuration.UI_MODE_NIGHT_YES
  }

  private fun dp(value: Int): Int =
    TypedValue.applyDimension(
      TypedValue.COMPLEX_UNIT_DIP,
      value.toFloat(),
      resources.displayMetrics
    ).toInt()

  private fun roundedBg(fillHex: String, radiusDp: Int, strokeHex: String? = null, strokeDp: Int = 1): GradientDrawable {
    return GradientDrawable().apply {
      shape = GradientDrawable.RECTANGLE
      cornerRadius = dp(radiusDp).toFloat()
      setColor(Color.parseColor(fillHex))
      if (strokeHex != null) {
        setStroke(dp(strokeDp), Color.parseColor(strokeHex))
      }
    }
  }

  private fun topRoundedBg(fillHex: String, radiusDp: Int, strokeHex: String? = null): GradientDrawable {
    val r = dp(radiusDp).toFloat()
    return GradientDrawable().apply {
      shape = GradientDrawable.RECTANGLE
      cornerRadii = floatArrayOf(r, r, r, r, 0f, 0f, 0f, 0f)
      setColor(Color.parseColor(fillHex))
      if (strokeHex != null) {
        setStroke(dp(1), Color.parseColor(strokeHex))
      }
    }
  }

  private fun accentGradientBg(radiusDp: Int): GradientDrawable {
    return GradientDrawable(
      GradientDrawable.Orientation.TL_BR,
      intArrayOf(Color.parseColor("#D97A4A"), Color.parseColor("#B5552C"))
    ).apply {
      shape = GradientDrawable.RECTANGLE
      cornerRadius = dp(radiusDp).toFloat()
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    buildSheetUi()
    processIncomingIntent(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    handler.removeCallbacks(finishAfterConfirmRunnable)
    headlessStarted = false
    submitted = false
    preparedJson = null
    selectedTags.clear()
    noteInput?.setText("")
    updateChipStyles()
    confirmBanner?.visibility = View.GONE
    actionRow?.visibility = View.VISIBLE
    noteWrap?.visibility = View.VISIBLE
    chipsScroll?.visibility = View.VISIBLE
    helperView?.visibility = View.VISIBLE
    processIncomingIntent(intent)
  }

  private fun updateChipStyles() {
    val dark = isDarkMode()
    for ((tag, view) in chipViews) {
      val active = selectedTags.contains(tag)
      if (active) {
        view.background = roundedBg(if (dark) "#3A241A" else "#FCECE3", 999, "#C86A3E", 1)
        view.setTextColor(Color.parseColor(if (dark) "#F5B08B" else "#9E4620"))
      } else {
        view.background = roundedBg(if (dark) "#1B1F29" else "#F2F4F7", 999, if (dark) "#2C3240" else "#DDE2EA", 1)
        view.setTextColor(Color.parseColor(if (dark) "#C7CDD9" else "#475467"))
      }
    }
  }

  private fun composeCombinedNote(): String? {
    val typed = noteInput?.text?.toString()?.trim().orEmpty()
    val tagLine = if (selectedTags.isNotEmpty()) selectedTags.joinToString(", ") else ""
    val combined = when {
      tagLine.isNotEmpty() && typed.isNotEmpty() -> "\$tagLine - \$typed"
      tagLine.isNotEmpty() -> tagLine
      typed.isNotEmpty() -> typed
      else -> ""
    }
    return combined.takeIf { it.isNotBlank() }
  }

  private fun buildSheetUi() {
    val dark = isDarkMode()
    val sheetFill = if (dark) "#111319" else "#FFFFFF"
    val sheetStroke = if (dark) "#262B38" else "#E4E7EC"
    val textPrimary = if (dark) "#F9FAFB" else "#101828"
    val textSecondary = if (dark) "#9AA3B5" else "#667085"
    val brandText = if (dark) "#EA966B" else "#B8562C"
    val cardFill = if (dark) "#181C25" else "#F7F8FA"
    val cardStroke = if (dark) "#252B39" else "#E5E7EB"
    val inputFill = if (dark) "#151922" else "#F9FAFB"
    val inputBorder = if (dark) "#2D3445" else "#D0D5DD"
    val closeFill = if (dark) "#1D222E" else "#F2F4F7"
    val closeText = if (dark) "#CBD2DF" else "#475467"
    val outlineFill = if (dark) "#181C25" else "#FFFFFF"
    val outlineBorder = if (dark) "#30374A" else "#D0D5DD"
    val outlineText = if (dark) "#E5E7EB" else "#1D2939"
    val handleHex = if (dark) "#323848" else "#D0D5DD"

    val backdrop = FrameLayout(this).apply {
      layoutParams = ViewGroup.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT
      )
      setBackgroundColor(Color.parseColor("#8F000000"))
      alpha = 0f
      setOnClickListener { cancelAndClose() }
    }
    backdropView = backdrop

    val sheetLp = FrameLayout.LayoutParams(
      ViewGroup.LayoutParams.MATCH_PARENT,
      ViewGroup.LayoutParams.WRAP_CONTENT,
      Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
    )
    val maxWidthPx = dp(480)
    if (resources.displayMetrics.widthPixels > maxWidthPx) {
      sheetLp.width = maxWidthPx
    }

    val sheet = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      background = topRoundedBg(sheetFill, 26, sheetStroke)
      setPadding(dp(20), dp(10), dp(20), dp(22))
      elevation = dp(16).toFloat()
      isClickable = true
      setOnClickListener { /* Consume taps inside sheet */ }
      translationY = dp(160).toFloat()
    }
    sheetCard = sheet

    // Drag handle pill
    val handle = View(this).apply {
      layoutParams = LinearLayout.LayoutParams(dp(40), dp(4)).apply {
        gravity = Gravity.CENTER_HORIZONTAL
        bottomMargin = dp(14)
      }
      background = roundedBg(handleHex, 999)
    }
    sheet.addView(handle)

    val scroll = ScrollView(this).apply {
      layoutParams = LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.WRAP_CONTENT
      )
      isVerticalScrollBarEnabled = false
      overScrollMode = View.OVER_SCROLL_NEVER
    }
    val content = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
    }
    scroll.addView(content)
    sheet.addView(scroll)

    // Header row
    val headerRow = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }

    val badge = FrameLayout(this).apply {
      val size = dp(42)
      layoutParams = LinearLayout.LayoutParams(size, size).apply {
        marginEnd = dp(12)
      }
      background = accentGradientBg(13)
    }
    val badgeIcon = ImageView(this).apply {
      layoutParams = FrameLayout.LayoutParams(dp(26), dp(26), Gravity.CENTER)
      setImageResource(R.mipmap.ic_launcher)
    }
    badge.addView(badgeIcon)

    val titleCol = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
    }
    val brandTag = TextView(this).apply {
      text = "FYND.MONEY AI"
      setTextColor(Color.parseColor(brandText))
      textSize = 10.5f
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      letterSpacing = 0.1f
    }
    val title = TextView(this).apply {
      text = "Preparing share..."
      setTextColor(Color.parseColor(textPrimary))
      textSize = 19f
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }
    titleView = title
    titleCol.addView(brandTag)
    titleCol.addView(title)

    val spinner = ProgressBar(this).apply {
      val s = dp(20)
      layoutParams = LinearLayout.LayoutParams(s, s).apply {
        marginEnd = dp(8)
      }
    }
    spinnerView = spinner

    val closeBtn = TextView(this).apply {
      val s = dp(32)
      layoutParams = LinearLayout.LayoutParams(s, s)
      gravity = Gravity.CENTER
      text = "X"
      textSize = 13f
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      setTextColor(Color.parseColor(closeText))
      background = roundedBg(closeFill, 999)
      contentDescription = "Cancel share"
      setOnClickListener { cancelAndClose() }
    }

    headerRow.addView(badge)
    headerRow.addView(titleCol)
    headerRow.addView(spinner)
    headerRow.addView(closeBtn)
    content.addView(headerRow)

    val subtitle = TextView(this).apply {
      layoutParams = LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.WRAP_CONTENT
      ).apply {
        topMargin = dp(8)
      }
      text = "Add optional context below, or send right away to draft automatically."
      setTextColor(Color.parseColor(textSecondary))
      textSize = 13f
      setLineSpacing(dp(2).toFloat(), 1f)
    }
    subtitleView = subtitle
    content.addView(subtitle)

    // Preview card
    val preview = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      background = roundedBg(cardFill, 16, cardStroke, 1)
      setPadding(dp(12), dp(10), dp(12), dp(10))
      visibility = View.GONE
      layoutParams = LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.WRAP_CONTENT
      ).apply {
        topMargin = dp(14)
      }
    }
    previewBox = preview

    val thumbWrap = FrameLayout(this).apply {
      val size = dp(58)
      layoutParams = LinearLayout.LayoutParams(size, size).apply {
        marginEnd = dp(12)
      }
      visibility = View.GONE
      clipToOutline = true
      outlineProvider = object : ViewOutlineProvider() {
        override fun getOutline(view: View, outline: Outline) {
          outline.setRoundRect(0, 0, view.width, view.height, dp(12).toFloat())
        }
      }
    }
    previewThumbWrap = thumbWrap

    val thumb = ImageView(this).apply {
      layoutParams = FrameLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT
      )
      scaleType = ImageView.ScaleType.CENTER_CROP
    }
    previewThumb = thumb
    thumbWrap.addView(thumb)

    val countBadge = TextView(this).apply {
      layoutParams = FrameLayout.LayoutParams(
        ViewGroup.LayoutParams.WRAP_CONTENT,
        ViewGroup.LayoutParams.WRAP_CONTENT,
        Gravity.BOTTOM or Gravity.END
      ).apply {
        setMargins(0, 0, dp(4), dp(4))
      }
      setPadding(dp(6), dp(2), dp(6), dp(2))
      setTextColor(Color.WHITE)
      textSize = 10f
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      background = roundedBg("#CC111319", 999)
      visibility = View.GONE
    }
    previewCountBadge = countBadge
    thumbWrap.addView(countBadge)

    val previewTextCol = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
    }
    val previewLabel = TextView(this).apply {
      text = "Receipt attached"
      setTextColor(Color.parseColor(textPrimary))
      textSize = 13f
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }
    previewLabelView = previewLabel
    val previewTxt = TextView(this).apply {
      layoutParams = LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.WRAP_CONTENT
      ).apply {
        topMargin = dp(2)
      }
      setTextColor(Color.parseColor(textSecondary))
      textSize = 12f
      maxLines = 2
      ellipsize = TextUtils.TruncateAt.END
    }
    previewTextView = previewTxt
    previewTextCol.addView(previewLabel)
    previewTextCol.addView(previewTxt)

    preview.addView(thumbWrap)
    preview.addView(previewTextCol)
    content.addView(preview)

    // Note / info input section
    val noteContainer = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      layoutParams = LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.WRAP_CONTENT
      ).apply {
        topMargin = dp(16)
      }
    }
    noteWrap = noteContainer

    val noteLabel = TextView(this).apply {
      text = "Add context for AI (optional)"
      setTextColor(Color.parseColor(textPrimary))
      textSize = 12.5f
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }
    noteContainer.addView(noteLabel)

    val noteBox = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      background = roundedBg(inputFill, 14, inputBorder, 1)
      setPadding(dp(12), dp(10), dp(12), dp(10))
      layoutParams = LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.WRAP_CONTENT
      ).apply {
        topMargin = dp(6)
      }
    }
    val editNote = EditText(this).apply {
      layoutParams = LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.WRAP_CONTENT
      )
      background = null
      minLines = 2
      maxLines = 3
      hint = "e.g. Team lunch, split with Raj, paid via ICICI card..."
      setHintTextColor(Color.parseColor(if (dark) "#667085" else "#98A2B3"))
      setTextColor(Color.parseColor(textPrimary))
      textSize = 13.5f
      gravity = Gravity.TOP or Gravity.START
      inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
      imeOptions = EditorInfo.IME_ACTION_DONE
      setOnFocusChangeListener { _, hasFocus ->
        noteBox.background = roundedBg(
          inputFill,
          14,
          if (hasFocus) "#C86A3E" else inputBorder,
          if (hasFocus) 2 else 1
        )
      }
      setOnEditorActionListener { _, actionId, _ ->
        if (actionId == EditorInfo.IME_ACTION_DONE) {
          submitToBackground()
          true
        } else {
          false
        }
      }
    }
    noteInput = editNote
    noteBox.addView(editNote)
    noteContainer.addView(noteBox)
    content.addView(noteContainer)

    // Quick context chips
    val chipScroller = HorizontalScrollView(this).apply {
      isHorizontalScrollBarEnabled = false
      overScrollMode = View.OVER_SCROLL_NEVER
      layoutParams = LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.WRAP_CONTENT
      ).apply {
        topMargin = dp(10)
      }
    }
    chipsScroll = chipScroller
    val chipRow = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
    }
    chipViews.clear()
    for (tag in quickTags) {
      val chip = TextView(this).apply {
        text = tag
        textSize = 12f
        typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        setPadding(dp(12), dp(7), dp(12), dp(7))
        layoutParams = LinearLayout.LayoutParams(
          ViewGroup.LayoutParams.WRAP_CONTENT,
          ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply {
          marginEnd = dp(8)
        }
        setOnClickListener {
          performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
          if (selectedTags.contains(tag)) {
            selectedTags.remove(tag)
          } else {
            selectedTags.add(tag)
          }
          updateChipStyles()
        }
      }
      chipViews[tag] = chip
      chipRow.addView(chip)
    }
    updateChipStyles()
    chipScroller.addView(chipRow)
    content.addView(chipScroller)

    // Confirmation banner (shown after tapping Send & Draft)
    val confirm = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      background = roundedBg(if (dark) "#10281F" else "#ECFDF3", 14, if (dark) "#1F6F52" else "#ABEFC6", 1)
      setPadding(dp(14), dp(12), dp(14), dp(12))
      visibility = View.GONE
      layoutParams = LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.WRAP_CONTENT
      ).apply {
        topMargin = dp(16)
      }
    }
    val checkDot = TextView(this).apply {
      val s = dp(24)
      layoutParams = LinearLayout.LayoutParams(s, s).apply {
        marginEnd = dp(10)
      }
      gravity = Gravity.CENTER
      text = "OK"
      textSize = 10f
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      setTextColor(Color.WHITE)
      background = roundedBg("#16A34A", 999)
    }
    val confirmText = TextView(this).apply {
      layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
      text = "Sent to fynd.money AI. We will notify you once drafted."
      setTextColor(Color.parseColor(if (dark) "#A7F3D0" else "#067647"))
      textSize = 13f
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }
    confirmTextView = confirmText
    confirm.addView(checkDot)
    confirm.addView(confirmText)
    confirmBanner = confirm
    content.addView(confirm)

    // Bottom buttons
    val btnRow = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      layoutParams = LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.WRAP_CONTENT
      ).apply {
        topMargin = dp(18)
      }
    }
    actionRow = btnRow

    val open = TextView(this).apply {
      layoutParams = LinearLayout.LayoutParams(0, dp(48), 1f).apply {
        marginEnd = dp(10)
      }
      gravity = Gravity.CENTER
      text = "Open in chat"
      setTextColor(Color.parseColor(outlineText))
      textSize = 14f
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      background = roundedBg(outlineFill, 14, outlineBorder, 1)
      isEnabled = false
      alpha = 0.55f
      setOnClickListener { openAppNow() }
    }
    openBtn = open

    val send = TextView(this).apply {
      layoutParams = LinearLayout.LayoutParams(0, dp(48), 1.35f)
      gravity = Gravity.CENTER
      text = "Send & Draft"
      setTextColor(Color.WHITE)
      textSize = 14.5f
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      background = accentGradientBg(14)
      isEnabled = false
      alpha = 0.55f
      setOnClickListener { submitToBackground() }
    }
    sendBtn = send

    btnRow.addView(open)
    btnRow.addView(send)
    content.addView(btnRow)

    val helper = TextView(this).apply {
      layoutParams = LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.WRAP_CONTENT
      ).apply {
        topMargin = dp(10)
      }
      gravity = Gravity.CENTER
      text = "Drafts stay unposted until you approve them."
      setTextColor(Color.parseColor(textSecondary))
      textSize = 11.5f
    }
    helperView = helper
    content.addView(helper)

    backdrop.addView(sheet, sheetLp)
    setContentView(backdrop)

    // Animate in smoothly
    backdrop.animate().alpha(1f).setDuration(200L).start()
    sheet.animate()
      .translationY(0f)
      .setDuration(260L)
      .setInterpolator(DecelerateInterpolator(2.2f))
      .start()
  }

  private fun setButtonsEnabled(enabled: Boolean) {
    sendBtn?.isEnabled = enabled
    sendBtn?.alpha = if (enabled) 1f else 0.55f
    openBtn?.isEnabled = enabled
    openBtn?.alpha = if (enabled) 1f else 0.55f
  }

  private fun processIncomingIntent(incoming: Intent?) {
    FyndShareStore.prepareShare(this, incoming, autoEmit = false) { json, previewPath, previewText, imageCount ->
      if (isFinishing || isDestroyed) return@prepareShare
      spinnerView?.visibility = View.GONE
      if (json == null) {
        titleView?.text = "Could not read item"
        subtitleView?.text = "Try sharing a receipt image or payment message directly."
        setButtonsEnabled(false)
        return@prepareShare
      }

      preparedJson = json
      setButtonsEnabled(true)
      titleView?.text = when {
        imageCount > 1 -> "Share \$imageCount receipts"
        imageCount == 1 -> "Share receipt"
        else -> "Share payment text"
      }

      if (previewPath != null || previewText != null) {
        previewBox?.visibility = View.VISIBLE
        if (previewPath != null) {
          try {
            val opts = BitmapFactory.Options().apply { inSampleSize = 4 }
            previewBitmap?.recycle()
            previewBitmap = BitmapFactory.decodeFile(previewPath, opts)
            if (previewBitmap != null) {
              previewThumb?.setImageBitmap(previewBitmap)
              previewThumbWrap?.visibility = View.VISIBLE
            }
          } catch (_: Throwable) {
            previewThumbWrap?.visibility = View.GONE
          }
          if (imageCount > 1) {
            previewCountBadge?.text = "+\${imageCount - 1}"
            previewCountBadge?.visibility = View.VISIBLE
          } else {
            previewCountBadge?.visibility = View.GONE
          }
        }
        previewLabelView?.text = when {
          imageCount > 1 -> "\$imageCount images attached"
          imageCount == 1 -> "Receipt image attached"
          else -> "Shared message"
        }
        previewTextView?.text = previewText ?: "Ready for fynd.money AI extraction"
      }
    }
  }

  private fun finalPayloadWithNote(): String? {
    val base = preparedJson ?: return null
    return FyndShareStore.mergeUserNote(base, composeCombinedNote())
  }

  private fun submitToBackground() {
    if (submitted) return
    val payload = finalPayloadWithNote() ?: return
    submitted = true
    headlessStarted = true
    viewPerformConfirmHaptic()
    FyndShareStore.startHeadlessProcessing(this, payload)
    noteWrap?.visibility = View.GONE
    chipsScroll?.visibility = View.GONE
    actionRow?.visibility = View.GONE
    helperView?.visibility = View.GONE
    val noteAdded = composeCombinedNote() != null
    confirmTextView?.text = if (noteAdded) {
      "Sent with your note. We will notify you once the entry is drafted."
    } else {
      "Sent to fynd.money AI. We will notify you once the entry is drafted."
    }
    confirmBanner?.visibility = View.VISIBLE
    titleView?.text = "Sent to fynd.money AI"
    subtitleView?.text = "Drafting quietly in the background."
    handler.postDelayed(finishAfterConfirmRunnable, 750L)
  }

  private fun viewPerformConfirmHaptic() {
    val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      HapticFeedbackConstants.CONFIRM
    } else {
      HapticFeedbackConstants.VIRTUAL_KEY
    }
    sheetCard?.performHapticFeedback(code)
  }

  private fun cancelAndClose() {
    if (submitted) {
      finish()
      return
    }
    handler.removeCallbacks(finishAfterConfirmRunnable)
    val idToClear = try {
      preparedJson?.let { JSONObject(it).optString("id").takeIf { s -> s.isNotBlank() } }
    } catch (_: Throwable) {
      null
    }
    FyndShareStore.clearPending(idToClear, applicationContext)
    finish()
  }

  private fun openAppNow() {
    if (submitted) return
    val payload = finalPayloadWithNote()
    if (payload != null) {
      submitted = true
      FyndShareStore.setPendingForUi(applicationContext, payload)
    }
    val launchIntent = Intent(this, MainActivity::class.java).apply {
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
      putExtra("fynd_open_share", true)
    }
    startActivity(launchIntent)
    finish()
  }

  @Suppress("DEPRECATION")
  override fun onBackPressed() {
    cancelAndClose()
  }

  override fun onDestroy() {
    handler.removeCallbacksAndMessages(null)
    previewBitmap?.recycle()
    previewBitmap = null
    super.onDestroy()
  }
}

class FyndShareIntentModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  init {
    FyndShareStore.reactContext = reactContext
  }

  override fun getName(): String = "FyndShareIntent"

  override fun initialize() {
    super.initialize()
    FyndShareStore.reactContext = reactContext
  }

  @ReactMethod
  fun getPendingShare(promise: Promise) {
    Thread {
      try {
        FyndShareStore.activeLatch?.await(2500L, TimeUnit.MILLISECONDS)
        promise.resolve(FyndShareStore.readPending(reactContext))
      } catch (_: Throwable) {
        promise.resolve(FyndShareStore.readPending(reactContext))
      }
    }.start()
  }

  @ReactMethod
  fun clearPendingShare(id: String?, promise: Promise) {
    FyndShareStore.clearPending(id, reactContext)
    promise.resolve(true)
  }

  @ReactMethod
  fun setLiveStatusNotificationsEnabled(enabled: Boolean) {
    FyndShareStore.setLiveStatusNotificationsEnabled(reactContext, enabled)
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

class FyndShareIntentPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(FyndShareIntentModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;
}

const SHARE_ACTIONS = new Set([
  'android.intent.action.SEND',
  'android.intent.action.SEND_MULTIPLE',
  'android.intent.action.PROCESS_TEXT',
]);

function stripShareIntentFilters(activity) {
  if (!Array.isArray(activity['intent-filter'])) return;
  activity['intent-filter'] = activity['intent-filter'].filter((f) => {
    const actions = f.action || [];
    return !actions.some((a) => a.$ && SHARE_ACTIONS.has(a.$['android:name']));
  });
}

function addShareIntentFilters(activity) {
  if (!Array.isArray(activity['intent-filter'])) {
    activity['intent-filter'] = [];
  }
  const filters = activity['intent-filter'];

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

  if (!out.includes('FyndShareStore.handleIntent')) {
    out = out.replace(
      'super.onCreate(null)',
      'super.onCreate(null)\n    FyndShareStore.handleIntent(this, intent)',
    );
  }

  if (!out.includes('override fun onNewIntent')) {
    out = out.replace(
      'override fun getMainComponentName(): String = "main"',
      `override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    FyndShareStore.handleIntent(this, intent)
  }

  override fun getMainComponentName(): String = "main"`,
    );
  }

  return out;
}

const withAndroidShareIntent = (config) => {
  config = withAndroidManifest(config, (modConfig) => {
    const application = modConfig.modResults.manifest.application[0];
    if (!Array.isArray(application.activity)) {
      application.activity = [];
    }
    const activities = application.activity;
    const mainActivity =
      activities.find((a) => a.$ && a.$['android:name'] === '.MainActivity') || activities[0];
    if (mainActivity) {
      stripShareIntentFilters(mainActivity);
    }

    let shareActivity = activities.find((a) => a.$ && a.$['android:name'] === '.FyndShareActivity');
    if (!shareActivity) {
      shareActivity = {
        $: {
          'android:name': '.FyndShareActivity',
          'android:exported': 'true',
          'android:theme': '@style/Theme.FyndShareDialog',
          'android:excludeFromRecents': 'true',
          'android:noHistory': 'true',
          'android:launchMode': 'singleTask',
          'android:taskAffinity': '',
          'android:windowSoftInputMode': 'adjustResize|stateHidden',
        },
        'intent-filter': [],
      };
      activities.push(shareActivity);
    } else {
      shareActivity.$['android:exported'] = 'true';
      shareActivity.$['android:theme'] = '@style/Theme.FyndShareDialog';
      shareActivity.$['android:excludeFromRecents'] = 'true';
      shareActivity.$['android:noHistory'] = 'true';
      shareActivity.$['android:launchMode'] = 'singleTask';
      shareActivity.$['android:taskAffinity'] = '';
      shareActivity.$['android:windowSoftInputMode'] = 'adjustResize|stateHidden';
    }
    addShareIntentFilters(shareActivity);

    if (!Array.isArray(application.service)) {
      application.service = [];
    }
    const hasHeadlessService = application.service.some(
      (s) => s.$ && s.$['android:name'] === '.FyndShareHeadlessService',
    );
    if (!hasHeadlessService) {
      application.service.push({
        $: {
          'android:name': '.FyndShareHeadlessService',
          'android:exported': 'false',
        },
      });
    }

    return modConfig;
  });

  config = withAndroidStyles(config, (modConfig) => {
    const styles = modConfig.modResults.resources.style || [];
    const existingIdx = styles.findIndex((s) => s.$ && s.$.name === 'Theme.FyndShareDialog');
    const dialogStyle = {
      $: {
        name: 'Theme.FyndShareDialog',
        parent: '@android:style/Theme.Translucent.NoTitleBar',
      },
      item: [
        { $: { name: 'android:windowIsTranslucent' }, _: 'true' },
        { $: { name: 'android:windowBackground' }, _: '@android:color/transparent' },
        { $: { name: 'android:windowContentOverlay' }, _: '@null' },
        { $: { name: 'android:windowNoTitle' }, _: 'true' },
        { $: { name: 'android:backgroundDimEnabled' }, _: 'true' },
        { $: { name: 'android:backgroundDimAmount' }, _: '0.58' },
        { $: { name: 'android:statusBarColor' }, _: '@android:color/transparent' },
        { $: { name: 'android:navigationBarColor' }, _: '@android:color/transparent' },
      ],
    };
    if (existingIdx >= 0) {
      styles[existingIdx] = dialogStyle;
    } else {
      styles.push(dialogStyle);
    }
    modConfig.modResults.resources.style = styles;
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
      const pkg = (modConfig.android && modConfig.android.package) || 'money.fynd.app';
      const safePkg = pkg
        .split('.')
        .map((seg) => (seg === 'in' ? '`in`' : seg))
        .join('.');

      const mainDir = path.join(modConfig.modRequest.platformProjectRoot, 'app', 'src', 'main');
      const javaDir = path.join(mainDir, 'java', ...pkg.split('.'));
      fs.mkdirSync(javaDir, { recursive: true });
      fs.writeFileSync(
        path.join(javaDir, 'FyndShareIntentPackage.kt'),
        buildShareIntentKotlinSource(safePkg),
        'utf8',
      );

      const proguardPath = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'proguard-rules.pro',
      );
      if (fs.existsSync(proguardPath)) {
        const keepRule = `-keep class ${pkg}.Fynd** { *; }`;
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
    if (!contents.includes('FyndShareIntentPackage')) {
      if (contents.includes('val packages = PackageList(this).packages.toMutableList()')) {
        contents = contents.replace(
          'return packages',
          'packages.add(FyndShareIntentPackage())\n            return packages',
        );
      } else if (contents.includes('val packages = PackageList(this).packages')) {
        contents = contents.replace(
          /val packages = PackageList\(this\)\.packages(?!\.toMutableList\(\))/,
          'val packages = PackageList(this).packages.toMutableList()\n            packages.add(FyndShareIntentPackage())',
        );
      } else if (contents.includes('val packages: MutableList<ReactPackage> = PackageList(this).packages')) {
        contents = contents.replace(
          'val packages: MutableList<ReactPackage> = PackageList(this).packages',
          'val packages: MutableList<ReactPackage> = PackageList(this).packages\n            packages.add(FyndShareIntentPackage())',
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
