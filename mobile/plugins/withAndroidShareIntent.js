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

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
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
    onReady: ((json: String?, previewImagePath: String?, previewText: String?, hasImages: Boolean) -> Unit)? = null
  ) {
    if (intent == null) {
      onReady?.invoke(null, null, null, false)
      return
    }
    val action = intent.action ?: run {
      onReady?.invoke(null, null, null, false)
      return
    }
    val isShareAction =
      action == Intent.ACTION_SEND ||
      action == Intent.ACTION_SEND_MULTIPLE ||
      action == Intent.ACTION_PROCESS_TEXT
    if (!isShareAction) {
      onReady?.invoke(null, null, null, false)
      return
    }
    if (intent.getBooleanExtra(EXTRA_HANDLED, false)) {
      val existing = pendingPayloadJson
      onReady?.invoke(existing, null, null, existing != null)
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
      onReady?.invoke(null, null, null, false)
      return
    }

    val appContext = context.applicationContext
    val capturedUris = uris.take(MAX_IMAGES)
    val latch = CountDownLatch(1)
    activeLatch = latch

    executor.execute {
      var resultJson: String? = null
      var firstLocalPath: String? = null
      var hasImages = false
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

        hasImages = filesJson.length() > 0
        if (!hasImages && text == null) return@execute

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
          val finalHasImages = hasImages
          val previewSnippet = listOfNotNull(subject, text).joinToString(" - ").take(140).takeIf { it.isNotBlank() }
          mainHandler.post {
            onReady(finalJson, finalPath, previewSnippet, finalHasImages)
          }
        }
      }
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

  fun startHeadlessProcessing(context: Context, payloadJson: String): Boolean {
    return try {
      val appCtx = context.applicationContext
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
    val baseName = rawName.replace(Regex("\\\\.[^.]+$"), "")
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
      60000L,
      true
    )
  }
}

class FyndShareActivity : Activity() {
  private val handler = Handler(Looper.getMainLooper())
  private var preparedJson: String? = null
  private var headlessStarted = false
  private var previewBitmap: Bitmap? = null
  private var titleView: TextView? = null
  private var subtitleView: TextView? = null
  private var previewBox: LinearLayout? = null
  private var previewThumb: ImageView? = null
  private var previewTextView: TextView? = null
  private var spinnerView: ProgressBar? = null
  private var openBtn: TextView? = null
  private var doneBtn: TextView? = null

  private val autoStartRunnable = Runnable {
    triggerHeadlessIfNeeded()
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

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    buildPopupUi()
    processIncomingIntent(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    handler.removeCallbacks(autoStartRunnable)
    headlessStarted = false
    preparedJson = null
    processIncomingIntent(intent)
  }

  private fun buildPopupUi() {
    val backdrop = FrameLayout(this).apply {
      layoutParams = ViewGroup.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT
      )
      setBackgroundColor(Color.parseColor("#8A000000"))
      setPadding(dp(20), dp(24), dp(20), dp(24))
      setOnClickListener { dismissToBackground() }
    }

    val card = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      background = roundedBg("#12141A", 24, "#292E3B", 1)
      setPadding(dp(20), dp(20), dp(20), dp(20))
      elevation = dp(12).toFloat()
      isClickable = true
      setOnClickListener { /* Consume taps inside card */ }
    }

    val cardLp = FrameLayout.LayoutParams(
      ViewGroup.LayoutParams.MATCH_PARENT,
      ViewGroup.LayoutParams.WRAP_CONTENT,
      Gravity.CENTER
    )
    val maxWidthPx = dp(380)
    if (resources.displayMetrics.widthPixels > maxWidthPx + dp(40)) {
      cardLp.width = maxWidthPx
    }

