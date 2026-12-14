package pe.almacenremates.seguridad;

import android.Manifest;
import android.annotation.SuppressLint;
import android.graphics.Typeface;
import android.app.*;
import android.content.*;
import android.content.pm.*;
import android.graphics.Color;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.util.Base64;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import org.json.*;
import java.io.*;
import java.net.URL;
import java.net.HttpURLConnection;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;

public class MainActivity extends Activity {
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Handler ui = new Handler(Looper.getMainLooper());
    private WebView web;
    private FrameLayout content;
    private ScrollView gate;
    private Button monitor;
    private JSONObject release;
    private boolean versionReady, versionBusy, downloading, active, sessionBusy, dialogOpen;
    private final ArrayDeque<JSONObject> pendingEvents = new ArrayDeque<>();
    private final Set<String> queued = new HashSet<>();
    private byte[] exportBytes;
    private long lastVersionCheck;
    private boolean notificationGate;

    private final BroadcastReceiver events = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (intent.hasExtra("event")) enqueue(intent.getStringExtra("event"));
            if (intent.hasExtra("status")) {
                if (intent.getIntExtra("status", 0) == 426) verifyVersion();
                else syncSession(false);
            }
            updateMonitorLabel();
        }
    };
    private final Runnable periodic = new Runnable() {
        public void run() { if (active) { verifyVersion(); syncSession(false); ui.postDelayed(this, 60000); } }
    };

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(23, 63, 134));
        LinearLayout root = new LinearLayout(this); root.setOrientation(LinearLayout.VERTICAL); root.setBackgroundColor(Color.WHITE);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(), insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom()); return insets.consumeSystemWindowInsets();
        });
        LinearLayout toolbar = new LinearLayout(this); toolbar.setGravity(Gravity.CENTER_VERTICAL); toolbar.setPadding(dp(14), dp(6), dp(10), dp(6)); toolbar.setBackgroundColor(Color.rgb(16,27,43));
        TextView name = new TextView(this); name.setText(getString(R.string.app_identity, BuildConfig.VERSION_NAME)); name.setTextColor(Color.WHITE); name.setTextSize(14); name.setTypeface(null, Typeface.BOLD);
        toolbar.addView(name, new LinearLayout.LayoutParams(0, -2, 1));
        monitor = new Button(this); monitor.setTextSize(11); monitor.setTextColor(Color.WHITE); monitor.setBackgroundTintList(android.content.res.ColorStateList.valueOf(Color.rgb(38,85,143))); monitor.setVisibility(View.GONE); toolbar.addView(monitor);
        Button options = new Button(this); options.setText("⋮"); options.setTextColor(Color.WHITE); options.setBackgroundTintList(android.content.res.ColorStateList.valueOf(Color.rgb(16,27,43))); options.setContentDescription("Opciones de la aplicación"); options.setOnClickListener(this::options); toolbar.addView(options, new LinearLayout.LayoutParams(dp(44), -2));
        content = new FrameLayout(this); root.addView(content, new LinearLayout.LayoutParams(-1, 0, 1)); setContentView(root);
        web = new WebView(this); web.setVisibility(View.GONE); content.addView(web, new FrameLayout.LayoutParams(-1,-1));
        configureWebSettings();
        web.getSettings().setAllowFileAccess(false); web.getSettings().setAllowContentAccess(false);
        web.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.getSettings().setUserAgentString(web.getSettings().getUserAgentString() + " AsisteSecurity/" + BuildConfig.VERSION_CODE);
        CookieManager.getInstance().setAcceptCookie(true); CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.addJavascriptInterface(new Bridge(), "AsisteSecurity");
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (!trusted(request.getUrl())) return null;
                String path = request.getUrl().getPath();
                if (path == null || path.equals("/")) path = "/index.html";
                if (path.contains("..") || path.contains("\\")) return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", null, null);
                try {
                    String mime = java.net.URLConnection.guessContentTypeFromName(path);
                    if (path.endsWith(".js")) mime = "application/javascript";
                    if (path.endsWith(".css")) mime = "text/css";
                    if (path.endsWith(".svg")) mime = "image/svg+xml";
                    return new WebResourceResponse(mime == null ? "application/octet-stream" : mime, "UTF-8", getAssets().open("web" + path));
                } catch (Exception error) { return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, null); }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !trusted(request.getUrl());
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (!trusted(Uri.parse(url))) return;
                CookieManager.getInstance().flush(); syncSession(false);
                // The website downloads reports as blob URLs. Copy only the requested
                // blob into Android's document picker, rather than enabling file access.
                web.evaluateJavascript("if(!window.__asisteDownloads){window.__asisteDownloads=true;document.addEventListener('click',async e=>{const a=e.target.closest?.('a[download]');if(a&&a.href.startsWith('blob:')){e.preventDefault();try{const b=await(await fetch(a.href)).blob();if(b.size>8388608)throw Error();const r=new FileReader();r.onload=()=>AsisteSecurity.saveDownload(String(r.result).split(',')[1],a.download,b.type);r.readAsDataURL(b)}catch{alert('No se pudo preparar la descarga.')}}},true)}", null);
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showGate("Sin conexión", "Comprueba tu conexión para abrir el panel.", "Reintentar", () -> { if(versionReady) { hideGate(); web.reload(); } else verifyVersion(); });
            }
        });
        web.setDownloadListener((url, agent, disposition, mime, length) -> {
            if (url.startsWith("blob:")) return;
            if (trusted(Uri.parse(url))) Toast.makeText(this, "Abre el reporte y usa Descargar para guardarlo.", Toast.LENGTH_LONG).show();
        });
        MonitorService.channels(this); updateMonitorLabel();
        showGate("Verificando versión", "Comprobando si esta aplicación puede continuar…", null, null);
        verifyVersion(); handleIntent(getIntent());
    }

    // The existing React panel requires JavaScript. Navigation is restricted to
    // our HTTPS origin; local file/content access and mixed content are disabled.
    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebSettings() { web.getSettings().setJavaScriptEnabled(true); web.getSettings().setDomStorageEnabled(true); web.getSettings().setCacheMode(WebSettings.LOAD_NO_CACHE); }
    private int dp(int value) { return (int)(value * getResources().getDisplayMetrics().density); }
    private boolean trusted(Uri uri) { return "https".equals(uri.getScheme()) && Uri.parse(BuildConfig.SITE_URL).getHost().equals(uri.getHost()) && (uri.getPort() == -1 || uri.getPort() == 443); }

    @Override public void onResume() {
        super.onResume(); active = true;
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(events, new IntentFilter(MonitorService.EVENT), Context.RECEIVER_NOT_EXPORTED);
        else registerLegacyReceiver();
        if (versionReady) ensureNotifications();
        ui.removeCallbacks(periodic); ui.post(periodic);
        String error = Api.prefs(this).getString("install-error", "");
        if (!error.isEmpty()) { Api.prefs(this).edit().remove("install-error").apply(); Toast.makeText(this, error, Toast.LENGTH_LONG).show(); }
        loadInbox();
    }
    // On Android 8-12 the receiver is protected by our signature-only permission.
    @SuppressLint("UnspecifiedRegisterReceiverFlag")
    private void registerLegacyReceiver() {
        registerReceiver(events, new IntentFilter(MonitorService.EVENT), getPackageName()+".permission.INTERNAL_EVENTS", null);
    }
    @Override public void onPause() { active = false; ui.removeCallbacks(periodic); unregisterReceiver(events); super.onPause(); }
    @Override public void onDestroy() { ui.removeCallbacksAndMessages(null); io.shutdownNow(); web.removeJavascriptInterface("AsisteSecurity"); web.destroy(); super.onDestroy(); }
    @Override public void onNewIntent(Intent intent) { super.onNewIntent(intent); setIntent(intent); handleIntent(intent); }
    private void handleIntent(Intent intent) {
        if(intent == null || !intent.hasExtra("event")) return;
        try {
            String id = new JSONObject(intent.getStringExtra("event")).getString("id");
            long user = Api.prefs(this).getLong("user",0);
            JSONArray inbox = new JSONArray(Api.prefs(this).getString("inbox-"+user,"[]"));
            for(int i=0;i<inbox.length();i++) if(id.equals(inbox.getJSONObject(i).getString("id"))) { enqueue(inbox.getJSONObject(i).toString()); break; }
        } catch(Exception ignored) {}
    }
    @Override public void onBackPressed() { if (versionReady && gate == null && web.canGoBack()) web.goBack(); else moveTaskToBack(true); }

    private void showGate(String title, String message, String action, Runnable callback) {
        if (isFinishing() || isDestroyed()) return;
        notificationGate = false;
        if (gate != null) content.removeView(gate);
        web.setVisibility(View.GONE);
        gate = new ScrollView(this); gate.setFillViewport(true); gate.setBackgroundColor(Color.rgb(238,244,250));
        LinearLayout body = new LinearLayout(this); body.setOrientation(LinearLayout.VERTICAL); body.setGravity(Gravity.CENTER); body.setPadding(dp(28),dp(30),dp(28),dp(30));
        gate.addView(body, new ScrollView.LayoutParams(-1,-2));
        ImageView shield = new ImageView(this); shield.setImageResource(R.drawable.app_logo); body.addView(shield,new LinearLayout.LayoutParams(dp(60),dp(60)));
        TextView heading = new TextView(this); heading.setText(title); heading.setTextSize(25); heading.setTypeface(null,Typeface.BOLD); heading.setTextColor(Color.rgb(23,63,134)); heading.setPadding(0,dp(22),0,0); body.addView(heading);
        TextView detail = new TextView(this); detail.setText(message); detail.setTextSize(15); detail.setTextColor(Color.rgb(79,103,128)); detail.setLineSpacing(dp(4),1); detail.setPadding(0,dp(16),0,dp(22)); body.addView(detail);
        if (action != null) { Button button = new Button(this); button.setText(action); button.setTextColor(Color.WHITE); button.setBackgroundTintList(android.content.res.ColorStateList.valueOf(Color.rgb(37,91,145))); button.setOnClickListener(v -> callback.run()); body.addView(button,new LinearLayout.LayoutParams(-1,dp(54))); }
        content.addView(gate, new FrameLayout.LayoutParams(-1,-1));
    }
    private void hideGate() { if(gate != null) { content.removeView(gate); gate = null; } web.setVisibility(View.VISIBLE); }

    private void verifyVersion() {
        if (versionBusy || downloading || isDestroyed()) return; versionBusy = true;
        io.execute(() -> {
            try {
                JSONObject next = Api.get("/security-app/release?version_code=" + BuildConfig.VERSION_CODE, "");
                if (!BuildConfig.APPLICATION_ID.equals(next.getString("application_id"))) throw new Exception("La versión publicada corresponde a otra aplicación.");
                ui.post(() -> {
                    if (isDestroyed()) return;
                    versionBusy = false; release = next; lastVersionCheck = System.currentTimeMillis();
                    if (next.optBoolean("required")) {
                        versionReady = false; stopService(new Intent(this, MonitorService.class));
                        showGate("Actualización obligatoria", "Instalada: " + BuildConfig.VERSION_NAME + "\nNueva: " + next.optString("version_name") + "\n\n" + next.optString("notes", "Actualiza para continuar con el panel de Seguridad."), "Descargar e instalar", this::installUpdate);
                    } else {
                        boolean first = !versionReady; versionReady = true;
                        if (!ensureNotifications()) return;
                        if (first || web.getUrl() == null) { hideGate(); if(web.getUrl() == null) web.loadUrl(BuildConfig.SITE_URL); }
                        showNextEvent();
                    }
                });
            } catch(Exception error) {
                ui.post(() -> {
                    versionBusy = false; versionReady = false;
                    showGate("No se pudo verificar la versión", error.getMessage() + "\n\nSe necesita conexión para comprobar las actualizaciones.", "Reintentar", this::verifyVersion);
                });
            }
        });
    }

    private boolean notificationsEnabled() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        NotificationChannel channel = manager.getNotificationChannel(MonitorService.ALERT_CHANNEL);
        return (Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)
            && manager.areNotificationsEnabled() && channel != null && channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }
    private boolean ensureNotifications() {
        if (!versionReady) return false;
        if (notificationsEnabled()) {
            if (notificationGate) { hideGate(); notificationGate = false; }
            return true;
        }
        showGate("Activa las notificaciones", "Para utilizar Seguridad necesitas habilitar los avisos de alertas y requerimientos. Después de iniciar sesión se activará el monitoreo, visible en la barra de notificaciones. Android conserva el control del sonido, la vibración y los permisos.", "Habilitar notificaciones", () -> {
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED && !Api.prefs(this).getBoolean("notification-requested", false)) {
                Api.prefs(this).edit().putBoolean("notification-requested", true).apply();
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 10);
            } else openNotificationSettings();
        });
        notificationGate = true;
        return false;
    }
    private void openNotificationSettings() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        NotificationChannel channel = manager.getNotificationChannel(MonitorService.ALERT_CHANNEL);
        if (manager.areNotificationsEnabled() && channel != null && channel.getImportance() == NotificationManager.IMPORTANCE_NONE)
            startActivity(new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName()).putExtra(Settings.EXTRA_CHANNEL_ID,MonitorService.ALERT_CHANNEL));
        else startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName()));
    }
    private void openWebsite() {
        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://mi-tienda-97b4fc.netlify.app/"))); }
        catch (ActivityNotFoundException error) { Toast.makeText(this,"No se encontró un navegador para abrir la página.",Toast.LENGTH_LONG).show(); }
    }
    private void syncSession(boolean enableAfter) {
        if (sessionBusy || isDestroyed()) return;
        if (!versionReady) { if (enableAfter) verifyVersion(); return; }
        if (!ensureNotifications()) return;
        sessionBusy = true;
        String cookie = Api.session(this);
        io.execute(() -> {
            try {
                JSONObject account = Api.get("/auth/me", cookie).getJSONObject("user");
                if (!"administrador_seguridad".equals(account.getString("rol"))) {
                    ui.post(() -> showGate("Cuenta no compatible", "Esta aplicación es para el administrador de Seguridad. Inicia sesión con esa cuenta.", "Cambiar cuenta", () -> {
                        hideGate(); web.evaluateJavascript("AsisteSecurity.clearSession();location.reload()", null);
                    }));
                    throw new Api.Failure(403, "Inicia sesión con el administrador de Seguridad.");
                }
                long id = account.getLong("id"); long previous = Api.prefs(this).getLong("user", 0);
                if (previous != 0 && previous != id) { stopService(new Intent(this, MonitorService.class)); Api.clearSession(this); }
                Api.saveSession(this, cookie, id);
                ui.post(() -> { sessionBusy = false; updateMonitorLabel(); loadInbox(); if (!Api.prefs(this).getBoolean("monitor",false)) startMonitor(); });
            } catch (Exception error) {
                ui.post(() -> {
                    sessionBusy = false;
                    if (error instanceof Api.Failure && (((Api.Failure)error).status == 401 || ((Api.Failure)error).status == 403)) {
                        stopService(new Intent(this, MonitorService.class)); Api.clearSession(this); getSystemService(NotificationManager.class).cancelAll();
                        pendingEvents.clear(); queued.clear(); updateMonitorLabel(); web.evaluateJavascript("window.dispatchEvent(new Event('security-session-ended'))", null);
                    }
                    if (enableAfter) Toast.makeText(this, error.getMessage(), Toast.LENGTH_LONG).show();
                });
            }
        });
    }
    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if(request == 10) { ensureNotifications(); verifyVersion(); }
    }
    private void startMonitor() {
        if (!active || !versionReady || Api.session(this).isEmpty() || !ensureNotifications()) return;
        if (!getSystemService(NotificationManager.class).areNotificationsEnabled()) {
            Toast.makeText(this,"Las notificaciones están desactivadas. Habilítalas en Opciones.",Toast.LENGTH_LONG).show(); return;
        }
        Api.prefs(this).edit().putBoolean("monitor",true).apply();
        try { startForegroundService(new Intent(this,MonitorService.class)); }
        catch(Exception e) { Api.prefs(this).edit().putBoolean("monitor",false).apply(); Toast.makeText(this,"No se pudo iniciar el monitoreo. Abre la app e inténtalo nuevamente.",Toast.LENGTH_LONG).show(); }
        updateMonitorLabel();
    }
    private void updateMonitorLabel() { monitor.setText(Api.prefs(this).getBoolean("monitor",false) ? "Detener avisos" : "Activar avisos"); }

    private void options(View anchor) {
        PopupMenu menu = new PopupMenu(this,anchor);
        for(String item:new String[]{"Abrir página web", "Avisos recientes", "Sonido y vibración", "Uso de batería", "Buscar actualización", "Acerca de"}) menu.getMenu().add(item);
        menu.setOnMenuItemClickListener(item -> {
            switch(item.getTitle().toString()) {
                case "Abrir página web": openWebsite(); break;
                case "Avisos recientes": showHistory(); break;
                case "Sonido y vibración": startActivity(new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName()).putExtra(Settings.EXTRA_CHANNEL_ID,MonitorService.ALERT_CHANNEL)); break;
                case "Uso de batería": startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName()))); break;
                case "Buscar actualización": verifyVersion(); Toast.makeText(this,"Buscando actualización…",Toast.LENGTH_SHORT).show(); break;
                default: new AlertDialog.Builder(this).setTitle("Asiste Seguridad " + BuildConfig.VERSION_NAME).setMessage("Datos y versiones en Supabase. Sin Firebase.\n\nLas notificaciones son necesarias para acceder. El monitoreo se activa al iniciar sesión. El monitoreo intenta reanudarse al encender el celular y desbloquearlo, si la sesión sigue vigente. Si fuerzas la detención, debes volver a abrir la app. Android puede demorar los avisos por ahorro de batería. La app necesita conexión y una sesión vigente.").setPositiveButton("Entendido",null).show();
            } return true;
        }); menu.show();
    }
    private void loadInbox() {
        long user = Api.prefs(this).getLong("user",0); if(user == 0)return;
        try {
            JSONArray inbox = new JSONArray(Api.prefs(this).getString("inbox-"+user,"[]"));
            long acknowledged = Api.prefs(this).getLong("ack-"+user,0);
            for(int i=0;i<inbox.length();i++) if(inbox.getJSONObject(i).getLong("id")>acknowledged) enqueue(inbox.getJSONObject(i).toString());
        } catch(Exception ignored) {}
    }
    private void enqueue(String raw) {
        try { JSONObject event=new JSONObject(raw); if(queued.add(event.getString("id"))) pendingEvents.add(event); showNextEvent(); } catch(Exception ignored) {}
    }
    private void showNextEvent() {
        if(!active || !versionReady || !notificationsEnabled() || dialogOpen || pendingEvents.isEmpty() || Api.prefs(this).getLong("user",0)==0)return;
        JSONObject event=pendingEvents.remove(); dialogOpen=true;
        new AlertDialog.Builder(this).setTitle(event.optString("type_label")+" · "+event.optString("store"))
            .setMessage(eventText(event)).setCancelable(false)
            .setNeutralButton("Ver observaciones",(d,w)->{ web.evaluateJavascript("window.dispatchEvent(new CustomEvent('security-observation-open',{detail:"+event.toString()+"}))",null); acknowledge(event); })
            .setPositiveButton("Entendido",(d,w)->acknowledge(event)).show();
    }
    private String eventText(JSONObject event) {
        String date=event.optString("occurred_at");
        try { date=java.time.OffsetDateTime.parse(date).atZoneSameInstant(java.time.ZoneId.of("America/Lima")).format(java.time.format.DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm"))+" (Lima)"; }catch(Exception ignored){}
        return "Tienda: "+event.optString("store")+"\nÁrea: "+event.optString("area")+"\nFecha del registro: "+date+"\nRegistrado por: "+event.optString("author")+"\n\n"+event.optString("description");
    }
    private void acknowledge(JSONObject event) {
        long user=Api.prefs(this).getLong("user",0);
        Api.prefs(this).edit().putLong("ack-"+user,Math.max(Api.prefs(this).getLong("ack-"+user,0),event.optLong("id"))).apply();
        dialogOpen=false;showNextEvent();
    }
    private void showHistory() {
        if(Api.prefs(this).getLong("user",0)==0){Toast.makeText(this,"Inicia sesión para ver tus avisos.",Toast.LENGTH_SHORT).show();return;}
        try {
            JSONArray list=new JSONArray(Api.prefs(this).getString("inbox-"+Api.prefs(this).getLong("user",0),"[]"));
            String[] labels=new String[list.length()];for(int i=0;i<labels.length;i++){JSONObject e=list.getJSONObject(labels.length-1-i);labels[i]=e.optString("type_label")+" · "+e.optString("store");}
            if(labels.length==0){Toast.makeText(this,"Aún no has recibido avisos nuevos.",Toast.LENGTH_LONG).show();return;}
            new AlertDialog.Builder(this).setTitle("Últimos avisos recibidos").setItems(labels,(d,index)->{try{JSONObject e=list.getJSONObject(list.length()-1-index);new AlertDialog.Builder(this).setTitle(labels[index]).setMessage(eventText(e)).setPositiveButton("Cerrar",null).show();}catch(Exception ignored){}}).setNegativeButton("Cerrar",null).show();
        }catch(Exception ignored){}
    }

    private void installUpdate() {
        if(release==null || downloading)return;
        if(System.currentTimeMillis()-lastVersionCheck>300000){verifyVersion();return;}
        if(!getPackageManager().canRequestPackageInstalls()) {
            new AlertDialog.Builder(this).setTitle("Permitir la actualización").setMessage("Android necesita que autorices instalar actualizaciones desde Asiste Seguridad. Luego regresa y pulsa Descargar e instalar.")
                .setPositiveButton("Abrir permiso",(d,w)->startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+getPackageName())))).setNegativeButton("Cancelar",null).show();return;
        }
        downloading=true;showGate("Descargando actualización","Verificando el archivo antes de instalar…",null,null);
        io.execute(()->{
            File apk=new File(getCacheDir(),"security-update.apk");
            try {
                URL url=new URL(release.getString("apk_url"));
                if(!"https".equals(url.getProtocol()))throw new IOException("Enlace de descarga no válido.");
                HttpURLConnection connection=(HttpURLConnection)url.openConnection();connection.setConnectTimeout(20000);connection.setReadTimeout(30000);connection.setInstanceFollowRedirects(false);
                long total=0;MessageDigest digest=MessageDigest.getInstance("SHA-256");
                try {
                    if(connection.getResponseCode()!=200)throw new IOException("No se pudo descargar el APK. Reintenta para renovar el enlace.");
                    try(InputStream input=connection.getInputStream();FileOutputStream output=new FileOutputStream(apk)) {
                        byte[] buffer=new byte[32768];int read;while((read=input.read(buffer))!=-1){total+=read;if(total>41943040)throw new IOException("El archivo excede el tamaño permitido.");digest.update(buffer,0,read);output.write(buffer,0,read);}
                    }
                }finally{connection.disconnect();}
                StringBuilder sha=new StringBuilder();for(byte b:digest.digest())sha.append(String.format(Locale.ROOT,"%02x",b&255));
                if(total!=release.getLong("size_bytes") || !sha.toString().equals(release.getString("sha256")))throw new IOException("El archivo no coincide con la versión publicada. No se instalará.");
                verifyApk(apk,release.getInt("version_code"));
                ui.post(()->{downloading=false;showGate("Actualización verificada","Confirma la instalación en la pantalla de Android.","Volver a instalar",this::installUpdate);commitInstall(apk);});
            }catch(Exception error){apk.delete();ui.post(()->{downloading=false;showGate("No se pudo actualizar",error.getMessage(),"Reintentar",this::verifyVersion);});}
        });
    }
    private void verifyApk(File file,int version) throws Exception {
        PackageManager pm=getPackageManager(); int flags=Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES;
        PackageInfo next=pm.getPackageArchiveInfo(file.getAbsolutePath(),flags), current=pm.getPackageInfo(getPackageName(),flags);
        if(next==null || !getPackageName().equals(next.packageName) || next.versionCode!=version || next.versionCode<=BuildConfig.VERSION_CODE)throw new IOException("El APK no es una actualización válida de esta app.");
        Signature[] oldSigns=Build.VERSION.SDK_INT>=28?current.signingInfo.getApkContentsSigners():current.signatures;
        Signature[] newSigns=Build.VERSION.SDK_INT>=28?next.signingInfo.getApkContentsSigners():next.signatures;
        if(!Arrays.equals(oldSigns,newSigns))throw new IOException("La firma del APK no coincide con la app instalada.");
    }
    private void commitInstall(File file) {
        io.execute(()->{
            try {
                PackageInstaller installer=getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams params=new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);params.setAppPackageName(getPackageName());params.setSize(file.length());
                if(Build.VERSION.SDK_INT>=31)params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED);
                int id=installer.createSession(params);
                try(PackageInstaller.Session session=installer.openSession(id);InputStream input=new FileInputStream(file);OutputStream output=session.openWrite("base.apk",0,file.length())) {
                    byte[] buffer=new byte[32768];int read;while((read=input.read(buffer))!=-1)output.write(buffer,0,read);session.fsync(output);output.close();
                    Intent callback=new Intent(this,InstallReceiver.class).setAction(getPackageName()+".INSTALL_RESULT");
                    PendingIntent pending=PendingIntent.getBroadcast(this,id,callback,PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT>=31?PendingIntent.FLAG_MUTABLE:0));
                    session.commit(pending.getIntentSender());
                }
            }catch(Exception error){ui.post(()->showGate("Instalación pendiente",error.getMessage(),"Reintentar",this::verifyVersion));}
        });
    }

    private class Bridge {
        @JavascriptInterface public void openOptions() { ui.post(() -> options(web)); }
        @JavascriptInterface public void openWebsite(){ui.post(()->MainActivity.this.openWebsite());}
        @JavascriptInterface public String apiBase(){return BuildConfig.API_URL;}
        @JavascriptInterface public String accessToken(){return Api.session(MainActivity.this);}
        @JavascriptInterface public boolean saveToken(String token, long userId){
            if(token == null || token.length()>8192 || !token.matches("[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+") || userId<1)return false;
            try{Api.saveSession(MainActivity.this,"Bearer "+token,userId);return true;}catch(Exception error){return false;}
        }
        @JavascriptInterface public void clearSession(){
            Api.clearSession(MainActivity.this);stopService(new Intent(MainActivity.this,MonitorService.class));getSystemService(NotificationManager.class).cancelAll();
            ui.post(()->{pendingEvents.clear();queued.clear();updateMonitorLabel();});
        }
        @JavascriptInterface public int versionCode(){return BuildConfig.VERSION_CODE;}
        @JavascriptInterface public void checkVersion(){ui.post(()->verifyVersion());}
        @JavascriptInterface public void sessionChanged(){ui.post(()->{if(web.getUrl()!=null && trusted(Uri.parse(web.getUrl())))syncSession(false);});}
        @JavascriptInterface public void saveDownload(String base64,String name,String mime){
            ui.post(()->{
                if(web.getUrl()==null || !trusted(Uri.parse(web.getUrl())) || !versionReady || base64.length()>12000000)return;
                try {exportBytes=Base64.decode(base64,Base64.DEFAULT);if(exportBytes.length>8388608)return;
                    Intent create=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime.isEmpty()?"application/octet-stream":mime).putExtra(Intent.EXTRA_TITLE,name.replaceAll("[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ._ -]","_"));startActivityForResult(create,20);
                }catch(Exception error){Toast.makeText(MainActivity.this,"No se pudo guardar el reporte.",Toast.LENGTH_LONG).show();}
            });
        }
    }
    @Override public void onActivityResult(int request,int result,Intent data){super.onActivityResult(request,result,data);if(request==20){byte[] bytes=exportBytes;exportBytes=null;if(result==RESULT_OK&&data!=null&&bytes!=null){Uri uri=data.getData();io.execute(()->{try(OutputStream output=getContentResolver().openOutputStream(uri)){output.write(bytes);ui.post(()->Toast.makeText(this,"Reporte guardado",Toast.LENGTH_SHORT).show());}catch(Exception error){ui.post(()->Toast.makeText(this,"No se pudo guardar el reporte.",Toast.LENGTH_LONG).show());}});}}}
}
