package pe.almacenremates.seguridad;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import org.json.JSONObject;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class Api {
    static class Failure extends Exception {
        final int status;
        Failure(int status, String message) { super(message); this.status = status; }
    }
    static JSONObject get(String path, String cookie) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(BuildConfig.API_URL + path).openConnection();
        connection.setConnectTimeout(15000); connection.setReadTimeout(20000); connection.setInstanceFollowRedirects(false);
        connection.setRequestProperty("Accept", "application/json");
        connection.setRequestProperty("Cache-Control", "no-cache");
        if (cookie != null && !cookie.isEmpty()) connection.setRequestProperty("Authorization", cookie);
        if (!path.startsWith("/security-app/release") && !path.startsWith("/auth/"))
            connection.setRequestProperty("X-Security-App-Version", String.valueOf(BuildConfig.VERSION_CODE));
        try {
            int status = connection.getResponseCode();
            InputStream stream = status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream();
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            if (stream != null) { byte[] buffer = new byte[8192]; int count; while ((count = stream.read(buffer)) != -1) { if (bytes.size() + count > 1048576) throw new Failure(502, "Respuesta del servidor demasiado grande."); bytes.write(buffer, 0, count); } }
            String text = stream == null ? "{}" : bytes.toString("UTF-8");
            if (stream != null) stream.close();
            JSONObject json;
            try { json = new JSONObject(text); } catch (Exception e) { throw new Failure(status, "El servidor no tiene la API de la app disponible."); }
            if (status != 200) throw new Failure(status, json.optString("error", "No se pudo consultar el servidor."));
            return json;
        } finally { connection.disconnect(); }
    }
    static android.content.SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("security-monitor", Context.MODE_PRIVATE);
    }
    private static SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore"); store.load(null);
        if (!store.containsAlias("security-session")) {
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder("security-session", KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
            generator.generateKey();
        }
        return (SecretKey) store.getKey("security-session", null);
    }
    static void saveSession(Context context, String cookie, long userId) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding"); cipher.init(Cipher.ENCRYPT_MODE, key());
        String encrypted = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + ":" +
            Base64.encodeToString(cipher.doFinal(cookie.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
        prefs(context).edit().putString("session", encrypted).putLong("user", userId).apply();
    }
    static String session(Context context) {
        try {
            String[] parts = prefs(context).getString("session", "").split(":");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
            return new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
        } catch (Exception e) { return ""; }
    }
    static void clearSession(Context context) { prefs(context).edit().remove("session").remove("user").putBoolean("monitor", false).apply(); }
}