    // Header row: copper AI badge + title
    val headerRow = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }

    val badge = FrameLayout(this).apply {
      val size = dp(40)
      layoutParams = LinearLayout.LayoutParams(size, size).apply {
        marginEnd = dp(12)
      }
      background = roundedBg("#C86A3E", 12)
    }
    val badgeIcon = ImageView(this).apply {
      layoutParams = FrameLayout.LayoutParams(dp(24), dp(24), Gravity.CENTER)
      setImageResource(R.mipmap.ic_launcher)
    }
    badge.addView(badgeIcon)

    val titleCol = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
    }
    val brandTag = TextView(this).apply {
      text = "FYND.MONEY AI"
      setTextColor(Color.parseColor("#E38B5F"))
      textSize = 11f
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      letterSpacing = 0.08f
    }
    val title = TextView(this).apply {
      text = "Receipt sent to fynd.money AI"
      setTextColor(Color.parseColor("#F9FAFB"))
      textSize = 17f
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }
    titleView = title
    titleCol.addView(brandTag)
    titleCol.addView(title)

    val spinner = ProgressBar(this).apply {
      val s = dp(20)
      layoutParams = LinearLayout.LayoutParams(s, s)
    }
    spinnerView = spinner

    headerRow.addView(badge)
    headerRow.addView(titleCol)
    headerRow.addView(spinner)
    card.addView(headerRow)

    val subtitle = TextView(this).apply {
      layoutParams = LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.WRAP_CONTENT
      ).apply {
        topMargin = dp(12)
      }
      text = "Drafting your transaction in the background. You'll be notified once your draft is ready."
      setTextColor(Color.parseColor("#A1A7B5"))
      textSize = 13.5f
      setLineSpacing(dp(3).toFloat(), 1f)
    }
    subtitleView = subtitle
    card.addView(subtitle)

    // Preview box (thumbnail or text snippet)
    val preview = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      background = roundedBg("#191D26", 14, "#252A36", 1)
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

    val thumb = ImageView(this).apply {
      layoutParams = LinearLayout.LayoutParams(dp(44), dp(44)).apply {
        marginEnd = dp(10)
      }
      scaleType = ImageView.ScaleType.CENTER_CROP
      visibility = View.GONE
    }
    previewThumb = thumb

    val previewTxt = TextView(this).apply {
      layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
      setTextColor(Color.parseColor("#D5DAE4"))
      textSize = 12.5f
      maxLines = 2
      ellipsize = TextUtils.TruncateAt.END
    }
    previewTextView = previewTxt

    preview.addView(thumb)
    preview.addView(previewTxt)
    card.addView(preview)

    // Buttons row: Done (dismiss & process) + Open fynd.money (optional open app)
    val btnRow = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      layoutParams = LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.WRAP_CONTENT
      ).apply {
        topMargin = dp(18)
      }
    }

    val done = TextView(this).apply {
      layoutParams = LinearLayout.LayoutParams(0, dp(44), 1f).apply {
        marginEnd = dp(10)
      }
      gravity = Gravity.CENTER
      text = "Done"
      setTextColor(Color.parseColor("#E5E7EB"))
      textSize = 14f
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      background = roundedBg("#1E232E", 14, "#2F3545", 1)
      setOnClickListener { dismissToBackground() }
    }
    doneBtn = done

    val open = TextView(this).apply {
      layoutParams = LinearLayout.LayoutParams(0, dp(44), 1.35f)
      gravity = Gravity.CENTER
      text = "Open fynd.money"
      setTextColor(Color.WHITE)
      textSize = 14f
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      background = roundedBg("#C86A3E", 14)
      setOnClickListener { openAppNow() }
    }
    openBtn = open

    btnRow.addView(done)
    btnRow.addView(open)
    card.addView(btnRow)

    backdrop.addView(card, cardLp)
    setContentView(backdrop)
  }

  private fun processIncomingIntent(incoming: Intent?) {
    FyndShareStore.prepareShare(this, incoming, autoEmit = false) { json, previewPath, previewText, hasImages ->
      if (isFinishing || isDestroyed) return@prepareShare
      spinnerView?.visibility = View.GONE
      if (json == null) {
        titleView?.text = "Could not read shared item"
        subtitleView?.text = "Try sharing a receipt image or transaction text message directly."
        return@prepareShare
      }

      preparedJson = json
      titleView?.text = if (hasImages) "Receipt sent to fynd.money AI" else "Message sent to fynd.money AI"

      if (previewPath != null || previewText != null) {
        previewBox?.visibility = View.VISIBLE
        if (previewPath != null) {
          try {
            val opts = BitmapFactory.Options().apply { inSampleSize = 4 }
            previewBitmap?.recycle()
            previewBitmap = BitmapFactory.decodeFile(previewPath, opts)
            if (previewBitmap != null) {
              previewThumb?.setImageBitmap(previewBitmap)
              previewThumb?.visibility = View.VISIBLE
            }
          } catch (_: Throwable) {
            previewThumb?.visibility = View.GONE
          }
        }
        previewTextView?.text = previewText ?: "Screenshot queued for AI drafting"
      }

      // Start background drafting shortly after the popup is visible on screen
      handler.postDelayed(autoStartRunnable, 700L)
    }
  }

  private fun triggerHeadlessIfNeeded(): Boolean {
    val json = preparedJson ?: return false
    if (headlessStarted) return true
    headlessStarted = true
    return FyndShareStore.startHeadlessProcessing(this, json)
  }

  private fun dismissToBackground() {
    handler.removeCallbacks(autoStartRunnable)
    triggerHeadlessIfNeeded()
    finish()
  }

  private fun openAppNow() {
    handler.removeCallbacks(autoStartRunnable)
    val json = preparedJson
    if (json != null && !headlessStarted) {
      FyndShareStore.setPendingForUi(applicationContext, json)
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
    dismissToBackground()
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
