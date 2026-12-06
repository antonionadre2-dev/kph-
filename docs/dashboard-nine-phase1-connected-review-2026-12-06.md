# Conexión de la página de pago — revisión del 6 de diciembre de 2026

## Estado de la entrega

Las cuatro conexiones solicitadas están implementadas en la rama `codex/dashboard-nine-payments-2026-12-06`: rutas, códigos por correo, botones del área de cliente y renovación de enlaces. La preview local ahora ejecuta la página, el cliente HTTP y la API conectados, con adaptadores ficticios de correo y proveedor. La aceptación completa de la fase 1 sigue pendiente de las pruebas externas indicadas abajo.

**No se ha publicado esta actualización ni activado configuración externa.** La fuente publicada de referencia sigue siendo `80a5184`. No se ha enviado correo real, creado un Gateway real, cobrado, devuelto dinero, cambiado un registro real ni modificado permisos, reglas, bancos o condiciones. La instancia independiente de Payrexx TEST sigue pendiente de creación por el titular; `krakenpfm` permanece en LIVE.

Este documento continúa la revisión de la base local `dacec86` y actualiza los pendientes de `dashboard-nine-phase1-foundation-review-2026-12-06.md`.

## Conexiones implementadas

| Pieza | Resultado |
| --- | --- |
| Ruta | `/{de,en,es,pt,it,fr}/zahlung/{locator}` abre la página real de pago. Es privada, sin caché, sin indexación ni datos de factura en el SEO. El locator cifrado tampoco aparece en el canonical. |
| Identidad | Una factura con cuenta exige UID y correo verificado coincidentes, comprobación actual de Firebase y ausencia de un proceso de borrado. Un token de sesión inválido nunca se convierte en acceso anónimo mediante cookie. |
| Invitados | La API persiste el desafío antes de preparar el código; utiliza el adaptador transaccional Resend existente, con supresión de correo, idioma de comunicación del cliente y clave de idempotencia por desafío. En TEST solo admite destinatarios de la lista autorizada. El código caduca en diez minutos y admite cinco intentos. |
| Botones | Facturas, Inicio, detalle del encargo y seguimiento de invitados solicitan un enlace de la factura y abren la nueva página cuando el servidor anuncia `invoicePaymentPage:true`. La configuración desactivada conserva el comportamiento anterior. El inicio de sesión devuelve únicamente a una ruta de pago validada, sin redirecciones externas. |
| Checkout | Número de factura, versión, importe, concepto, nombre, correo e idioma se obtienen del servidor. Éste vuelve a comprobar propietario, correo y acuerdo durante la reserva del intento y después de contactar al proveedor. |
| Renovación | Un enlace vigente de esa factura se reutiliza. Tras caducar, se verifican los intentos anteriores antes de crear otro; se conservan hasta veinte. Un POST de resultado desconocido o un intento activo bloquea la renovación. Los pagos tardíos se concilian; dos transacciones pagadas distintas quedan en revisión, sin segundo crédito, recibo duplicado ni devolución automática. |
| Después del servicio | Una factura vigente abierta o vencida conserva su elegibilidad para pagar. La fecha vencida no acredita ni cancela el pago. Se mantienen los controles de acuerdo, importe, modo y estado. |
| Regreso del proveedor | `payment=success` solo muestra “Verificando” hasta una respuesta canónica. Rechazo o cancelación muestran el aviso correspondiente; un resultado pagado del servidor prevalece sobre esos parámetros. Se prepara la consulta de conciliación a los diez minutos, con control de visibilidad y sin sondeo continuo. |
| Webhook | El mismo endpoint conserva la firma HMAC y añade resolución por número de factura para conciliar todos sus intentos contra la API. Desactivar la página no desactiva la verificación de pagos ya iniciados. Las referencias antiguas mantienen su ruta. No se ha tocado el webhook de Make. |
| Lecturas | Factura, cabecera del libro y encargo se leen en una transacción privada; se evita mezclar una autorización antigua con un estado de pago o propietario nuevo. Un destinatario autorizado puede ver “Verificando” sin habilitar otro pago. Los recibos de cancelaciones pagadas o reembolsadas requieren evidencia canónica de liquidación. |

Los locators falsos se rechazan en memoria antes de consultar Auth, facturas o contadores de Firestore. Las peticiones válidas conservan límites por origen y factura, CSRF y cabeceras privadas. Los detalles bancarios proceden exclusivamente del snapshot congelado; no se inventa una cuenta si falta configuración.

## Pruebas y evidencia

