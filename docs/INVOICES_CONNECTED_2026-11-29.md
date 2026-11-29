# Facturas conectadas de Kraken

El usuario autorizó publicar y conectar las aplicaciones después de la primera
fase local. La implementación de producción es independiente del servicio TEST;
no se han eliminado sus guardas ni publicado sus cuentas o rutas de revisión.

## Integración

- `BOOKING_INVOICES_ENABLED=true` activa la capacidad `invoices` del dashboard.
  Reutiliza la credencial Admin de Firebase y el acceso existente de clientes y
  administradores, con comprobación de revocación del token y correo verificado.
- La confirmación guarda `invoiceDocumentPending` dentro de la transacción de
  la reserva. Después, la emisión transaccional asigna un número, conserva el
  acuerdo y el emisor, archiva el PDF privado y limpia el pendiente mediante CAS.
  La tarea de mantenimiento reintenta pendientes. Nunca se emite una factura
  financiera por una petición GET.
- Los administradores pueden emitir explícitamente una factura para un acuerdo
  actual confirmado. El servidor relee la reserva y verifica su revisión; no
  recibe importes, descuentos, estados, identidades ni roles del navegador.
  No hay migración automática de facturas históricas ni de acuerdos legacy.
- Firebase guarda el registro, contador y PDF con creación única y comprobación
  SHA-256. LIVE y TEST tienen colecciones y numeraciones separadas. El SDK cliente
  permanece sin acceso directo, bajo las reglas deny existentes. No se han
  concedido permisos IAM ni modificado reglas para esta función.
- El precio, las líneas originales y el acuerdo aceptado permanecen congelados.
  Cambios técnicos de revisión, idioma o traducciones de interfaz no cambian el
  número. Cambios económicos aceptados pueden anular y sustituir el documento,
  sin reescribir su PDF original ni duplicar un cobro.
- El botón Payrexx reutiliza el Gateway, las referencias, la política de origen,
  la captura y el webhook de reservas actuales. No se crea otro checkout ni otro
  webhook. El estado se obtiene del pago canónico; los retornos del navegador no
  acreditan pagos. No se inventan método ni fecha de transacción: los recibos
  indican Payrexx y la fecha de verificación disponible.
- Resend añade factura a las nuevas solicitudes de pago y factura/justificante
  a los recibos compatibles, mediante el outbox existente. Este conserva solo
  descriptores privados; los PDF se hidratan antes del envío. Se revalida el
  estado, la supresión y la vigencia después de la lectura del archivo.
  Los resultados de envío inciertos siguen sin repetirse automáticamente.
- Los correos antiguos, extras o acuerdos no representables siguen su flujo
  habitual sin adjunto nuevo ni emisión retroactiva. Los fallos temporales de
  preparación documental no suprimen el correo HTML habitual; los controles de
  destinatario, modo e integridad siguen cerrados.
- El panel incluye Facturas para clientes y Caja para administradores, con seis
  idiomas y listas/tarjetas adaptadas a móvil. TEST se etiqueta por documento y
  no se suma en la caja real. Las descargas se habilitan tras verificar el archivo.
  El PDF conserva el idioma original del acuerdo; el selector traduce la interfaz.

## Límites conservados

No se muestran banco ni QR de pago: faltan los datos bancarios verificados de
Kraken y la validación correspondiente. No se usan ejemplos SIX en producción.
No existe registro manual de pagos LIVE en este panel.

Los documentos de invitados permanecen accesibles al administrador y llegan por
correo en los flujos compatibles; el pago del invitado mantiene su portal actual.
El backend admite un vínculo invitado→UID solo cuando lo establece un flujo de
servidor con prueba suficiente. El flujo actual de registro no crea ese vínculo:
no se adoptan reservas pasadas por una coincidencia de correo.

El PDF usa una fuente que cubre los seis idiomas latinos del sitio. Si un nombre
requiere glifos adicionales, no se altera: queda pendiente la preparación del
PDF y se conserva el correo HTML habitual sin prometer adjunto. Esto requiere
revisión documental; no afecta al checkout existente.

No se ha activado el permiso pendiente de correo de Firebase ni cambiado el
remitente alternativo, la política comercial, importes, seguros, DNS o dominios.

## Validación de la entrega

La batería completa incluye 1.137 pruebas: 1.131 correctas, cero fallos y seis
omitidas por requerir el emulador Firestore. TypeScript es correcto.
Las pruebas nuevas cubren numeración, concurrencia, descuento y mínimos,
aislamiento por UID, enlace canónico, idioma, inmutabilidad y sustituciones,
disponibilidad del documento, pagos/refundos verificados, CSRF/revisión,
adjuntos y carreras con cancelación/pago/supresión durante la hidratación.

Se generaron ocho PDF ficticios con el renderer de producción: seis idiomas,
justificante y documento largo de 32 partidas. 66 comprobaciones de texto y
paginación correctas; se revisaron imágenes de factura ES/DE, recibo y extremos
del documento largo. No se emitieron facturas reales ni se hicieron cobros.

La publicación usa un artefacto Express precompilado y verificado: 526 estáticos,
199 fragmentos HTML y 1.630 dependencias de servidor verificadas. Se comprueban
la versión candidata y el dominio antes de dar la publicación por terminada.
Los resultados y capturas de cada paso quedan en el directorio de salida de la
tarea; no deben confundirse los mocks con una transacción real de Payrexx o una
entrega confirmada de Resend.
