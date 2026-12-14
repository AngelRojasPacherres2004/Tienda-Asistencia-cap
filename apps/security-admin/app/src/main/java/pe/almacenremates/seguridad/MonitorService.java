package pe.almacenremates.seguridad;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.*;
import org.json.*;
import java.util.concurrent.*;

public class MonitorService extends Service {
    static final String ALERT_CHANNEL = "store-security-alerts-v1", MONITOR_CHANNEL = "security-monitor-v1";
    static final String EVENT = BuildConfig.APPLICATION_ID + ".EVENT";
    private ScheduledExecutorService worker;
    private long userId;
    private int failures;

    static void channels(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel monitor = new NotificationChannel(MONITOR_CHANNEL, "Monitoreo activo", NotificationManager.IMPORTANCE_LOW);
        monitor.setDescription("Estado de la conexión con los avisos de Seguridad");
        manager.createNotificationChannel(monitor);
        NotificationChannel alerts = new NotificationChannel(ALERT_CHANNEL, "Alertas y requerimientos de tienda", NotificationManager.IMPORTANCE_HIGH);
        alerts.setDescription("Nuevas observaciones registradas por Seguridad en las tiendas");
        alerts.enableVibration(true); alerts.setVibrationPattern(new long[]{0, 350, 150, 350});
        alerts.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build());
        alerts.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        manager.createNotificationChannel(alerts);
    }

    static PendingIntent open(Context context, int code, JSONObject event) {
        Intent intent = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (event != null) intent.putExtra("event", event.toString());
        return PendingIntent.getActivity(context, code, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private Notification status(String text) {
        return new Notification.Builder(this, MONITOR_CHANNEL).setSmallIcon(R.drawable.ic_security)
            .setContentTitle("Asiste Seguridad · monitoreo activo").setContentText(text).setOngoing(true)
            .setContentIntent(open(this, 0, null)).build();
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && "STOP".equals(intent.getAction())) {
            Api.prefs(this).edit().putBoolean("monitor", false).apply(); stopSelf(); return START_NOT_STICKY;
        }
        channels(this);
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, status("Consultando requerimientos y alertas"), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(1, status("Consultando requerimientos y alertas"));
        userId = Api.prefs(this).getLong("user", 0);
        if (!Api.prefs(this).getBoolean("monitor", false) || userId == 0 || Api.session(this).isEmpty()) { stopSelf(); return START_NOT_STICKY; }
        if (worker == null) {
            worker = Executors.newSingleThreadScheduledExecutor();
            worker.scheduleWithFixedDelay(this::poll, 0, 20, TimeUnit.SECONDS);
        }
        return START_STICKY;
    }

    // Synchronous persistence runs on the worker and must finish before advancing the cursor.
    @SuppressLint("ApplySharedPref")
    private void poll() {
        try {
            if (!Api.prefs(this).getBoolean("monitor", false) || userId != Api.prefs(this).getLong("user", 0)) { stopSelf(); return; }
            NotificationManager manager = getSystemService(NotificationManager.class);
            NotificationChannel alerts = manager.getNotificationChannel(ALERT_CHANNEL);
            if (!manager.areNotificationsEnabled() || alerts == null || alerts.getImportance() == NotificationManager.IMPORTANCE_NONE) {
                Api.prefs(this).edit().putBoolean("monitor", false).apply(); stopSelf(); return;
            }
            String cookie = Api.session(this);
            String cursor = Api.prefs(this).getString("cursor-" + userId, null);
            JSONObject result = Api.get("/security-app/notifications" + (cursor == null ? "" : "?after=" + cursor), cookie);
            JSONArray events = result.getJSONArray("events");
            for (int i = 0; i < events.length(); i++) {
                JSONObject event = events.getJSONObject(i);
                // Persist before moving the cursor: a received record can be reopened even
                // when Android delays launching the activity or the process is recreated.
                JSONArray inbox = new JSONArray(Api.prefs(this).getString("inbox-" + userId, "[]"));
                JSONArray saved = new JSONArray(); boolean duplicate = false;
                for (int j = Math.max(0, inbox.length() - 49); j < inbox.length(); j++) {
                    JSONObject previous = inbox.getJSONObject(j);
                    if (previous.getString("id").equals(event.getString("id"))) duplicate = true;
                    saved.put(previous);
                }
                if (!duplicate) {
                    saved.put(event); if (!Api.prefs(this).edit().putString("inbox-" + userId, saved.toString()).commit()) throw new java.io.IOException("No se pudo guardar el aviso.");
                    announce(event);
                }
            }
            if (!Api.prefs(this).edit().putString("cursor-" + userId, result.getString("cursor")).commit()) throw new java.io.IOException("No se pudo guardar la posición.");
            failures = 0;
            getSystemService(NotificationManager.class).notify(1, status("Conectado · revisión cada 20 segundos"));
        } catch (Api.Failure failure) {
            if (failure.status == 401 || failure.status == 403 || failure.status == 426) {
                Api.prefs(this).edit().putBoolean("monitor", false).apply();
                Notification notice = new Notification.Builder(this, ALERT_CHANNEL).setSmallIcon(R.drawable.ic_security)
                    .setContentTitle(failure.status == 426 ? "Actualización obligatoria" : "Inicia sesión para recibir avisos")
                    .setContentText(failure.getMessage()).setAutoCancel(true).setContentIntent(open(this, 2, null)).build();
                getSystemService(NotificationManager.class).notify(2, notice);
                sendBroadcast(new Intent(EVENT).setPackage(getPackageName()).putExtra("status", failure.status), getPackageName()+".permission.INTERNAL_EVENTS");
                stopSelf();
            } else disconnected();
        } catch (Exception failure) { disconnected(); }
    }

    private void disconnected() {
        failures++;
        getSystemService(NotificationManager.class).notify(1, status("Sin conexión · reintentando; no se perderá la posición"));
        // Limit repeated work during long outages without dropping the saved cursor.
        if (failures > 3) try { Thread.sleep(Math.min(60000, failures * 5000L)); } catch (InterruptedException ignored) { Thread.currentThread().interrupt(); }
    }

    private void announce(JSONObject event) throws Exception {
        int code = 100 + (int)(Long.parseLong(event.getString("id")) % 1000000000L);
        String title = event.getString("type_label") + " · " + event.getString("store");
        String detail = event.getString("area") + " · " + event.getString("description");
        Notification notification = new Notification.Builder(this, ALERT_CHANNEL).setSmallIcon(R.drawable.ic_security)
            .setContentTitle(title).setContentText(detail).setStyle(new Notification.BigTextStyle().bigText(detail))
            .setCategory(Notification.CATEGORY_EVENT).setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true)
            .setContentIntent(open(this, code, event)).build();
        if (Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)
            getSystemService(NotificationManager.class).notify(code, notification);
        sendBroadcast(new Intent(EVENT).setPackage(getPackageName()).putExtra("event", event.toString()), getPackageName()+".permission.INTERNAL_EVENTS");
    }

    @Override public void onDestroy() { if (worker != null) worker.shutdownNow(); stopForeground(STOP_FOREGROUND_REMOVE); super.onDestroy(); }
    @Override public IBinder onBind(Intent intent) { return null; }
}