- Suite central: **266 pruebas aprobadas, cero fallos y cero omitidas**, de código de pago, OTP, persistencia, cliente, aislamiento, checkout, facturas, recibos, rutas, SEO y regresiones de acceso. El resultado exacto se conserva en `outputs/dashboard-nine-phase1-connected-2026-12-06/tests.log` y `verification.json` del workspace superior.
- Chequeo global de tipos y compilación de cliente y servidor. La compilación de cliente omite copiar los recursos públicos al directorio temporal; no es un paquete de publicación. Continúan los avisos ya existentes sobre chunks grandes y `import.meta` en la compilación CJS del servidor.
- Recorrido observado en navegador en español: código preparado por el adaptador local → cookie privada → factura abierta → enlace HTTPS validado → regreso que sigue sin acreditar pago → confirmación ficticia del proveedor → conciliación del servidor → factura pagada y descarga de un PDF de recibo válido.
- Recorrido observado en alemán: factura oculta antes del código, correo preparado en alemán, factura abierta, estado pendiente tras el regreso, rechazo del proveedor ficticio y aviso con opción de reintento. El parámetro de regreso no cambia por sí mismo el estado financiero.
- Capturas del resultado a 390×844 y 1440×900, junto con acceso previo y rechazo. La base visual anterior conserva las mediciones de cuatro tamaños en alemán y español. No se presentan estas capturas como un cobro real ni como prueba de Payrexx TEST.

La preview interactiva está en `http://127.0.0.1:4331/`. Su panel “Controles de la prueba” muestra el código capturado por el adaptador local y permite simular respuestas. Ese panel y todos sus endpoints existen únicamente en el script local, enlazado a `127.0.0.1`; no se importan desde la aplicación ni el servidor publicados. El PDF de la fixture está marcado como prueba local y no es una factura real.

## Archivos

Nuevos módulos principales: `server/invoice-payment.ts`, `server/invoice-payment-access-store.ts`, `server/invoice-payment-code-email.ts`, `server/booking-invoice-checkout.ts`, `components/ConnectedInvoicePaymentPage.tsx`, `components/InvoicePaymentRouteView.tsx` y `src/invoicing/payment-page-{client,path,state,actions}.ts`.

Integración: `server/booking.ts`, adaptador Payrexx, servicio y lifecycle de facturas, capacidades del dashboard, App, Login, calculadora, Facturas, Inicio/detalle del cliente y políticas de rutas/SEO/robots. Se han añadido y actualizado las pruebas de esos límites. El inventario completo está en `outputs/dashboard-nine-phase1-connected-2026-12-06/changed-files.txt`.

## Datos y configuración

Cambios de base de datos efectuados: **ninguno**. Cuando se active el código, los desafíos y límites usarán `kraken_test_invoice_payment_challenges` y `kraken_test_invoice_payment_rates` en TEST, o sus equivalentes `kraken_invoice_payment_*` en LIVE. No guardan el código en claro, el correo ni el locator; la limpieza de registros caducados es acotada y se incorpora al mantenimiento existente. No se ha añadido facturación, tarea de pago, índice, regla ni permiso.

Los intentos de pago de una factura utilizarán los campos del encargo `checkout` y `checkoutHistory`. Se conservan los intentos anteriores para detectar liquidaciones tardías. No se cambia automáticamente ningún encargo histórico al publicar.

La activación explícita es `BOOKING_INVOICE_PAYMENT_PAGE_ENABLED=true`; requiere facturas, documentos, correo y modo configurados. Reutiliza el secreto privado de reservas y las conexiones existentes, sin nuevas claves en el navegador. En TEST requiere además `KRAKEN_CHAT_TEST_ALLOWED_EMAILS`. El pago online solo se ofrece con la conexión Payrexx preparada; se bloquea expresamente usar la instancia LIVE conocida `krakenpfm` bajo configuración TEST.

## Pendientes antes de aceptar y publicar la fase 1 completa

1. Conectar la instancia Payrexx separada, verificada y con proveedor TEST que creará el titular. Demostrar tarjeta/TWINT, webhook real en verde, factura pagada, recibo y correo. Las pruebas actuales usan respuestas simuladas; no reemplazan ese ensayo.
2. Activar esta conexión en un entorno externo TEST con los servicios y destinatarios autorizados, y comprobar entrega efectiva de los códigos y correo de pago en Gmail, Outlook y Mail del iPhone. En este trabajo no se ha enviado correo real.
3. Revisar los Gateways históricos antes de cualquier cambio: un enlace antiguo todavía vigente, con referencia de encargo y regreso a la calculadora, produce `LEGACY_CHECKOUT_REVIEW_REQUIRED`; no se sustituye silenciosamente ni se inicia un segundo Gateway. La renovación conservada detecta pagos distintos, pero no puede garantizar impedir que una persona termine un intento previo aún no visible en la API.
4. Completar los puntos restantes del prompt maestro: las validaciones SIX y las tres lecturas con aplicación bancaria, las correcciones aprobadas de documentos reales que correspondan, el aviso al dueño y la evidencia completa de actividad/correos, y las fases posteriores. No se acredita una nota 9 ni la fase 1 completa con estos ensayos locales.
5. Preparar la publicación sobre la fuente de producción actual, preservando el mapa y las mejoras ya publicadas. Esta rama parte de una revisión anterior con cambios TEST preparados; no debe desplegarse entera sobre `80a5184` sin reconciliar el contenido.

No se han reenviado ni cancelado los avisos de K-2026-0CX0BHUG. Su contrato histórico y sus plazos siguen sin cambios.
