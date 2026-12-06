# Validación conectada TEST · 6 de diciembre de 2026

La siguiente mejora de lectura y sus mediciones se documentan en [lectura del dashboard](dashboard-read-latency-review.md). Esa revisión actualiza la preview TEST; los resultados de fotos y correo de esta página corresponden al despliegue anterior indicado a continuación.

La [prueba conectada del recorrido guiado](dashboard-connected-tour-review.md) verifica posteriormente la persistencia de «completado» y «más tarde» entre sesiones independientes y la separación de accesos de cliente y propietario.

La preview estable `https://kpfm-chat-test-20261203.vercel.app` se actualizó desde `6cac138fe945b596e2cbc0f4892a07e2da8723fb`. Se verificaron siete rutas y 89 recursos antes y después de asignar el dominio TEST. El producto corresponde a la fase móvil aprobada; el cambio de esta rama solo adapta el ensayo de navegador a los controles actuales y documenta los resultados. No se publicó otra versión en producción.

## Acceso, mensajes y fotos

- Las dos cuentas TEST entraron realmente por correo y contraseña en Firebase `kraken-chat-test`; servidor y roles comprobaron sus identidades. No se crearon ni modificaron usuarios de autenticación.
- Cuarenta lecturas autenticadas del dashboard, veinte por rol, devolvieron 200. Son llamadas HTTP reales, no cuarenta recargas del navegador. La mediana de las primeras cinco fue 637 ms para cliente y 762 ms para propietario: el objetivo de 500 ms sigue sin alcanzarse. No se midieron aquí el pintado inicial ni CLS.
- La prueba HTTP completó dieciséis controles con almacenamiento privado real: subida, saneamiento, mensaje solo con foto, lectura de cliente y propietario, límites de tamaño, rechazo anónimo y de firmas manipuladas, copia independiente a una vivienda TEST y eliminación de objetos. Los JPEG resultantes no conservaron EXIF, GPS ni XMP; el acceso público directo a Storage fue rechazado.
- La prueba de navegador completó trece controles en 390 × 844 y 1280 × 900. Seleccionó dos JPEG y un HEIC generado localmente mediante el selector real, convirtió las imágenes en el navegador y comprobó las tres fotos en ambos roles. Después eliminó las tres desde la interfaz. No hubo transporte de autenticación, chat o almacenamiento simulado en esta prueba.
- Las fotografías fueron patrones sintéticos, no imágenes de personas ni de viviendas reales. Se conserva una vivienda claramente identificada como TEST, sin las fotografías de esta prueba. Los navegadores de ensayo quedaron cerrados.

El selector de galería ya es un control directo en la interfaz del cliente. El ensayo anterior esperaba un menú después de pulsar la cámara y se detuvo antes de reservar o subir fotos. Se corrigió el ensayo, sin cambiar el producto. También se elige el acceso a Mensajes que realmente está visible en móvil o escritorio. Los resultados incompletos se conservan separados de la pasada aprobada.

## Avisos y entrega real

La prueba esperó diez minutos con reloj real. Tres mensajes sintéticos generaron tres trabajos y dos correos: los dos mensajes dirigidos al propietario se agruparon. Ningún aviso salió antes de su vencimiento; repetir el mantenimiento envió cero correos adicionales. La cola terminó sin trabajos pendientes, en proceso, desconocidos o fallidos.

Se verificaron los dos correos en la bandeja de entrada de `antonionadre2@gmail.com`, sin abrir enlaces de respuesta ni modificar los mensajes. Ambos proceden de `Kraken PFM TEST <kai@krakenpfm.ch>` y Gmail acredita SPF, DKIM del dominio Kraken y DMARC correctos. Esto prueba estos dos avisos de chat; no prueba todos los correos de reservas, facturas, registro o recuperación de contraseña.

El registro del ejecutor TEST contiene dos ejecuciones correctas a las 01:40:28 y 01:50:27 UTC, separadas aproximadamente diez minutos. No se invocó manualmente su ruta común de mantenimiento. La prueba de correo utilizó por separado un trabajador que consultó la cola: no se atribuye su envío al ejecutor permanente. WhatsApp figura desactivado.

## Payrexx y producción

La sesión real de Payrexx permitió inspeccionar la configuración. El proveedor observado está en modo Live; no demuestra un sandbox aislado. Además, la verificación bancaria indicaba suspensión temporal de pagos después de cambiar los datos bancarios.

