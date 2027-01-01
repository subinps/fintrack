const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
  withStringsXml,
} = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

function buildWidgetsKotlinSource(safePkg, rawPkg) {
  return `package ${safePkg}

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.widget.RemoteViews
import androidx.core.content.ContextCompat
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import org.json.JSONObject
import java.util.concurrent.Executors

private const val PREFS_NAME = "fynd_widget_prefs"
private const val KEY_SNAPSHOT = "snapshot"

internal data class WidgetSnapshot(
  val netWorth: String,
  val liquid: String,
  val monthIn: String,
  val monthOut: String,
  val safeToSpend: String,
  val safeSubtitle: String,
  val splitsNet: String,
  val splitsStatus: String,
  val updatedLabel: String
)

internal object FyndWidgetStore {
  fun read(context: Context): WidgetSnapshot {
    val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    val raw = prefs.getString(KEY_SNAPSHOT, null)
    val json = try {
      if (raw.isNullOrBlank()) JSONObject() else JSONObject(raw)
    } catch (_: Throwable) {
      JSONObject()
    }
    return WidgetSnapshot(
      netWorth = json.optString("netWorth", "₹0"),
      liquid = json.optString("liquid", "₹0"),
      monthIn = json.optString("monthIn", "₹0"),
      monthOut = json.optString("monthOut", "₹0"),
      safeToSpend = json.optString("safeToSpend", "₹0"),
      safeSubtitle = json.optString("safeSubtitle", "Open fynd.money to sync"),
      splitsNet = json.optString("splitsNet", "₹0"),
      splitsStatus = json.optString("splitsStatus", "All settled"),
      updatedLabel = json.optString("updatedLabel", "Tap to open")
    )
  }

  fun write(context: Context, json: String) {
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .edit()
      .putString(KEY_SNAPSHOT, json)
      .apply()
  }

  fun clear(context: Context) {
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .edit()
      .remove(KEY_SNAPSHOT)
      .apply()
  }

  fun deepLinkIntent(context: Context, uri: String, requestCode: Int): PendingIntent {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(uri)).apply {
      setPackage("${rawPkg}")
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
    }
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    return PendingIntent.getActivity(context, requestCode, intent, flags)
  }

  fun updateAll(context: Context) {
    val manager = AppWidgetManager.getInstance(context)
    FyndBalanceWidgetProvider.refreshAll(context, manager)
    FyndQuickActionsWidgetProvider.refreshAll(context, manager)
    FyndPulseWidgetProvider.refreshAll(context, manager)
  }
}

class FyndBalanceWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
    for (id in appWidgetIds) {
      updateOne(context, appWidgetManager, id)
    }
  }

  companion object {
    fun refreshAll(context: Context, manager: AppWidgetManager) {
      val ids = manager.getAppWidgetIds(ComponentName(context, FyndBalanceWidgetProvider::class.java))
      for (id in ids) updateOne(context, manager, id)
    }

    private fun updateOne(context: Context, manager: AppWidgetManager, widgetId: Int) {
      val snap = FyndWidgetStore.read(context)
      val views = RemoteViews(context.packageName, R.layout.fynd_widget_balance)
      views.setTextViewText(R.id.widget_net_worth, snap.netWorth)
      views.setTextViewText(R.id.widget_cash_value, snap.liquid)
      views.setTextViewText(R.id.widget_in_value, snap.monthIn)
      views.setTextViewText(R.id.widget_out_value, snap.monthOut)
      views.setTextViewText(R.id.widget_updated, snap.updatedLabel)

      views.setOnClickPendingIntent(R.id.widget_balance_root, FyndWidgetStore.deepLinkIntent(context, "fyndmoney://", 101))
      views.setOnClickPendingIntent(R.id.widget_btn_add_tx, FyndWidgetStore.deepLinkIntent(context, "fyndmoney://add-transaction", 102))
      views.setOnClickPendingIntent(R.id.widget_btn_groups, FyndWidgetStore.deepLinkIntent(context, "fyndmoney://splits", 103))
      manager.updateAppWidget(widgetId, views)
    }
  }
}

class FyndQuickActionsWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
    for (id in appWidgetIds) {
      updateOne(context, appWidgetManager, id)
    }
  }

  companion object {
    fun refreshAll(context: Context, manager: AppWidgetManager) {
      val ids = manager.getAppWidgetIds(ComponentName(context, FyndQuickActionsWidgetProvider::class.java))
      for (id in ids) updateOne(context, manager, id)
    }

    private fun updateOne(context: Context, manager: AppWidgetManager, widgetId: Int) {
      val views = RemoteViews(context.packageName, R.layout.fynd_widget_quick_actions)
      views.setOnClickPendingIntent(R.id.widget_qa_add, FyndWidgetStore.deepLinkIntent(context, "fyndmoney://add-transaction", 201))
      views.setOnClickPendingIntent(R.id.widget_qa_split, FyndWidgetStore.deepLinkIntent(context, "fyndmoney://splits?quickAdd=1", 202))
      views.setOnClickPendingIntent(R.id.widget_qa_groups, FyndWidgetStore.deepLinkIntent(context, "fyndmoney://splits", 203))
      views.setOnClickPendingIntent(R.id.widget_qa_activity, FyndWidgetStore.deepLinkIntent(context, "fyndmoney://transactions", 204))
      manager.updateAppWidget(widgetId, views)
    }
  }
}

class FyndPulseWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
    for (id in appWidgetIds) {
      updateOne(context, appWidgetManager, id)
    }
  }

  companion object {
    fun refreshAll(context: Context, manager: AppWidgetManager) {
      val ids = manager.getAppWidgetIds(ComponentName(context, FyndPulseWidgetProvider::class.java))
      for (id in ids) updateOne(context, manager, id)
    }

    private fun updateOne(context: Context, manager: AppWidgetManager, widgetId: Int) {
      val snap = FyndWidgetStore.read(context)
      val views = RemoteViews(context.packageName, R.layout.fynd_widget_pulse)
      views.setTextViewText(R.id.widget_safe_value, snap.safeToSpend)
      views.setTextViewText(R.id.widget_safe_sub, snap.safeSubtitle)
      views.setTextViewText(R.id.widget_splits_value, snap.splitsNet)
      views.setTextViewText(R.id.widget_splits_sub, snap.splitsStatus)

      val safeColorRes =
        if (snap.safeToSpend.startsWith("-") || snap.safeSubtitle.lowercase().startsWith("over budget"))
          R.color.fynd_widget_expense
        else
          R.color.fynd_widget_income
      val splitsColorRes = when (snap.splitsStatus) {
        "Owed to you" -> R.color.fynd_widget_income
        "You owe" -> R.color.fynd_widget_expense
        else -> R.color.fynd_widget_assets
      }
      val safeColor = ContextCompat.getColor(context, safeColorRes)
      val splitsColor = ContextCompat.getColor(context, splitsColorRes)
      views.setTextColor(R.id.widget_safe_value, safeColor)
      views.setInt(R.id.widget_safe_dot, "setColorFilter", safeColor)
      views.setTextColor(R.id.widget_splits_value, splitsColor)
      views.setInt(R.id.widget_splits_dot, "setColorFilter", splitsColor)

      views.setOnClickPendingIntent(R.id.widget_pulse_top, FyndWidgetStore.deepLinkIntent(context, "fyndmoney://plan", 301))
      views.setOnClickPendingIntent(R.id.widget_pulse_bottom, FyndWidgetStore.deepLinkIntent(context, "fyndmoney://splits", 302))
      manager.updateAppWidget(widgetId, views)
    }
  }
}

class FyndWidgetBridgeModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private val ioExecutor = Executors.newSingleThreadExecutor()

  override fun getName(): String = "FyndWidgetBridge"

  override fun invalidate() {
    ioExecutor.shutdownNow()
    super.invalidate()
  }

  @ReactMethod
  fun updateSnapshot(json: String, promise: Promise) {
    ioExecutor.execute {
      try {
        FyndWidgetStore.write(reactContext, json)
        FyndWidgetStore.updateAll(reactContext)
        promise.resolve(true)
      } catch (err: Throwable) {
        promise.reject("WIDGET_UPDATE_FAILED", err.message, err)
      }
    }
  }

  @ReactMethod
  fun clearSnapshot(promise: Promise) {
    ioExecutor.execute {
      try {
        FyndWidgetStore.clear(reactContext)
        FyndWidgetStore.updateAll(reactContext)
        promise.resolve(true)
      } catch (err: Throwable) {
        promise.reject("WIDGET_CLEAR_FAILED", err.message, err)
      }
    }
  }

  @ReactMethod
  fun getWidgetStatus(promise: Promise) {
    ioExecutor.execute {
      try {
        val manager = AppWidgetManager.getInstance(reactContext)
        val map = Arguments.createMap().apply {
          putInt("balanceCount", manager.getAppWidgetIds(ComponentName(reactContext, FyndBalanceWidgetProvider::class.java)).size)
          putInt("quickActionsCount", manager.getAppWidgetIds(ComponentName(reactContext, FyndQuickActionsWidgetProvider::class.java)).size)
          putInt("pulseCount", manager.getAppWidgetIds(ComponentName(reactContext, FyndPulseWidgetProvider::class.java)).size)
          putBoolean("pinSupported", Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.isRequestPinAppWidgetSupported)
        }
        promise.resolve(map)
      } catch (err: Throwable) {
        promise.reject("WIDGET_STATUS_FAILED", err.message, err)
      }
    }
  }

  @ReactMethod
  fun requestPinWidget(kind: String, promise: Promise) {
    ioExecutor.execute {
      try {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
          promise.resolve(false)
          return@execute
        }
        val manager = AppWidgetManager.getInstance(reactContext)
        if (!manager.isRequestPinAppWidgetSupported) {
          promise.resolve(false)
          return@execute
        }
        val providerClass = when (kind) {
          "quickActions" -> FyndQuickActionsWidgetProvider::class.java
          "pulse" -> FyndPulseWidgetProvider::class.java
          else -> FyndBalanceWidgetProvider::class.java
        }
        val requested = manager.requestPinAppWidget(ComponentName(reactContext, providerClass), null, null)
        promise.resolve(requested)
      } catch (err: Throwable) {
        promise.reject("WIDGET_PIN_FAILED", err.message, err)
      }
    }
  }
}

class FyndWidgetPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(FyndWidgetBridgeModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;
}

// Mirrors mobile/src/design-system/tokens.ts (WEB_LIGHT)
const COLORS_LIGHT = `<?xml version="1.0" encoding="utf-8"?>
<resources>
  <color name="fynd_widget_bg">#ffffff</color>
  <color name="fynd_widget_surface">#f6f7f9</color>
  <color name="fynd_widget_tile">#e1e4ea</color>
  <color name="fynd_widget_border">#e2e4e9</color>
  <color name="fynd_widget_fg">#0b111e</color>
  <color name="fynd_widget_muted">#535e6e</color>
  <color name="fynd_widget_primary">#a7451b</color>
  <color name="fynd_widget_on_primary">#ffffff</color>
  <color name="fynd_widget_income">#127852</color>
  <color name="fynd_widget_expense">#c31d36</color>
  <color name="fynd_widget_assets">#1369ae</color>
</resources>
`;

// Mirrors mobile/src/design-system/tokens.ts (AMOLED / OLED Void)
const COLORS_NIGHT = `<?xml version="1.0" encoding="utf-8"?>
<resources>
  <color name="fynd_widget_bg">#0c0e13</color>
  <color name="fynd_widget_surface">#08090c</color>
  <color name="fynd_widget_tile">#171a21</color>
  <color name="fynd_widget_border">#1a1d23</color>
  <color name="fynd_widget_fg">#ffffff</color>
  <color name="fynd_widget_muted">#94a3b8</color>
  <color name="fynd_widget_primary">#af491d</color>
  <color name="fynd_widget_on_primary">#ffffff</color>
  <color name="fynd_widget_income">#36d399</color>
  <color name="fynd_widget_expense">#fb7084</color>
  <color name="fynd_widget_assets">#3abff8</color>
</resources>
`;

const DRAWABLE_BG = `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
  <solid android:color="@color/fynd_widget_bg" />
  <corners android:radius="18dp" />
  <stroke android:width="1dp" android:color="@color/fynd_widget_border" />
</shape>
`;

const DRAWABLE_SURFACE = `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
  <solid android:color="@color/fynd_widget_surface" />
  <corners android:radius="12dp" />
  <stroke android:width="1dp" android:color="@color/fynd_widget_border" />
</shape>
`;

const DRAWABLE_TILE = `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
  <solid android:color="@color/fynd_widget_tile" />
  <corners android:radius="12dp" />
</shape>
`;

const DRAWABLE_PRIMARY = `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
  <solid android:color="@color/fynd_widget_primary" />
  <corners android:radius="12dp" />
</shape>
`;

const DRAWABLE_PILL_SURFACE = `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
  <solid android:color="@color/fynd_widget_tile" />
  <corners android:radius="999dp" />
</shape>
`;

const DRAWABLE_PILL_PRIMARY = `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
  <solid android:color="@color/fynd_widget_primary" />
  <corners android:radius="999dp" />
</shape>
`;

const DRAWABLE_DOT = `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="oval">
  <solid android:color="@color/fynd_widget_primary" />
</shape>
`;

const ICON_ADD = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
  android:width="20dp"
  android:height="20dp"
  android:viewportWidth="24"
  android:viewportHeight="24">
  <path
    android:pathData="M12,5v14M5,12h14"
    android:strokeWidth="2.2"
    android:strokeColor="@color/fynd_widget_on_primary"
    android:strokeLineCap="round"
    android:strokeLineJoin="round" />
</vector>
`;

const ICON_SPLIT = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
  android:width="20dp"
  android:height="20dp"
  android:viewportWidth="24"
  android:viewportHeight="24">
  <path
    android:pathData="M5,3v18l2,-1.5 2,1.5 2,-1.5 2,1.5 2,-1.5 2,1.5 2,-1.5V3l-2,1.5 -2,-1.5 -2,1.5 -2,-1.5 -2,1.5 -2,-1.5zM8,9h8M8,13h5"
    android:strokeWidth="1.8"
    android:strokeColor="@color/fynd_widget_fg"
    android:strokeLineCap="round"
    android:strokeLineJoin="round"
    android:fillColor="@android:color/transparent" />
</vector>
`;

const ICON_GROUPS = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
  android:width="20dp"
  android:height="20dp"
  android:viewportWidth="24"
  android:viewportHeight="24">
  <path
    android:pathData="M16,11a3,3 0,1 0,0 -6,3 3,0 0,0 0,6zM8,12a3.5,3.5 0,1 0,0 -7,3.5 3.5,0 0,0 0,7zM2,19c0,-2.8 2.7,-4.5 6,-4.5s6,1.7 6,4.5M14.5,14.8c2.6,0.3 5.5,1.8 5.5,4.2"
    android:strokeWidth="1.8"
    android:strokeColor="@color/fynd_widget_fg"
    android:strokeLineCap="round"
    android:strokeLineJoin="round"
    android:fillColor="@android:color/transparent" />
</vector>
`;

const ICON_ACTIVITY = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
  android:width="20dp"
  android:height="20dp"
  android:viewportWidth="24"
  android:viewportHeight="24">
  <path
    android:pathData="M8,6h13M8,12h13M8,18h13M3.5,6h0.01M3.5,12h0.01M3.5,18h0.01"
    android:strokeWidth="2"
    android:strokeColor="@color/fynd_widget_fg"
    android:strokeLineCap="round"
    android:strokeLineJoin="round"
    android:fillColor="@android:color/transparent" />
</vector>
`;

const LAYOUT_BALANCE = `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
  android:id="@+id/widget_balance_root"
  android:layout_width="match_parent"
  android:layout_height="match_parent"
  android:background="@drawable/fynd_widget_bg"
  android:orientation="vertical"
  android:padding="14dp">

  <LinearLayout
    android:layout_width="match_parent"
    android:layout_height="wrap_content"
    android:gravity="center_vertical"
    android:orientation="horizontal">

    <ImageView
      android:layout_width="7dp"
      android:layout_height="7dp"
      android:layout_marginRight="6dp"
      android:src="@drawable/fynd_widget_dot"
      android:importantForAccessibility="no" />

    <TextView
      android:layout_width="0dp"
      android:layout_height="wrap_content"
      android:layout_weight="1"
      android:text="FYND.MONEY · NET WORTH"
      android:textColor="@color/fynd_widget_muted"
      android:textSize="10sp"
      android:textStyle="bold"
      android:letterSpacing="0.06"
      android:maxLines="1"
      android:ellipsize="end" />

    <TextView
      android:id="@+id/widget_btn_groups"
      android:layout_width="wrap_content"
      android:layout_height="wrap_content"
      android:background="@drawable/fynd_widget_pill_surface"
      android:paddingLeft="10dp"
      android:paddingRight="10dp"
      android:paddingTop="5dp"
      android:paddingBottom="5dp"
      android:layout_marginRight="6dp"
      android:text="Groups"
      android:textColor="@color/fynd_widget_fg"
      android:textSize="11sp"
      android:textStyle="bold"
      android:includeFontPadding="false" />

    <TextView
      android:id="@+id/widget_btn_add_tx"
      android:layout_width="wrap_content"
      android:layout_height="wrap_content"
      android:background="@drawable/fynd_widget_pill_primary"
      android:paddingLeft="10dp"
      android:paddingRight="10dp"
      android:paddingTop="5dp"
      android:paddingBottom="5dp"
      android:text="+ Add"
      android:textColor="@color/fynd_widget_on_primary"
      android:textSize="11sp"
      android:textStyle="bold"
      android:includeFontPadding="false" />
  </LinearLayout>

  <TextView
    android:id="@+id/widget_net_worth"
    android:layout_width="match_parent"
    android:layout_height="wrap_content"
    android:layout_marginTop="8dp"
    android:fontFamily="monospace"
    android:includeFontPadding="false"
    android:text="₹0"
    android:textColor="@color/fynd_widget_fg"
    android:textSize="24sp"
    android:textStyle="bold"
    android:maxLines="1"
    android:ellipsize="end" />

  <LinearLayout
    android:layout_width="match_parent"
    android:layout_height="wrap_content"
    android:layout_marginTop="10dp"
    android:background="@drawable/fynd_widget_surface"
    android:gravity="center_vertical"
    android:orientation="horizontal"
    android:paddingLeft="10dp"
    android:paddingRight="10dp"
    android:paddingTop="8dp"
    android:paddingBottom="8dp">

    <LinearLayout
      android:layout_width="0dp"
      android:layout_height="wrap_content"
      android:layout_weight="1"
      android:orientation="vertical"
      android:paddingRight="6dp">
      <TextView
        android:layout_width="wrap_content"
        android:layout_height="wrap_content"
        android:text="Cash"
        android:textColor="@color/fynd_widget_muted"
        android:textSize="10sp" />
      <TextView
        android:id="@+id/widget_cash_value"
        android:layout_width="wrap_content"
        android:layout_height="wrap_content"
        android:fontFamily="monospace"
        android:includeFontPadding="false"
        android:layout_marginTop="2dp"
        android:text="₹0"
        android:textColor="@color/fynd_widget_assets"
        android:textSize="12sp"
        android:textStyle="bold"
        android:maxLines="1" />
    </LinearLayout>

    <LinearLayout
      android:layout_width="1dp"
      android:layout_height="24dp"
      android:background="@color/fynd_widget_border" />

    <LinearLayout
      android:layout_width="0dp"
      android:layout_height="wrap_content"
      android:layout_weight="1"
      android:orientation="vertical"
      android:paddingLeft="8dp"
      android:paddingRight="6dp">
      <TextView
        android:layout_width="wrap_content"
        android:layout_height="wrap_content"
        android:text="Month In"
        android:textColor="@color/fynd_widget_muted"
        android:textSize="10sp" />
      <TextView
        android:id="@+id/widget_in_value"
        android:layout_width="wrap_content"
        android:layout_height="wrap_content"
        android:fontFamily="monospace"
        android:includeFontPadding="false"
        android:layout_marginTop="2dp"
        android:text="₹0"
        android:textColor="@color/fynd_widget_income"
        android:textSize="12sp"
        android:textStyle="bold"
        android:maxLines="1" />
    </LinearLayout>

    <LinearLayout
      android:layout_width="1dp"
      android:layout_height="24dp"
      android:background="@color/fynd_widget_border" />

    <LinearLayout
      android:layout_width="0dp"
      android:layout_height="wrap_content"
      android:layout_weight="1"
      android:orientation="vertical"
      android:paddingLeft="8dp">
      <TextView
        android:layout_width="wrap_content"
        android:layout_height="wrap_content"
        android:text="Month Out"
        android:textColor="@color/fynd_widget_muted"
        android:textSize="10sp" />
      <TextView
        android:id="@+id/widget_out_value"
        android:layout_width="wrap_content"
        android:layout_height="wrap_content"
        android:fontFamily="monospace"
        android:includeFontPadding="false"
        android:layout_marginTop="2dp"
        android:text="₹0"
        android:textColor="@color/fynd_widget_expense"
        android:textSize="12sp"
        android:textStyle="bold"
        android:maxLines="1" />
    </LinearLayout>
  </LinearLayout>

  <TextView
    android:id="@+id/widget_updated"
    android:layout_width="wrap_content"
    android:layout_height="wrap_content"
    android:layout_marginTop="7dp"
    android:text="Tap to open"
    android:textColor="@color/fynd_widget_muted"
    android:textSize="10sp"
    android:maxLines="1" />
</LinearLayout>
`;

const LAYOUT_QUICK_ACTIONS = `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
  android:layout_width="match_parent"
  android:layout_height="match_parent"
  android:background="@drawable/fynd_widget_bg"
  android:gravity="center_vertical"
  android:orientation="horizontal"
  android:padding="10dp">

  <LinearLayout
    android:id="@+id/widget_qa_add"
    android:layout_width="0dp"
    android:layout_height="match_parent"
    android:layout_weight="1"
    android:background="@drawable/fynd_widget_primary"
    android:gravity="center"
    android:orientation="vertical"
    android:layout_marginRight="6dp"
    android:padding="4dp">
    <ImageView
      android:layout_width="18dp"
      android:layout_height="18dp"
      android:src="@drawable/fynd_widget_ic_add"
      android:importantForAccessibility="no" />
    <TextView
      android:layout_width="wrap_content"
      android:layout_height="wrap_content"
      android:layout_marginTop="2dp"
      android:text="Add Tx"
      android:textColor="@color/fynd_widget_on_primary"
      android:textSize="11sp"
      android:textStyle="bold"
      android:includeFontPadding="false"
      android:maxLines="1" />
  </LinearLayout>

  <LinearLayout
    android:id="@+id/widget_qa_split"
    android:layout_width="0dp"
    android:layout_height="match_parent"
    android:layout_weight="1"
    android:background="@drawable/fynd_widget_tile"
    android:gravity="center"
    android:orientation="vertical"
    android:layout_marginRight="6dp"
    android:padding="4dp">
    <ImageView
      android:layout_width="18dp"
      android:layout_height="18dp"
      android:src="@drawable/fynd_widget_ic_split"
      android:importantForAccessibility="no" />
    <TextView
      android:layout_width="wrap_content"
      android:layout_height="wrap_content"
      android:layout_marginTop="2dp"
      android:text="Split"
      android:textColor="@color/fynd_widget_fg"
      android:textSize="11sp"
      android:textStyle="bold"
      android:includeFontPadding="false"
      android:maxLines="1" />
  </LinearLayout>

  <LinearLayout
    android:id="@+id/widget_qa_groups"
    android:layout_width="0dp"
    android:layout_height="match_parent"
    android:layout_weight="1"
    android:background="@drawable/fynd_widget_tile"
    android:gravity="center"
    android:orientation="vertical"
    android:layout_marginRight="6dp"
    android:padding="4dp">
    <ImageView
      android:layout_width="18dp"
      android:layout_height="18dp"
      android:src="@drawable/fynd_widget_ic_groups"
      android:importantForAccessibility="no" />
    <TextView
      android:layout_width="wrap_content"
      android:layout_height="wrap_content"
      android:layout_marginTop="2dp"
      android:text="Groups"
      android:textColor="@color/fynd_widget_fg"
      android:textSize="11sp"
      android:textStyle="bold"
      android:includeFontPadding="false"
      android:maxLines="1" />
  </LinearLayout>

  <LinearLayout
    android:id="@+id/widget_qa_activity"
    android:layout_width="0dp"
    android:layout_height="match_parent"
    android:layout_weight="1"
    android:background="@drawable/fynd_widget_tile"
    android:gravity="center"
    android:orientation="vertical"
    android:padding="4dp">
    <ImageView
      android:layout_width="18dp"
      android:layout_height="18dp"
      android:src="@drawable/fynd_widget_ic_activity"
      android:importantForAccessibility="no" />
    <TextView
      android:layout_width="wrap_content"
      android:layout_height="wrap_content"
      android:layout_marginTop="2dp"
      android:text="Activity"
      android:textColor="@color/fynd_widget_fg"
      android:textSize="11sp"
      android:textStyle="bold"
      android:includeFontPadding="false"
      android:maxLines="1" />
  </LinearLayout>
</LinearLayout>
`;

const LAYOUT_PULSE = `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
  android:layout_width="match_parent"
  android:layout_height="match_parent"
  android:background="@drawable/fynd_widget_bg"
  android:orientation="vertical"
  android:padding="10dp">

  <LinearLayout
    android:id="@+id/widget_pulse_top"
    android:layout_width="match_parent"
    android:layout_height="0dp"
    android:layout_weight="1"
    android:background="@drawable/fynd_widget_surface"
    android:orientation="vertical"
    android:gravity="center_vertical"
    android:padding="10dp"
    android:layout_marginBottom="6dp">
    <LinearLayout
      android:layout_width="wrap_content"
      android:layout_height="wrap_content"
      android:gravity="center_vertical"
      android:orientation="horizontal">
      <ImageView
        android:id="@+id/widget_safe_dot"
        android:layout_width="6dp"
        android:layout_height="6dp"
        android:layout_marginRight="5dp"
        android:src="@drawable/fynd_widget_dot"
        android:importantForAccessibility="no" />
      <TextView
        android:layout_width="wrap_content"
        android:layout_height="wrap_content"
        android:text="SAFE TO SPEND"
        android:textColor="@color/fynd_widget_muted"
        android:textSize="9sp"
        android:textStyle="bold"
        android:letterSpacing="0.06"
        android:maxLines="1" />
    </LinearLayout>
    <TextView
      android:id="@+id/widget_safe_value"
      android:layout_width="wrap_content"
      android:layout_height="wrap_content"
      android:layout_marginTop="2dp"
      android:fontFamily="monospace"
      android:includeFontPadding="false"
      android:text="₹0"
      android:textColor="@color/fynd_widget_income"
      android:textSize="18sp"
      android:textStyle="bold"
      android:maxLines="1" />
    <TextView
      android:id="@+id/widget_safe_sub"
      android:layout_width="wrap_content"
      android:layout_height="wrap_content"
      android:layout_marginTop="2dp"
      android:text="Budget pulse"
      android:textColor="@color/fynd_widget_muted"
      android:textSize="10sp"
      android:maxLines="1"
      android:ellipsize="end" />
  </LinearLayout>

  <LinearLayout
    android:id="@+id/widget_pulse_bottom"
    android:layout_width="match_parent"
    android:layout_height="0dp"
    android:layout_weight="1"
    android:background="@drawable/fynd_widget_surface"
    android:orientation="vertical"
    android:gravity="center_vertical"
    android:padding="10dp">
    <LinearLayout
      android:layout_width="wrap_content"
      android:layout_height="wrap_content"
      android:gravity="center_vertical"
      android:orientation="horizontal">
      <ImageView
        android:id="@+id/widget_splits_dot"
        android:layout_width="6dp"
        android:layout_height="6dp"
        android:layout_marginRight="5dp"
        android:src="@drawable/fynd_widget_dot"
        android:importantForAccessibility="no" />
      <TextView
        android:layout_width="wrap_content"
        android:layout_height="wrap_content"
        android:text="SHARED GROUPS"
        android:textColor="@color/fynd_widget_muted"
        android:textSize="9sp"
        android:textStyle="bold"
        android:letterSpacing="0.06"
        android:maxLines="1" />
    </LinearLayout>
    <TextView
      android:id="@+id/widget_splits_value"
      android:layout_width="wrap_content"
      android:layout_height="wrap_content"
      android:layout_marginTop="2dp"
      android:fontFamily="monospace"
      android:includeFontPadding="false"
      android:text="₹0"
      android:textColor="@color/fynd_widget_assets"
      android:textSize="18sp"
      android:textStyle="bold"
      android:maxLines="1" />
    <TextView
      android:id="@+id/widget_splits_sub"
      android:layout_width="wrap_content"
      android:layout_height="wrap_content"
      android:layout_marginTop="2dp"
      android:text="All settled"
      android:textColor="@color/fynd_widget_muted"
      android:textSize="10sp"
      android:maxLines="1"
      android:ellipsize="end" />
  </LinearLayout>
</LinearLayout>
`;

function widgetInfoXml(layoutName, minWidthDp, minHeightDp, cellW, cellH, resizeMode = 'horizontal|vertical') {
  return `<?xml version="1.0" encoding="utf-8"?>
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
  android:initialLayout="@layout/${layoutName}"
  android:minWidth="${minWidthDp}dp"
  android:minHeight="${minHeightDp}dp"
  android:targetCellWidth="${cellW}"
  android:targetCellHeight="${cellH}"
  android:resizeMode="${resizeMode}"
  android:updatePeriodMillis="1800000"
  android:widgetCategory="home_screen" />
`;
}

module.exports = function withAndroidWidgets(config) {
  config = withStringsXml(config, (modConfig) => {
    const strings = modConfig.modResults.resources.string || [];
    const entries = [
      ['fynd_widget_balance_label', 'fynd.money · Net Worth & Cashflow'],
      ['fynd_widget_quick_actions_label', 'fynd.money · Quick Actions'],
      ['fynd_widget_pulse_label', 'fynd.money · Safe to Spend & Groups'],
    ];
    for (const [name, value] of entries) {
      const existing = strings.find((item) => item.$ && item.$.name === name);
      if (existing) {
        existing._ = value;
      } else {
        strings.push({ $: { name }, _: value });
      }
    }
    modConfig.modResults.resources.string = strings;
    return modConfig;
  });

  config = withAndroidManifest(config, (modConfig) => {
    const application = modConfig.modResults.manifest.application[0];
    if (!application.receiver) application.receiver = [];

    const receivers = [
      {
        name: '.FyndBalanceWidgetProvider',
        label: '@string/fynd_widget_balance_label',
        meta: '@xml/fynd_widget_balance_info',
      },
      {
        name: '.FyndQuickActionsWidgetProvider',
        label: '@string/fynd_widget_quick_actions_label',
        meta: '@xml/fynd_widget_quick_actions_info',
      },
      {
        name: '.FyndPulseWidgetProvider',
        label: '@string/fynd_widget_pulse_label',
        meta: '@xml/fynd_widget_pulse_info',
      },
    ];

    for (const item of receivers) {
      if (!application.receiver.some((r) => r.$ && r.$['android:name'] === item.name)) {
        application.receiver.push({
          $: {
            'android:name': item.name,
            'android:label': item.label,
            'android:exported': 'true',
          },
          'intent-filter': [
            {
              action: [{ $: { 'android:name': 'android.appwidget.action.APPWIDGET_UPDATE' } }],
            },
          ],
          'meta-data': [
            {
              $: {
                'android:name': 'android.appwidget.provider',
                'android:resource': item.meta,
              },
            },
          ],
        });
      }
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
      const resDir = path.join(mainDir, 'res');

      fs.mkdirSync(javaDir, { recursive: true });
      fs.writeFileSync(path.join(javaDir, 'FyndWidgetPackage.kt'), buildWidgetsKotlinSource(safePkg, pkg), 'utf8');

      for (const [sub, files] of Object.entries({
        values: {
          'fynd_widget_colors.xml': COLORS_LIGHT,
        },
        'values-night': {
          'fynd_widget_colors.xml': COLORS_NIGHT,
        },
        drawable: {
          'fynd_widget_bg.xml': DRAWABLE_BG,
          'fynd_widget_surface.xml': DRAWABLE_SURFACE,
          'fynd_widget_tile.xml': DRAWABLE_TILE,
          'fynd_widget_primary.xml': DRAWABLE_PRIMARY,
          'fynd_widget_pill_surface.xml': DRAWABLE_PILL_SURFACE,
          'fynd_widget_pill_primary.xml': DRAWABLE_PILL_PRIMARY,
          'fynd_widget_dot.xml': DRAWABLE_DOT,
          'fynd_widget_ic_add.xml': ICON_ADD,
          'fynd_widget_ic_split.xml': ICON_SPLIT,
          'fynd_widget_ic_groups.xml': ICON_GROUPS,
          'fynd_widget_ic_activity.xml': ICON_ACTIVITY,
        },
        layout: {
          'fynd_widget_balance.xml': LAYOUT_BALANCE,
          'fynd_widget_quick_actions.xml': LAYOUT_QUICK_ACTIONS,
          'fynd_widget_pulse.xml': LAYOUT_PULSE,
        },
        xml: {
          'fynd_widget_balance_info.xml': widgetInfoXml('fynd_widget_balance', 250, 110, 4, 2),
          'fynd_widget_quick_actions_info.xml': widgetInfoXml('fynd_widget_quick_actions', 250, 44, 4, 1, 'horizontal'),
          'fynd_widget_pulse_info.xml': widgetInfoXml('fynd_widget_pulse', 140, 110, 2, 2),
        },
      })) {
        const dir = path.join(resDir, sub);
        fs.mkdirSync(dir, { recursive: true });
        for (const [filename, content] of Object.entries(files)) {
          fs.writeFileSync(path.join(dir, filename), content, 'utf8');
        }
      }

      const proguardPath = path.join(modConfig.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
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
    if (!contents.includes('FyndWidgetPackage')) {
      if (contents.includes('val packages = PackageList(this).packages.toMutableList()')) {
        contents = contents.replace(
          'return packages',
          'packages.add(FyndWidgetPackage())\n            return packages',
        );
      } else if (contents.includes('val packages = PackageList(this).packages')) {
        contents = contents.replace(
          /val packages = PackageList\(this\)\.packages(?!\.toMutableList\(\))/,
          'val packages = PackageList(this).packages.toMutableList()\n            packages.add(FyndWidgetPackage())',
        );
      } else if (contents.includes('val packages: MutableList<ReactPackage> = PackageList(this).packages')) {
        contents = contents.replace(
          'val packages: MutableList<ReactPackage> = PackageList(this).packages',
          'val packages: MutableList<ReactPackage> = PackageList(this).packages\n            packages.add(FyndWidgetPackage())',
        );
      }
      modConfig.modResults.contents = contents;
    }
    return modConfig;
  });

  return config;
};
