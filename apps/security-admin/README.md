# Asiste Seguridad Android · Supabase

Versión preparada: **1.0.9**, código **10**, Android 8+. El panel completo está incluido en el APK. La API se ejecuta en **Supabase Edge Functions**, los registros siguen en Postgres y los APK/versiones se guardan en Supabase Storage. La aplicación ya no carga la página de Netlify. El sitio web existente conserva su funcionamiento.

## Estado de esta entrega

La función `security-admin` está publicada en el proyecto `bd-app`, y la versión **1.0.9/código 10** está activa como mínimo obligatorio en Storage. El APK firmado está en `artifacts/security-admin/Asiste-Seguridad-1.0.9.apk`.

Descarga inicial desde el celular: https://xtnihjzqnxozbotymoma.supabase.co/functions/v1/security-admin/security-app/download

Se verificaron acceso, paneles, matriz, filtros, Excel, bloqueo de sesiones anónimas, hash del APK y rechazo de versiones anteriores en la API publicada. Falta comprobar sonido, vibración y el instalador de actualizaciones en un celular real. No se requiere una sesión ni un despliegue en Netlify para usar esta aplicación.

## Diseño y acceso a la web

La versión 1.0.9 presenta cabecera azul, pantalla de acceso, cuenta de usuario, filtros adaptables y botones **Abrir página web** en la cabecera, el pie y el menú nativo. Los botones abren exclusivamente `https://mi-tienda-97b4fc.netlify.app/` en el navegador externo; el panel de la app continúa consultando Supabase.

## Monitoreo sin Firebase

La app exige habilitar las notificaciones generales y el canal de alertas antes de entrar al panel. Si Android deniega el permiso, ofrece abrir Ajustes; nunca cambia el permiso por su cuenta. Al iniciar sesión con `administradorseguridad`, el monitoreo se activa automáticamente mientras la app está abierta. Un servicio visible y detenible revisa los registros cada 20 segundos. Cada aviso identifica tipo, tienda, área, fecha en Lima, autor y descripción. Con la app abierta aparece un cartel; al minimizarla, Android muestra una notificación con sonido/vibración según los permisos y ajustes del celular.

La primera activación toma una posición inicial para no anunciar observaciones antiguas como nuevas. Se conserva un cursor y hasta 50 avisos recientes por usuario. Al reconectar se continúa desde la posición guardada; se utiliza el ID de inserción y no la fecha editable del formulario para reconocer registros nuevos. El botón Ver observaciones selecciona su tienda, fecha y tipo en el panel.

No equivale a push: necesita monitoreo activo, Internet y sesión vigente. Al reiniciar y desbloquear el celular, o tras actualizar el APK, BootReceiver intenta reanudar el monitoreo si existe una sesión vigente y las notificaciones están habilitadas. Si la sesión fue revocada, solicita iniciar sesión; si el sistema restringe el servicio, pide abrir la app. Después de forzar la detención debes abrir la app manualmente. El ahorro de batería/los fabricantes pueden retrasar consultas. La app no incluye un botón para detener avisos. Android conserva sus controles del sistema para gestionar notificaciones y detener servicios. No se fuerza No molestar ni el volumen.

## Autenticación y permisos

La función utiliza las cuentas existentes de `usuarios` y compara el hash bcrypt en el servidor. Sólo acepta el rol `administrador_seguridad` activo con permiso de `seguridad-central`. No crea cuentas paralelas de Supabase Auth ni cambia contraseñas. Emite JWT exclusivos de la app, sin vencimiento por tiempo, audiencia/emisor y algoritmo fijo. Cada lectura revalida el rol, estado, permisos y revisión de credenciales en la base. Tokens de la página web no sirven para esta API.

El JWT se guarda cifrado con Android Keystore y sólo se comparte con el panel local incluido en el APK. Las claves de servidor nunca entran al APK. La propia función valida las sesiones; `verify_jwt=false` afecta únicamente la comprobación del gateway de esta función, no elimina su autenticación. El endpoint de versión es público para permitir comprobar actualizaciones antes de entrar. Hay limitación básica de intentos por instancia; no es un limitador distribuido.