Con autorización expresa se adjuntó el certificado bancario del 6 de diciembre. El usuario completó personalmente la declaración final y Payrexx mostró «Your account details have been submitted successfully!» y que los datos están siendo revisados. El formulario indicaba uno o dos días laborables de revisión. No se acredita aprobación ni reactivación. No se modificaron la cuenta bancaria, el modo Live, los métodos, los abonos o las claves, ni se inició un pago o devolución.

La revisión de solo lectura de `krakenpfm.ch` comprobó salud, páginas de cliente/propietario y su recurso de entrada publicado, chat configurado como producción y rechazo 401 del dashboard sin sesión. La fuente de producción sigue siendo `e9174ae7923e1948e83cf7a42edf475f671b5b88`. Una respuesta de configuración que diga pago disponible no sustituye la aprobación del proveedor ni un pago completo.

## Estado de los diez criterios

Se conservan las notas provisionales anteriores (media 8,1/10); estas comprobaciones no acreditan por sí solas el objetivo 9/10.

| Criterio | Evidencia nueva | Pendiente para cerrar |
| --- | --- | --- |
| Cliente: orden y claridad | Acceso real al área y chat | Contraste completo y revisión de todas las secciones con datos conectados |
| Cliente: funciones | Fotos privadas reales, copia a vivienda y borrado comprobados | Recorrido conectado de reserva, factura, cancelación y devolución TEST |
| Cliente: recorrido guiado | Prueba local anterior y persistencia comprobada en cuatro sesiones TEST | Persistencia cerrada en TEST; el paso Facturas conectado depende de activar esa función en el entorno TEST |
| Cliente: móvil | Fotos y chat en navegador a 390 px | Cámara, teclado y orientación en iPhone y Android físicos de esta revisión |
| Cliente: velocidad | Mediana API real 637 ms | API <500 ms y primera visita <1,5 s |
| Propietario: datos del encargo | Lectura real del chat y galería | Solicitud final TEST con instantánea y notificación del encargo |
| Propietario: trabajo diario | Acceso y API reales estables | Jornada, agenda, archivo y agradecimiento conectados |
| Propietario: caja y pagos | Configuración de Payrexx inspeccionada; certificado enviado | Aprobación bancaria y Payrexx TEST aislado, webhook, recibo y devolución |
| Propietario: mensajes | Intercambio, fotos y dos avisos recibidos, sin duplicado | Respuesta por correo real y recepción LIVE, si se autoriza esa conexión |
| Propietario: móvil | Galería comprobada en la sesión de propietario | Revisión física de Hoy, ficha, menú y confirmaciones |

## Límites y siguiente paso

Firestore remoto sigue pendiente por decisión del usuario: sin cambios de reglas, índices, región, cuotas, permisos o facturación. Las escrituras remotas de esta sesión se limitaron a datos sintéticos en TEST. Producción se consultó en lectura, sin modificar encargos reales.

El paquete local `booking-isolation/` contiene una propuesta de guardas de destinatarios y verificación del proveedor, con cinco pruebas locales aprobadas. No está importado en el servidor y no activa reservas TEST. Hace falta una instancia separada de Payrexx en TEST y credenciales de reservas aisladas: `PAYREXX_MODE=test` por sí solo no fuerza el sandbox del proveedor. No se copiaron secretos de producción.

Las fotos se descargan mediante enlaces firmados temporales: la emisión exige autorización, pero quien obtiene el enlace completo puede usarlo hasta su caducidad. No se presentan como enlaces ligados a la identidad del navegador.

## Evidencia retenida

Carpeta local: `outputs/dashboard-connected-validation-2026-12-06/`.

- Publicación TEST: `test-build-proof.json`, `test-candidate-proof.json`, `test-alias-proof.json`, `test-alias-state.json`.
- Cuentas y API: `read-only-auth-proof.json`, `api-stability-proof.json`.
- Fotos: `media-http-proof.json`, `browser/connected-media-ui-results.json`, `browser/synthetic-media-gallery.png`.
- Correo: `email-clock-proof.json`, `email-inbox-proof.json`; cadencia: `cron-current-proof.json`.
- Payrexx: `payrexx-verification-submitted.json`; producción: `production-read-only-proof.json`.

Las evidencias no incluyen contraseñas, claves de servidor, enlaces privados de respuesta ni IBAN completos. El certificado original permanece fuera del repositorio.
