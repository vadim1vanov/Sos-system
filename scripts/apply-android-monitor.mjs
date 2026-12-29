import fs from 'node:fs';
import path from 'node:path';

const androidRoot = process.argv[2] || 'android';
const javaRoot = path.join(androidRoot, 'app/src/main/java');
const manifestPath = path.join(androidRoot, 'app/src/main/AndroidManifest.xml');

function findMainActivity(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findMainActivity(full);
      if (found) return found;
    } else if (entry.name === 'MainActivity.java') {
      return full;
    }
  }
  return null;
}

const mainActivityPath = findMainActivity(javaRoot);
if (!mainActivityPath) {
  throw new Error(`MainActivity.java not found inside ${javaRoot}`);
}

const pkgDir = path.dirname(mainActivityPath);
const existingMain = fs.readFileSync(mainActivityPath, 'utf8');
const pkgMatch = existingMain.match(/^\s*package\s+([a-zA-Z0-9_.]+)\s*;/m);
if (!pkgMatch) {
  throw new Error('Could not detect package declaration in MainActivity.java');
}
const pkg = pkgMatch[1];

const writeJava = (filename, content) => {
  const target = path.join(pkgDir, filename);
  fs.writeFileSync(target, `${content.trim()}\n`, 'utf8');
};

writeJava(
  'MainActivity.java',
  `package ${pkg};

import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SosMonitorPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                    | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            );
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        SosMonitorService.setAppInForeground(true);
    }

    @Override
    public void onPause() {
        SosMonitorService.setAppInForeground(false);
        super.onPause();
    }
}`
);

writeJava(
  'SosMonitorPlugin.java',
  `package ${pkg};

import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "SosMonitor")
public class SosMonitorPlugin extends Plugin {

    @PluginMethod
    public void start(PluginCall call) {
        String projectId = call.getString("projectId", "");
        String databaseId = call.getString("databaseId", "(default)");
        String apiKey = call.getString("apiKey", "");
        String uid = call.getString("uid", "");
        String idToken = call.getString("idToken", "");
        String refreshToken = call.getString("refreshToken", "");
        boolean soundEnabled = call.getBoolean("soundEnabled", true);

        if (projectId.isEmpty() || apiKey.isEmpty() || uid.isEmpty() || refreshToken.isEmpty()) {
            call.reject("Missing Firebase credentials for SOS monitor");
            return;
        }

        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(SosMonitorService.PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(SosMonitorService.KEY_PROJECT_ID, projectId)
            .putString(SosMonitorService.KEY_DATABASE_ID, databaseId)
            .putString(SosMonitorService.KEY_API_KEY, apiKey)
            .putString(SosMonitorService.KEY_UID, uid)
            .putString(SosMonitorService.KEY_ID_TOKEN, idToken)
            .putString(SosMonitorService.KEY_REFRESH_TOKEN, refreshToken)
            .putLong(SosMonitorService.KEY_TOKEN_EXPIRES_AT, System.currentTimeMillis() + 50L * 60L * 1000L)
            .putBoolean(SosMonitorService.KEY_SOUND_ENABLED, soundEnabled)
            .apply();

        try {
            Intent intent = new Intent(ctx, SosMonitorService.class);
            ContextCompat.startForegroundService(ctx, intent);
        } catch (Exception ignored) {
            // Android 12+ may defer service launch if app is not yet foreground
        }

        call.resolve();
    }

    @PluginMethod
    public void updateTokens(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(SosMonitorService.PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor editor = prefs.edit();

        String idToken = call.getString("idToken");
        String refreshToken = call.getString("refreshToken");
        Boolean soundEnabled = call.getBoolean("soundEnabled");

        if (idToken != null && !idToken.isEmpty()) {
            editor.putString(SosMonitorService.KEY_ID_TOKEN, idToken);
            editor.putLong(SosMonitorService.KEY_TOKEN_EXPIRES_AT, System.currentTimeMillis() + 50L * 60L * 1000L);
        }
        if (refreshToken != null && !refreshToken.isEmpty()) {
            editor.putString(SosMonitorService.KEY_REFRESH_TOKEN, refreshToken);
        }
        if (soundEnabled != null) {
            editor.putBoolean(SosMonitorService.KEY_SOUND_ENABLED, soundEnabled);
        }
        editor.apply();

        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Context ctx = getContext();
        SosMonitorService.clearCredentials(ctx);
        SosMonitorService.stopNativeAlarm(ctx);
        try {
            ctx.stopService(new Intent(ctx, SosMonitorService.class));
        } catch (Exception ignored) {
        }
        call.resolve();
    }

    @PluginMethod
    public void stopAlarm(PluginCall call) {
        SosMonitorService.stopNativeAlarm(getContext());
        call.resolve();
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        Context ctx = getContext();
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        boolean ignoringBattery = pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName());

        boolean canFullScreen = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                canFullScreen = nm.canUseFullScreenIntent();
            }
        }

        JSObject ret = new JSObject();
        ret.put("running", SosMonitorService.isServiceRunning());
        ret.put("ignoringBattery", ignoringBattery);
        ret.put("canFullScreen", canFullScreen);
        call.resolve(ret);
    }

    @PluginMethod
    public void openBatterySettings(PluginCall call) {
        Context ctx = getContext();
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        boolean ignoring = pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName());

        if (!ignoring) {
            try {
                Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                intent.setData(Uri.parse("package:" + ctx.getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
            } catch (Exception e) {
                try {
                    Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(fallback);
                } catch (Exception ignored) {
                }
            }
        }

        JSObject ret = new JSObject();
        ret.put("ignoring", ignoring);
        call.resolve(ret);
    }

    @PluginMethod
    public void openFullScreenSettings(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            try {
                Intent intent = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT);
                intent.setData(Uri.parse("package:" + ctx.getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
            } catch (Exception ignored) {
            }
        }
        call.resolve();
    }
}`
);