## Publicar la API en Supabase

Requiere una cuenta o token de despliegue con permiso `edge_functions_write` sobre el proyecto `xtnihjzqnxozbotymoma`. La clave que permite consultar datos no sustituye un token de gestión.

1. Inicia sesión localmente con `npx supabase login` o reconecta el conector Supabase con la cuenta que administra este proyecto. No pegues tokens privados en el chat ni en el código.
2. Desde la raíz, ejecuta `npm run security:edge:deploy`. Ese comando primero genera `runtime.js` con los módulos compartidos y después despliega únicamente `security-admin` (sin borrar otras funciones).
3. La función utiliza `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` del servidor; no necesita la configuración de Netlify. La clave para firmar sesiones se deriva dentro del servidor y nunca se entrega al cliente.
4. Comprueba `/functions/v1/security-admin/security-app/release?version_code=10`, inicio de sesión, todas las pestañas, matriz, filtros y descarga Excel en el endpoint publicado antes de activar una actualización obligatoria.

## Compilar y distribuir el APK

Requiere JDK 17/21, SDK Android 35 y Build Tools 35.0.0. Configura `JAVA_HOME`, `ANDROID_SDK_ROOT` y `apps/security-admin/local.properties` (`sdk.dir=...`). El wrapper fija Gradle 8.11.1 y AGP 8.9.2.

La firma original se conserva fuera del repositorio; `signing.properties` es local y está ignorado. Conserva un respaldo seguro del keystore y sus claves: cambiar de firma impide actualizar instalaciones existentes. No subas esas claves ni `.env` a Git.

```powershell
npm run android:build
node --env-file=.env scripts/publish-security-app.mjs --apk artifacts/security-admin/Asiste-Seguridad-1.0.9.apk --notes "Panel y API de Seguridad en Supabase"
```

La compilación empaqueta primero el panel web dentro del APK y ejecuta Android Lint. Para futuras versiones incrementa `version_code` y `version_name` en `version.json`, compila con la misma firma, prueba y publica.

Storage utiliza el bucket privado `security-app`: `android/<código>/seguridad.apk`, su historial `release.json` y `android/current.json`. Los APK no se sobrescriben. Se comprueban paquete, firma, tamaño, hash y copia descargada antes de cambiar la versión mínima. El mínimo obligatorio se cambia **al final**, cuando el nuevo APK está disponible.

La app comprueba versiones al abrirse, al volver a primer plano y cada minuto mientras está abierta. El servidor rechaza lecturas de versiones obsoletas con HTTP 426. Para actualizar, verifica SHA-256, tamaño, paquete, código superior y misma firma; después Android solicita permiso y confirmación de instalación. No instala silenciosamente. Cancelar no desbloquea una versión obsoleta.

## Prueba en un celular

La compilación y los tests no sustituyen verificar en hardware: alerta y requerimiento de una tienda de pruebas, cartel, notificación con la app minimizada, pantalla apagada, ahorro de batería, reconexión, sesión vencida, revocación de permisos, Excel, detener monitoreo y actualización con la misma firma. No hay celular conectado durante esta preparación.

La versión 1.0.9 corrige el empaquetado CSS de las fuentes externas con PostCSS, incluye una prueba del caso de URLs con punto y coma, y añade un menú lateral adaptable como en la web. Se revisó la vista de 390 píxeles con datos de prueba.

La versión 1.0.9 utiliza el favicon original de la página como icono de Android y logo del panel. El icono de estado de notificaciones mantiene su silueta monocroma para Android.

Versión 1.0.9: matriz de tráfico con fondo blanco y tonos azules, sin el tema negro/dorado. Mantiene filtros, totales y desplazamiento lateral.

Versión 1.0.9: arranque después de BOOT_COMPLETED y MY_PACKAGE_REPLACED mediante un receptor no exportado. No abre pantallas desde segundo plano ni intenta eludir una detención forzada. El reinicio efectivo requiere prueba en un celular real.
