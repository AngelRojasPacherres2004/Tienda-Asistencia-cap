# Dashboard General · paquete portable completo

## Paquete del operador: publicar sin entrar a la página

En la PC original ejecuta `7_CREAR_PAQUETE_OPERADOR.bat`. El ZIP
`paquetes_portables/DashboardGeneral_Operador_v<VERSION>.zip` incluye código,
configuración privada `.env` y una carpeta `capa1` vacía, sin histórico.
No incluye los Excel antiguos ni Capa 2 (se reconstruye al publicar).
Al publicar se descarga el respaldo remoto en `capa1`; también puedes colocar
allí los cuatro Parquet del histórico, con los nombres indicados en
`capa1/LEEME_HISTORICO.txt`. Sin respaldo remoto ni los cuatro archivos locales,
la publicación se detiene.

En la PC nueva:

1. Extrae todo el ZIP en una carpeta local.
2. Ejecuta `1_INSTALAR_REQUISITOS.bat` una vez, con Internet.
3. Abre `6_CONVERTIR_EXCEL_PARQUET.bat`.
4. Selecciona cada Excel por separado en su campo: Ventas, Ingresos y
   Transferencias, acumulados desde el primer día del mes hasta el corte.
   El nombre del archivo es libre. Puedes seleccionar Stock en cualquier corte:
   debe ser el saldo real de esa fecha. Es obligatorio al cierre mensual.
5. Indica el corte y pulsa **Convertir y publicar**. Espera el mensaje de finalización.

En un corte diario puedes dejar Stock vacío. El publicador conserva la foto
de Stock de la versión publicada, incluidos sus gráficos, detalles y reportes
descargables, sin volver a registrar ni reemplazar ese corte. Su fecha sigue
visible como fecha de Stock anterior. Los otros tres reportes sí se actualizan.

No se adjuntan archivos en el portal. El programa valida y convierte los Excel,
sincroniza Capa 1 si hay un respaldo remoto más reciente, integra el período,
reconstruye Capa 2, respalda el histórico y publica el dashboard.
Requiere Internet, al menos 3 GB libres (puede necesitar más según el histórico)
y un corte posterior al publicado. Los Excel originales no se modifican.
Entrega el ZIP únicamente al operador autorizado porque contiene credenciales.

## Paquete completo (BAT 3)

1. Extrae todo el ZIP en una carpeta local. No ejecutes los BAT dentro del ZIP.
2. Ejecuta una vez `1_INSTALAR_REQUISITOS.bat`. El instalador usa Python 3.10–3.13 (prefiere 3.12) y Node.js LTS; intenta instalarlos con Windows Package Manager cuando falten. No requiere Visual C++ ni NMake.
3. Abre `0_ABRIR_PANEL.bat`.
4. Elige el período y su fecha en el calendario. Pulsa **Procesar** y, cuando termine sin errores, **Publicar web**.

El paquete ya lleva `.env`, Capa 1 y Capa 2 históricas. Por ello no se vuelven a cargar Excel de 2024–2026: en `Entrada\AAAAMM` se carga únicamente el acumulado del mes actual. Los archivos deben comenzar con `VENTA`, `INGRESO` y `TRANSFERENCIA`; se puede agregar `STOCK` con el saldo real de cualquier corte y es obligatorio al cierre mensual. El texto posterior del nombre es libre.

**Procesar** valida las fechas y genera el lote local. **Publicar web** integra ese lote al histórico, recompone Capa 2 y publica una versión atómica para todos los usuarios. Si otra PC ya publica, muestra el equipo y evita una segunda publicación. El corte debe ser posterior al publicado. Se registra PC, usuario de Windows, corte y respaldo de Capa 1 en Supabase.

Los datos de personal, tráfico, catálogo, tiendas, metas y merma no llevan Excel en este paquete: se consultan desde Supabase. Capa 1 contiene solo ventas, ingresos, transferencias y stock.

## Reportes RMS retirados

El BAT conserva la importacion de Ventas, Ingresos, Transferencias y Stock, el historico Parquet y los graficos. Ya no genera ni publica copias de detalle o resumen en commercial-annual, commercial-annual-v2 o commercial-annual-v3. Usa los reportes originales de RMS. Sin Excel de Stock nuevo se conservan los graficos y la instantanea SQL publicada, sin consultar esos reportes. Personas y operacion mantiene consultas y descargas desde PostgreSQL. Actualiza las copias portables de los operadores antes de volver a publicar.