writeJava(
  'SosMonitorService.java',
  `package ${pkg};

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import androidx.core.app.NotificationCompat;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

public class SosMonitorService extends Service {
    public static final String PREFS_NAME = "mayak_sos_monitor";
    public static final String KEY_PROJECT_ID = "project_id";
    public static final String KEY_DATABASE_ID = "database_id";
    public static final String KEY_API_KEY = "api_key";
    public static final String KEY_UID = "uid";
    public static final String KEY_ID_TOKEN = "id_token";
    public static final String KEY_REFRESH_TOKEN = "refresh_token";
    public static final String KEY_TOKEN_EXPIRES_AT = "token_expires_at";
    public static final String KEY_SOUND_ENABLED = "sound_enabled";
    private static final String KEY_ALERTED_IDS = "alerted_dispatch_ids";

    private static final String CHANNEL_MONITOR_ID = "sos_monitor_bg";
    private static final String CHANNEL_ALARM_ID = "sos_alarm_critical";
    private static final int MONITOR_NOTIF_ID = 911000;
    private static final int ALARM_NOTIF_ID = 911001;
    private static final long POLL_INTERVAL_SECONDS = 12L;

    private static volatile boolean appInForeground = false;
    private static volatile boolean serviceRunning = false;
    private static volatile MediaPlayer alarmPlayer = null;
    private static volatile Vibrator activeVibrator = null;

    private ScheduledExecutorService executor;

    public static void setAppInForeground(boolean inForeground) {
        appInForeground = inForeground;
    }

    public static boolean isServiceRunning() {
        return serviceRunning;
    }

    public static boolean hasCredentials(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return !prefs.getString(KEY_UID, "").isEmpty()
            && !prefs.getString(KEY_REFRESH_TOKEN, "").isEmpty()
            && !prefs.getString(KEY_PROJECT_ID, "").isEmpty()
            && !prefs.getString(KEY_API_KEY, "").isEmpty();
    }

    public static void clearCredentials(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().clear().apply();
    }

    public static synchronized void stopNativeAlarm(Context context) {
        if (alarmPlayer != null) {
            try {
                if (alarmPlayer.isPlaying()) alarmPlayer.stop();
            } catch (Exception ignored) {
            }
            try {
                alarmPlayer.release();
            } catch (Exception ignored) {
            }
            alarmPlayer = null;
        }
        if (activeVibrator != null) {
            try {
                activeVibrator.cancel();
            } catch (Exception ignored) {
            }
            activeVibrator = null;
        }
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.cancel(ALARM_NOTIF_ID);
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ensureChannels();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (!hasCredentials(this)) {
            serviceRunning = false;
            stopSelf();
            return START_NOT_STICKY;
        }

        serviceRunning = true;
        startForegroundCompat();

        if (executor == null || executor.isShutdown()) {
            executor = Executors.newSingleThreadScheduledExecutor();
            executor.scheduleWithFixedDelay(
                this::safePollTick,
                2L,
                POLL_INTERVAL_SECONDS,
                TimeUnit.SECONDS
            );
        }

        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        appInForeground = false;
        if (hasCredentials(this)) {
            try {
                Intent restartIntent = new Intent(getApplicationContext(), SosMonitorService.class);
                int pendingFlags = PendingIntent.FLAG_ONE_SHOT | PendingIntent.FLAG_IMMUTABLE;
                PendingIntent pi = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? PendingIntent.getForegroundService(getApplicationContext(), 911010, restartIntent, pendingFlags)
                    : PendingIntent.getService(getApplicationContext(), 911010, restartIntent, pendingFlags);
                AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
                if (am != null) {
                    am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + 1500L, pi);
                }
            } catch (Exception ignored) {
            }
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        serviceRunning = false;
        if (executor != null) {
            executor.shutdownNow();
            executor = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void startForegroundCompat() {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pendingOpen = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification notif = new NotificationCompat.Builder(this, CHANNEL_MONITOR_ID)
            .setSmallIcon(getSmallIconRes())
            .setColor(0xFFD92D20)
            .setContentTitle("Маяк SOS активен")
            .setContentText("Ожидание экстренных сигналов в фоне")
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(pendingOpen)
            .build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(MONITOR_NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(MONITOR_NOTIF_ID, notif);
        }
    }

    private void ensureChannels() {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        NotificationChannel bg = new NotificationChannel(
            CHANNEL_MONITOR_ID,
            "Фоновый мониторинг SOS",
            NotificationManager.IMPORTANCE_LOW
        );
        bg.setDescription("Позволяет получать сигнал тревоги, когда приложение закрыто");
        bg.setShowBadge(false);
        nm.createNotificationChannel(bg);

        NotificationChannel alarm = new NotificationChannel(
            CHANNEL_ALARM_ID,
            "Критическая тревога SOS",
            NotificationManager.IMPORTANCE_HIGH
        );
        alarm.setDescription("Громкий экстренный вызов с включением экрана");
        alarm.setSound(null, null); // Looping MediaPlayer plays on USAGE_ALARM
        alarm.enableVibration(true);
        alarm.setVibrationPattern(new long[]{0, 600, 300, 600, 300, 600});
        alarm.setBypassDnd(true);
        alarm.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(alarm);
    }

    private int getSmallIconRes() {
        int custom = getResources().getIdentifier("ic_stat_mayak", "drawable", getPackageName());
        return custom != 0 ? custom : getApplicationInfo().icon;
    }

    private void safePollTick() {
        if (appInForeground) return;
        if (!hasCredentials(this)) return;
        try {
            pollFirestore();
        } catch (Exception ignored) {
            // Network glitches retry automatically on next tick
        }
    }

    private void pollFirestore() throws Exception {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String projectId = prefs.getString(KEY_PROJECT_ID, "");
        String databaseId = prefs.getString(KEY_DATABASE_ID, "(default)");
        String apiKey = prefs.getString(KEY_API_KEY, "");
        String uid = prefs.getString(KEY_UID, "");
        String idToken = prefs.getString(KEY_ID_TOKEN, "");
        String refreshToken = prefs.getString(KEY_REFRESH_TOKEN, "");
        long expiresAt = prefs.getLong(KEY_TOKEN_EXPIRES_AT, 0L);

        if (idToken.isEmpty() || System.currentTimeMillis() > expiresAt - 60_000L) {
            String refreshed = refreshFirebaseToken(prefs, apiKey, refreshToken);
            if (refreshed != null) {
                idToken = refreshed;
            }
        }
        if (idToken.isEmpty()) return;

        int statusCode = executeQuery(prefs, projectId, databaseId, uid, idToken);
        if (statusCode == 401 || statusCode == 403) {
            String refreshed = refreshFirebaseToken(prefs, apiKey, prefs.getString(KEY_REFRESH_TOKEN, ""));
            if (refreshed != null) {
                executeQuery(prefs, projectId, databaseId, uid, refreshed);
            }
        }
    }

    private String refreshFirebaseToken(SharedPreferences prefs, String apiKey, String refreshToken) {
        if (apiKey.isEmpty() || refreshToken.isEmpty()) return null;
        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://securetoken.googleapis.com/v1/token?key=" + URLEncoder.encode(apiKey, StandardCharsets.UTF_8.name()));
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");

            String body = "grant_type=refresh_token&refresh_token=" + URLEncoder.encode(refreshToken, StandardCharsets.UTF_8.name());
            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.getBytes(StandardCharsets.UTF_8));
            }

            if (conn.getResponseCode() != 200) return null;
            String resp = readStream(conn.getInputStream());
            JSONObject json = new JSONObject(resp);
            String newIdToken = json.optString("id_token", "");
            String newRefresh = json.optString("refresh_token", refreshToken);
            long expiresInSec = json.optLong("expires_in", 3600L);
            if (newIdToken.isEmpty()) return null;

            prefs.edit()
                .putString(KEY_ID_TOKEN, newIdToken)
                .putString(KEY_REFRESH_TOKEN, newRefresh)
                .putLong(KEY_TOKEN_EXPIRES_AT, System.currentTimeMillis() + expiresInSec * 1000L)
                .apply();
            return newIdToken;
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private int executeQuery(
        SharedPreferences prefs,
        String projectId,
        String databaseId,
        String uid,
        String idToken
    ) throws Exception {
        String encodedDb = URLEncoder.encode(databaseId, StandardCharsets.UTF_8.name());
        URL url = new URL("https://firestore.googleapis.com/v1/projects/" + projectId + "/databases/" + encodedDb + "/documents:runQuery");

        JSONObject payload = new JSONObject();
        JSONObject structured = new JSONObject();
        JSONArray fromArr = new JSONArray();
        fromArr.put(new JSONObject().put("collectionId", "alertDispatches"));
        structured.put("from", fromArr);

        JSONObject fieldFilter = new JSONObject()
            .put("field", new JSONObject().put("fieldPath", "recipientUid"))
            .put("op", "EQUAL")
            .put("value", new JSONObject().put("stringValue", uid));
        structured.put("where", new JSONObject().put("fieldFilter", fieldFilter));
        structured.put("limit", 20);
        payload.put("structuredQuery", structured);

        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        try {
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("Authorization", "Bearer " + idToken);

            try (OutputStream os = conn.getOutputStream()) {
                os.write(payload.toString().getBytes(StandardCharsets.UTF_8));
            }

            int code = conn.getResponseCode();
            if (code != 200) return code;

            String response = readStream(conn.getInputStream());
            handleQueryResults(prefs, response);
            return 200;
        } finally {
            conn.disconnect();
        }
    }

    private void handleQueryResults(SharedPreferences prefs, String response) throws Exception {
        JSONArray rows = new JSONArray(response);
        Set<String> prevAlerted = new HashSet<>(prefs.getStringSet(KEY_ALERTED_IDS, new HashSet<>()));
        Set<String> activeRingingIds = new HashSet<>();

        String newDispatchId = null;
        String newSender = null;
        String newCoords = "";

        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.optJSONObject(i);
            if (row == null) continue;
            JSONObject doc = row.optJSONObject("document");
            if (doc == null) continue;
            JSONObject fields = doc.optJSONObject("fields");
            if (fields == null) continue;

            String status = readString(fields, "status");
            if (!"ringing".equals(status)) continue;

            String name = doc.optString("name", "");
            int slash = name.lastIndexOf('/');
            String docId = slash >= 0 ? name.substring(slash + 1) : name;
            if (docId.isEmpty()) continue;

            activeRingingIds.add(docId);

            if (!prevAlerted.contains(docId) && newDispatchId == null) {
                newDispatchId = docId;
                String ownerName = readString(fields, "ownerName");
                String ownerLogin = readString(fields, "ownerLogin");
                newSender = ownerLogin.isEmpty() ? ownerName : ownerName + " (@" + ownerLogin + ")";
                double lat = readDouble(fields, "lat");
                double lng = readDouble(fields, "lng");
                newCoords = String.format(Locale.US, "%.5f, %.5f", lat, lng);
            }
        }

        if (activeRingingIds.isEmpty()) {
            stopNativeAlarm(this);
            // Keep alerted history trimmed when nothing is ringing
            if (prevAlerted.size() > 50) {
                prefs.edit().putStringSet(KEY_ALERTED_IDS, new HashSet<>()).apply();
            }
            return;
        }

        if (newDispatchId != null) {
            prevAlerted.add(newDispatchId);
            prefs.edit().putStringSet(KEY_ALERTED_IDS, prevAlerted).apply();
            boolean soundEnabled = prefs.getBoolean(KEY_SOUND_ENABLED, true);
            triggerCriticalAlarm(newSender, newCoords, soundEnabled);
        }
    }

    private void triggerCriticalAlarm(String sender, String coords, boolean soundEnabled) {
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            try {
                PowerManager.WakeLock wl = pm.newWakeLock(
                    PowerManager.PARTIAL_WAKE_LOCK,
                    "mayaksos:AlarmWakeLock"
                );
                wl.acquire(10_000L);
            } catch (Exception ignored) {
            }
        }

        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
        );
        PendingIntent fullScreenPi = PendingIntent.getActivity(
            this,
            911002,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification alarmNotif = new NotificationCompat.Builder(this, CHANNEL_ALARM_ID)
            .setSmallIcon(getSmallIconRes())
            .setColor(0xFFD92D20)
            .setContentTitle("ТРЕВОГА SOS: " + sender)
            .setContentText("Координаты: " + coords + " — нажмите, чтобы открыть карту")
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(true)
            .setFullScreenIntent(fullScreenPi, true)
            .setContentIntent(fullScreenPi)
            .build();

        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(ALARM_NOTIF_ID, alarmNotif);
        }

        if (soundEnabled) {
            startAlarmLoop();
        }
        startVibrationLoop();

        try {
            startActivity(launchIntent);
        } catch (Exception ignored) {
        }
    }

    private synchronized void startAlarmLoop() {
        if (alarmPlayer != null) return;
        try {
            Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
            if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            if (uri == null) return;

            MediaPlayer mp = new MediaPlayer();
            mp.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
            );
            mp.setDataSource(this, uri);
            mp.setLooping(true);
            mp.prepare();
            mp.start();
            alarmPlayer = mp;
        } catch (Exception ignored) {
            alarmPlayer = null;
        }
    }

    private synchronized void startVibrationLoop() {
        try {
            Vibrator vibrator;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                vibrator = vm != null ? vm.getDefaultVibrator() : null;
            } else {
                vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (vibrator != null && vibrator.hasVibrator()) {
                long[] pattern = new long[]{0, 600, 300, 600, 300};
                vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0));
                activeVibrator = vibrator;
            }
        } catch (Exception ignored) {
        }
    }

    private static String readString(JSONObject fields, String key) {
        JSONObject obj = fields.optJSONObject(key);
        return obj != null ? obj.optString("stringValue", "") : "";
    }

    private static double readDouble(JSONObject fields, String key) {
        JSONObject obj = fields.optJSONObject(key);
        if (obj == null) return 0.0;
        if (obj.has("doubleValue")) return obj.optDouble("doubleValue", 0.0);
        if (obj.has("integerValue")) return Double.parseDouble(obj.optString("integerValue", "0"));
        return 0.0;
    }

    private static String readStream(InputStream is) throws Exception {
        StringBuilder sb = new StringBuilder();
        try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) {
                sb.append(line);
            }
        }
        return sb.toString();
    }
}`
);

