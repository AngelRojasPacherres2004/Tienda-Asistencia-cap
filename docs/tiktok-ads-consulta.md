# TikTok Ads: campañas y gastos en Seguidores

La sección de TikTok muestra primero los datos del perfil, después campañas, grupos y anuncios publicitarios, y luego los videos públicos.

## Alternativa por carga de reportes

La fuente predeterminada «Carga de reportes» funciona sin autorización publicitaria API. En Ads Manager se eligen cuenta y período, nivel Anuncio y «Más → Exportar datos». Se carga XLSX o CSV UTF-8 con ID, Nombre, Gasto y Moneda. Se confirma el ID de cuenta, período, nivel y formato numérico antes de guardar. La exportación XLSX oficial usa punto decimal aunque los encabezados estén en español.

La vista previa valida hasta 5,000 filas, excluye el total del reporte y rechaza IDs repetidos (desgloses), monedas mezcladas, fechas inválidas e importes ausentes. Conserva identificadores largos como texto. No ejecuta fórmulas del Excel.

Se guarda únicamente el reporte normalizado en el bucket privado `marketing-tiktok-ads-reports`, accesible por el servidor después de comprobar rol Marketing y sección Seguidores. No se guarda el Excel original. Hay un objeto de datos y otro de índice por cuenta, nivel y período; reimportar la misma combinación reemplaza ambos, sin generar copias adicionales. Un checksum impide mostrar lecturas inconsistentes durante una actualización. La lista muestra los últimos 30 reportes.

La tabla muestra 20 filas por página. Los totales corresponden a todos los registros filtrados del reporte seleccionado, nunca a una suma de reportes o niveles. Los estados son los del archivo al exportar; conserva las etiquetas Activo, En pausa, Finalizado y No publicado. El archivo agregado no permite consultar una parte arbitraria de su período.

El reporte puede no incluir enlaces o miniaturas de videos. Se acepta una columna `URL del video` o enlaces añadidos durante la revisión, limitados a URLs públicas HTTPS de videos de TikTok. No se utiliza el ID del anuncio como ID del video ni se asocian publicaciones por parecido del nombre. La vista detalla esta ausencia si no hay un enlace confirmado.

Desde «Ver detalle» también se puede elegir un video público de la cuenta conectada o pegar su enlace. La selección muestra una vista previa y exige confirmar que corresponde exactamente al anuncio antes de guardarla. TikTok puede restringir la reproducción integrada; permanece disponible el enlace para abrir el video en TikTok.

La asociación se guarda de forma privada por cuenta publicitaria e ID del anuncio en `video-links/<cuenta>/<anuncio>.json`. Se conserva al reimportar el anuncio y en otros períodos de la misma cuenta, sin modificar gastos ni métricas del reporte. Solo se consultan las asociaciones de los anuncios de la página visible.

Los reportes importados no actualizan seguidores ni sustituyen la conexión orgánica de TikTok. La API publicitaria sigue disponible como fuente independiente para cuando se apruebe su acceso.

La conexión de Display API que consulta seguidores y videos **no autoriza TikTok Ads**. Se necesita una aplicación de TikTok API for Business aprobada y autorización de lectura sobre las cuentas publicitarias. No se utiliza el token de Events API, cookies del navegador ni el token del perfil como sustitutos.

## Configuración privada del servidor

Configurar `TIKTOK_ADS_ACCESS_TOKEN` y `TIKTOK_ADS_ADVERTISER_ID`. Para varias cuentas, usar `TIKTOK_ADS_ADVERTISER_IDS` con IDs separados por comas. El token debe tener acceso a las cuentas configuradas. Estos valores nunca llevan prefijo `VITE_`, no se guardan en Git y no se devuelven al navegador.

Localmente se leen de `.env.tiktok-ads.local`. En el servidor publicado se usan variables privadas del entorno de despliegue. Ninguna migración ni cambio de campañas es necesario para leer los informes.

## Qué muestra

- Cuenta y moneda propia, sin sumar cuentas de monedas distintas.
- Fechas inclusivas, según la zona horaria de la cuenta publicitaria.
- Estado de configuración: activa = `ENABLE`; inactiva = `DISABLE`, `FROZEN` o `DELETE`; desconocido no se convierte en inactivo. El estado de entrega se presenta por separado. Un anuncio habilitado puede no estar difundiendo por otras restricciones.
- Estado actual, aunque el gasto corresponda a un período histórico.
- Gasto real y presupuesto configurado en columnas distintas. Los importes no se dividen entre 100.
- Campañas, grupos y anuncios se consultan por separado, sin sumar niveles y duplicar la inversión.
- Hasta 20 registros por página; el filtro de estado se aplica antes de paginar. Las tarjetas indican expresamente el subtotal de la página.
- CTR = clics / impresiones × 100; CPC = gasto / clics; CPM = gasto / impresiones × 1000; CPA = gasto / conversiones. Denominadores cero o datos ausentes muestran —.
- El alcance no se suma entre filas, porque puede repetir personas. Las conversiones son las atribuidas por TikTok y no representan automáticamente ventas del sistema de tiendas.

Los listados incluyen Ads Manager y Promote cuando la API y los permisos autorizados los devuelven. No se garantiza cobertura de campañas especializadas como GMV Max sin integrar su informe específico.

Si falta autorización, la sección muestra «Conexión publicitaria pendiente» y ninguna cifra ficticia. Si la API falla o devuelve resultados parciales, no se sustituyen por ceros ni se mantienen métricas del filtro anterior.

Toda la integración usa endpoints GET. No contiene operaciones para crear anuncios, cambiar presupuestos, activar campañas o realizar pagos.
