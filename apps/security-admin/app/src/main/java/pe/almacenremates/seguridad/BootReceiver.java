package pe.almacenremates.seguridad;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Base64;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;

/** Resumes visible monitoring after unlock/reboot or an application update. */
public class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        if (intent == null || !(Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())
            || Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction()))) return;
        if (Api.prefs(context).getLong("user", 0) < 1) return;
        String session = Api.session(context);
        if (session.isEmpty()) return;
        MonitorService.channels(context);
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel alerts = manager.getNotificationChannel(MonitorService.ALERT_CHANNEL);
        if ((Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            || !manager.areNotificationsEnabled() || alerts == null || alerts.getImportance() == NotificationManager.IMPORTANCE_NONE) return;
        // This expiration check only avoids starting with a known expired token.
        // The server still verifies signature, role and permissions on every read.
        try {
            String[] parts = session.replaceFirst("^Bearer ", "").split("\\.");
            JSONObject claims = new JSONObject(new String(Base64.decode(parts[1], Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING), StandardCharsets.UTF_8));
            if (claims.has("exp") && claims.optLong("exp", 0) <= System.currentTimeMillis() / 1000L) {
                remind(context, "Inicia sesión para reanudar los avisos de Seguridad."); return;
            }
        } catch (Exception invalid) { remind(context, "Abre Seguridad e inicia sesión para recibir avisos."); return; }
        Api.prefs(context).edit().putBoolean("monitor", true).apply();
        try { context.startForegroundService(new Intent(context, MonitorService.class)); }
        catch (IllegalStateException | SecurityException restricted) {
            Api.prefs(context).edit().putBoolean("monitor", false).apply();
            remind(context, "Android necesita que abras Seguridad para reanudar el monitoreo.");
        }
    }

    private void remind(Context context, String message) {
        Notification notification = new Notification.Builder(context, MonitorService.ALERT_CHANNEL)
            .setSmallIcon(R.drawable.ic_security).setContentTitle("Asiste Seguridad")
            .setContentText(message).setAutoCancel(true).setContentIntent(MonitorService.open(context, 3, null)).build();
        context.getSystemService(NotificationManager.class).notify(3, notification);
    }
}