writeJava(
  'SosBootReceiver.java',
  `package ${pkg};

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;

public class SosBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action)
            && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            return;
        }
        if (!SosMonitorService.hasCredentials(context)) return;
        try {
            ContextCompat.startForegroundService(context, new Intent(context, SosMonitorService.class));
        } catch (Exception ignored) {
        }
    }
}`
);

// Patch AndroidManifest.xml cleanly
let xml = fs.readFileSync(manifestPath, 'utf8');

const permissions = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_FINE_LOCATION',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.ACCESS_BACKGROUND_LOCATION',
  'android.permission.RECORD_AUDIO',
  'android.permission.MODIFY_AUDIO_SETTINGS',
  'android.permission.WAKE_LOCK',
  'android.permission.VIBRATE',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.USE_FULL_SCREEN_INTENT',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_LOCATION',
  'android.permission.FOREGROUND_SERVICE_MICROPHONE',
  'android.permission.FOREGROUND_SERVICE_SPECIAL_USE',
  'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
  'android.permission.RECEIVE_BOOT_COMPLETED',
];

const missingPerms = permissions
  .filter((p) => !xml.includes(`name="${p}"`))
  .map((p) => `    <uses-permission android:name="${p}" />`)
  .join('\n');

if (missingPerms) {
  xml = xml.replace('<application', `${missingPerms}\n\n    <application`);
}

// Allow MainActivity to appear over lock screen and turn it on for incoming SOS calls
if (!xml.includes('android:showWhenLocked=')) {
  xml = xml.replace(
    'android:name=".MainActivity"',
    'android:name=".MainActivity"\n            android:showWhenLocked="true"\n            android:turnScreenOn="true"'
  );
}

// Register SosMonitorService with stopWithTask="false" so swiping app away keeps monitoring alive
if (!xml.includes('.SosMonitorService')) {
  const serviceXml = `        <service
            android:name=".SosMonitorService"
            android:enabled="true"
            android:exported="false"
            android:stopWithTask="false"
            android:foregroundServiceType="specialUse">
            <property
                android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
                android:value="Emergency SOS alarm monitoring" />
        </service>

        <receiver
            android:name=".SosBootReceiver"
            android:enabled="true"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
            </intent-filter>
        </receiver>
    </application>`;
  xml = xml.replace(/([ \t]*)<\/application>/, serviceXml);
}

fs.writeFileSync(manifestPath, xml, 'utf8');
console.log(`Installed native SOS background monitor for package ${pkg}`);
