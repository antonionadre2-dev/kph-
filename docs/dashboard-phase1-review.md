# Fase 1 · publicada · 5 de diciembre de 2026

Publicada en krakenpfm.ch desde la fuente `1d69bf9`, despliegue `dpl_A9DW23trGDrbRfwKTmUFCq2Thwpa`. Verificación pública sin credenciales: salud 200, configuración LIVE con condiciones v4, pagos/correo/facturas/recordatorios configurados, dashboard privado 401; seis páginas, once recursos y doce PDF v3/v4 con SHA correcto. La fase 2 continúa en una rama TEST independiente. No se cambiaron encargos reales ni se hicieron cobros.

## Cambios

- Plazo de las nuevas aceptaciones v4: servicio menos 48 horas; si se confirma con menos de 72 horas, confirmación más 24 horas, con tope de servicio menos 12 horas. Con menos de 12 horas, pago inmediato y aviso al propietario. Las aceptaciones v3, importes y documentos ya emitidos se conservan.
- Solo cambia la cláusula 4.1 de las AGB, autorizada expresamente; versión v4 y PDF en los seis idiomas. No cambian precios ni calculadora.
- Alertas urgentes calculadas en el servidor, contacto y reenvío con confirmación, comprobación de revisión e idempotencia.
- Recordatorio único a 24 horas del vencimiento. Los servicios lejanos tienen una preparación duradera antes de entrar en la ventana de programación de 72 horas de Resend. Si el momento ya pasó al confirmar, no se inventa un envío retroactivo. Si coincide con la confirmación, el recordatorio se procesa entonces.
- Actividad con nombres y estados de aceptación/entrega/rebote separados. Una aceptación del proveedor no se presenta como entrega al buzón.
- Registro confirmado de transferencia, efectivo y TWINT directo: el servidor verifica importe, fecha, permiso y revisión; no mueve dinero y conserva el PDF original emitido.
- Caja mensual y CSV del servidor. El mes agrupa las **facturas emitidas en ese mes en Zúrich**, con sus estados y cobros netos actuales; no es un extracto de movimientos de caja por fecha de pago. El vencido forma parte del pendiente. En LIVE se excluyen TEST y los importes que necesitan revisión.
- Nombres compartidos de servicios y reintentos a los 5, 15 y 30 segundos. Si una lectura tarda más, el siguiente intento espera su turno; no se solapan ni se pierden. El desmontaje cancela los pendientes.

## Comprobaciones completadas

- Suite local: 1.531 pruebas, 1.518 aprobadas, 13 omitidas por necesitar conexiones/emulador, cero fallos.
- TypeScript y build completos aprobados.
- Pruebas de los manejadores HTTP reales con autenticación TEST y almacenamiento/proveedores en memoria: cliente sin acceso a Caja/pagos de propietario, identidad, CSRF, revisión, importe exacto, fecha y repetición de solicitudes.
- Revisión visual real en escritorio ES, 1440 × 900: alertas sin desbordamiento; confirmación obligatoria; un reenvío en el buzón local; autor Antonio TEST; estados separados; CSV descargado y mes vacío comprobado con teclado.

## Comprobaciones y límites pendientes

- Matriz visual completada: 16 vistas de Hoy/Caja ES/DE a 1440 × 900, 1200 × 668, 390 × 844 y 844 × 390, sin desbordamiento horizontal; controles nuevos de al menos 44 px. Pago en efectivo TEST completo en la interfaz, justificante disponible y sin duplicado. Recuperación automática comprobada en el navegador. 25 recargas correctas, con una ventana de 20 en 104,8 segundos.
- Comprobar los correos con el proveedor y buzón TEST reales, incluidas las notificaciones de entrega/rebote. Los ensayos actuales usan un buzón local y eventos verificados sintéticos.
- Las pruebas HTTP y las recargas de interfaz se documentan aparte. Los ensayos locales no validan la velocidad ni la cuota de Firestore en producción. Los 12 casos omitidos por Firestore en la suite general se ejecutaron con el emulador; 40 accesos directos a las nuevas colecciones fueron denegados. La integración antigua de navegador del chat requiere otro servidor y sigue pendiente.
- La cuota global gratuita de Firestore sigue siendo un límite externo. El tratamiento de errores y el lote de consultas reducen el daño, pero no aumentan esa cuota. La migración de región y los cambios de capacidad se deciden en su fase correspondiente.

## Configuración activada con la publicación

- `BOOKING_PHASE1_MAINTENANCE_ENABLED=true` conecta la cola de reservas al ejecutor firmado existente de diez minutos. Un fallo del correo de chat no impide procesarla y sigue constando como fallo.
- `DASHBOARD_FAILURE_ALERTS_ENABLED=true` habilita el aviso al propietario configurado y autorizado. En TEST requiere el destinatario y la lista JSON ya usados por TEST. Véase `dashboard-failure-notices.md`: la deduplicación conservadora permite como máximo un nuevo correo cada 24 horas. Durante una caída total del almacén, el umbral de tres fallos se reúne por proceso y es de mejor esfuerzo.
- Webhook de Resend habilitado en `/api/booking/email/webhook` para envío, entrega, retraso, rebote, queja, fallo y supresión. Firma privada guardada en Vercel Production; no está en el código. El webhook TEST de chat se conserva. La entrega a buzón TEST real no se ha acreditado con esta publicación.
- Nuevas colecciones privadas del servidor: `kraken_booking_email_delivery` (metadatos y huella del destinatario para carreras de entrega) y `kraken_dashboard_health` (ventana de fallos y limitación de avisos). El navegador no recibe permiso de escritura ni acceso a estas colecciones. No hay migración de encargos reales.

## Preview aislada

Ejecutar `node --import tsx scripts/dashboard-phase1-test-server.ts --start --port 4355` desde la raíz del repositorio. Abrir `http://127.0.0.1:4355/?role=owner&lang=es&tab=today`.

Usa componentes reales, identidades sintéticas, almacenamiento en memoria y un buzón local. Escucha solo en 127.0.0.1. No lee archivos de entorno de Vite ni inicia Firebase, Payrexx o Resend reales. No confundir esta revisión con una validación de esos proveedores.
