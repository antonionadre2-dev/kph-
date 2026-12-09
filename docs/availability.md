# Disponibilidad del propietario

El calendario de **Disponibilidad** está en la Agenda privada del panel. El propietario gestiona las fechas directamente en Kraken. Los bloqueos se guardan en Firestore sin conexión con Google Calendar ni con el calendario del correo.

## Fechas y franjas

1. Selecciona una fecha y pulsa **Bloquear día**. El bloqueo se aplica a las tres zonas y afecta a las nuevas citas. Las citas confirmadas conservan su fecha y estado.
2. Para retirar el bloqueo, selecciona el día y pulsa **Desbloquear día**. Se recuperan las franjas guardadas que sigan vigentes y abiertas, siempre que la fecha no esté ocupada. Un día vacío sigue sin ofrecer franjas.
3. Para publicar una franja, selecciona zona, inicio y fin, códigos postales y alcance. La ventana de publicación es de 08:00 a 18:00, hora de Zúrich. Entre franjas rigen los márgenes de desplazamiento de 30, 45 o 60 minutos.

## Activación

Activa `KRAKEN_AVAILABILITY_ENABLED=true` en el servidor del entorno que corresponda. Usa el Firebase y el acceso de administrador existentes. Firestore guarda el bloqueo y las franjas en `kraken_availability_admin_days`, con claves separadas para TEST y LIVE. El servidor comprueba el bloqueo en la misma transacción que la confirmación de nuevas citas.

## Revisión de entrega, plazos y estados de pago

La consulta de disponibilidad para apartamentos con limpieza de entrega a precio fijo se activa con `KRAKEN_HANDOVER_AVAILABILITY_ENABLED=true` y la Agenda habilitada. En Agenda, cada franja reservable debe tener un paquete de limpieza compatible. Publica el tramo y el paquete máximo que has comprobado que cabe. Las franjas sin paquete siguen siendo internas. Los extras o tamaños sin duración validada y las solicitudes sin fecha pasan a revisión. Si el cliente acepta por escrito una franja y el mismo precio, registra la fecha de entrega y la cita en el encargo. Se vuelve a comprobar la capacidad, zona y garantía antes de confirmar.

Para habilitar la reserva directa, activa `KRAKEN_AUTO_CONFIRM_AVAILABLE_ENABLED=true` en el entorno correspondiente. Requiere Agenda, disponibilidad para entregas, factura y pago en línea, envío de correo operativo, `BOOKING_EMAIL_COLLECTION_ENABLED=true` y `KRAKEN_PAYMENT_EXPIRATION_ENABLED=true`. El visitante debe elegir expresamente «Reservar cita». El servidor vuelve a comprobar el alcance y la dirección y guarda la cita junto con el bloqueo de capacidad. Si la franja ya cambió, el visitante puede elegir otra. La factura y las instrucciones de pago se preparan tras guardar la cita. El pago sigue siendo un paso posterior. Las solicitudes flexibles siguen en revisión.

La transacción de confirmación protege el día completo para el único operador. `kraken_availability_booking_days` separa TEST y LIVE por clave. Una cancelación con más de 72 horas libera ese día. A 72 horas o menos aparece en Agenda para que el propietario pueda revisarlo. Esto es independiente del plazo de cancelación gratuita de las AGB.

Cuando exista un ejecutor de correo operativo en TEST, `KRAKEN_PAYMENT_EXPIRATION_ENABLED=true` habilita revisar los vencimientos de estas nuevas franjas. Una franja impagada solo se libera si se acredita el recordatorio y no hay sesión de pago, factura con posible transferencia, ni un estado de conciliación. Los casos dudosos se muestran en Agenda. Reconciliar y cancelar o liberar manualmente evita vender dos veces la misma cita. Las facturas antiguas conservan su acuerdo y ruta de pago.

La consulta de devolución de Payrexx se hace al llegar a la página de pago. Mientras el servidor comprueba el estado, el botón de pago permanece deshabilitado. Las instrucciones QR o bancarias conservan el vencimiento y se distinguen del pago liquidado. El pago íntegro y la facturación mensual vigente se mantienen. Los importes de aparcamiento requieren confirmación comercial por zona. La pregunta de acceso para residentes no modifica el importe.

La revisión local de la Agenda usa datos de prueba en memoria. Para verificar una reserva completa con pago, usa Firebase de preproducción, Payrexx TEST independiente y correo de pruebas. Verifica la consulta pública a 390 × 844, el aviso de pago y la recepción del webhook.

El aviso de una comprobación que supera 15 minutos y tiene cita a menos de 12 horas usa exclusivamente un escenario Make de avisos al propietario. Configúralo con `PAYMENT_CHECKING_OWNER_WEBHOOK_URL` y `PAYMENT_CHECKING_OWNER_WEBHOOK_SECRET` en servidor. El escenario debe verificar la firma HMAC de `X-Kraken-Owner-Signature` sobre el cuerpo original y deduplicar por `Idempotency-Key`. TEST no llama al escenario. El cambio no reutiliza el webhook de Payrexx.

## Oferta de limpieza y garantía

La calculadora de fin de alquiler pide el código postal y las dimensiones de la vivienda antes de mostrar un total propio. La referencia inicial y las tarifas por unidad se leen del catálogo vigente. El importe de cada extra se desglosa al introducir la cantidad. La portada y las páginas de fin de alquiler enlazan al apartado 9.2 desde el resumen de la garantía.

Las facturas abiertas muestran «Instrucciones de pago emitidas» cuando existe una constancia para la misma factura, versión y acuerdo. Los correos de pago y recordatorios que aún se estén preparando pueden mostrar ese estado y siguen distinguiéndolo de un cobro confirmado.

Para completar la oferta del documento faltan la definición exacta de recuento de persianas, las tarifas nuevas y de aparcamiento por zona, las exclusiones explícitas y el alcance ampliado validado con MT-02. Las valoraciones requieren confirmar la ficha y la reseña en la fuente original.
