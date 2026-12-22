# Asiste Marketing: documentos para revisión

Estado actualizado: documentos públicos publicados el 15 de diciembre de 2026. Los borradores que siguen documentan la preparación previa y no sustituyen las versiones públicas.

Versiones públicas:

- https://mi-tienda-97b4fc.netlify.app/legal/marketing-privacidad.html
- https://mi-tienda-97b4fc.netlify.app/legal/marketing-terminos.html

El usuario confirmó almacenderemates2@gmail.com como contacto. El commit 2a62ab40, publicado en main, incluye únicamente los documentos, su estilo, enlaces visibles en el acceso y el archivo de verificación de TikTok. La compilación pasó y se comprobaron respuestas HTTP 200 con los tipos de contenido correctos para los documentos y el archivo de 68 bytes. No se publicaron los otros cambios locales pendientes de Marketing.

TikTok mostró “Your property has been verified” para el prefijo https://mi-tienda-97b4fc.netlify.app/ dentro de Asiste Marketing pruebas. Esto no confirma la propiedad en Production, cuyo registro de propiedades es independiente.

En el formulario del Sandbox se prepararon categoría Business, descripción, términos, privacidad, plataforma Desktop para una prueba local y sitio público; Login Kit, URI http://127.0.0.1:8789/callback y permisos user.info.basic, user.info.stats y video.list. Al intentar Apply changes, TikTok exigió un icono. La configuración NO está confirmada como guardada. Se abrió el selector para public/favicon.png (1254 × 1254); la automatización perdió acceso fiable al selector antes de confirmar la carga. No hay token de usuario, callback local implementado ni integración operativa. No iniciar OAuth con ese retorno antes de implementar y probar su receptor con state y PKCE.

Antes de publicarlos, el responsable debe confirmar la identidad legal del operador, el correo de contacto, el plazo de conservación y el procedimiento de eliminación. No registrar URLs que no sirvan estos documentos realmente. La integración todavía no tiene un token de usuario ni está operativa.

## Borrador de política de privacidad: integración con TikTok

Asiste Marketing es el panel interno de Almacén de Remates para consultar información de Marketing. La conexión con TikTok tiene como finalidad mostrar el perfil y las estadísticas de la cuenta que su titular autorice.

La conexión propuesta solicita `user.info.basic`, `user.info.stats` y `video.list`: identificador de la cuenta en la aplicación, nombre visible, avatar, cantidades de seguidores, cuentas seguidas, Me gusta y videos, y los videos públicos con las métricas que la API permita consultar. `video.list` todavía no está añadido al formulario. No se solicitan permisos para publicar, editar o eliminar contenido ni para consultar mensajes privados.

La consulta de publicidad utiliza una autorización separada mediante TikTok API for Business. Su finalidad es mostrar campañas, grupos de anuncios y anuncios existentes, sus estados, presupuestos y resultados por periodo. Puede incluir gasto, impresiones, alcance, clics, reproducciones y conversiones cuando estén disponibles para la cuenta y el informe autorizado. Consultar el gasto histórico no autoriza a gastar dinero ni a modificar presupuestos.

La autorización se realiza en TikTok. Asiste Marketing no solicita la contraseña de TikTok. El diseño de la conexión debe mantener las credenciales y los tokens en el servidor y restringir su uso al personal autorizado de Marketing; estos controles deben verificarse antes de ponerla en servicio.

Los datos se utilizarán para el seguimiento interno de la cuenta autorizada. No se contempla su venta. El titular podrá revocar el acceso desde TikTok. La revocación debe impedir nuevas consultas; la eliminación de copias conservadas se tramitará con el responsable del panel.

Pendiente de completar antes de publicar:

- Responsable legal y datos de contacto para consultas y eliminación.
- Proveedores que intervienen efectivamente y ubicación o transferencias de datos aplicables.
- Plazo de conservación de métricas, credenciales y copias de respaldo.
- Procedimiento efectivo para solicitar acceso, corrección y eliminación de datos.

## Borrador de términos de servicio: integración con TikTok

Asiste Marketing está destinado al personal autorizado de Almacén de Remates. Su integración con TikTok permite consultar el perfil, videos y estadísticas de una cuenta autorizada por su titular, además de consultar campañas, grupos de anuncios y anuncios de las cuentas publicitarias autorizadas. El alcance solicitado es de lectura. No incluye crear o modificar anuncios, iniciar campañas, aumentar presupuestos ni efectuar pagos.

Solo debe conectarse una cuenta cuya administración esté autorizada. Cada usuario debe proteger su acceso al panel y utilizar los datos para las funciones internas que le correspondan.

Las métricas proceden de los servicios oficiales de TikTok y pueden presentar retrasos, indisponibilidad o cambios de definición. Una consulta fallida o un permiso insuficiente no debe interpretarse como una cantidad de cero. Los informes deben indicar cuándo se consultó la información.

La disponibilidad de la conexión depende de los permisos concedidos, la vigencia de los tokens y las condiciones de TikTok. El titular puede retirar la autorización en TikTok. Los cambios de alcance deben comunicarse y autorizarse antes de solicitar nuevos permisos.

Pendiente de completar antes de publicar: identidad y contacto del operador, reglas de suspensión del acceso, normativa aplicable y fecha de entrada en vigor.

## Pendientes técnicos comprobados

- Sandbox: Asiste Marketing pruebas; cuenta de prueba visible: `almacenderemates`.
- En el formulario hay cambios sin aplicar, Login Kit y los dos permisos de lectura anteriores.
- Plataforma Web y dirección del proyecto preparadas en el formulario.
- Faltan documentos públicos válidos y una ruta HTTPS de retorno con validación de `state` e intercambio del código exclusivamente en servidor.
- Vincular un usuario de prueba no equivale a obtener un token OAuth.
- No se han extraído secretos ni se ha concedido la autorización final de datos.

Referencias oficiales: https://developers.tiktok.com/docs/en/add-a-sandbox y https://developers.tiktok.com/docs/en/login-kit-web.

## Texto preparado para la solicitud de Marketing API

Asiste Marketing is an internal reporting dashboard for Almacén de Remates. Authorized marketing staff will use the integration to view existing campaigns, ad groups and ads for the advertiser accounts they explicitly authorize. The dashboard will show delivery status and performance reports filtered by date, including available spend, impressions, reach, clicks, video views and conversion metrics. We request read-only reporting and entity access only. The integration will not create, modify, start or delete campaigns or ads, change budgets, manage payment methods or purchase advertising. Tokens and application secrets must remain on the server and must not be exposed in the browser or reports. Access will be restricted to authorized staff.

This description is a proposed integration, not a statement that the implementation is already live. A demonstration must be recorded from the working integration before submitting any review form that requires it.

## Estado del acceso a campañas

El 15 de diciembre de 2026 se confirmó la sesión iniciada en https://business-api.tiktok.com/portal/apps. El portal mostró que no hay aplicaciones y el botón Become a Developer. Se abrió el registro en https://business-api.tiktok.com/portal/developer/register. El primer paso exige nombre, apellido, correo de contacto y teléfono del responsable, con verificaciones por correo y teléfono. La categoría apropiada para consultar las campañas propias es Direct Advertiser. Estos datos y verificaciones están pendientes; el registro no se ha enviado. No se ha comprobado todavía una cuenta publicitaria, una app de Marketing API ni su autorización. No se han contratado servicios, iniciado campañas ni efectuado pagos.
