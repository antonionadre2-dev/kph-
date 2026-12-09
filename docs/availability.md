# Disponibilidad del propietario

La primera entrega añade **Disponibilidad** a la Agenda privada del panel. Calcula el horario de trabajo en Zúrich a partir de los turnos reales, muestra los días A, B y C y comprueba las franjas antes de guardarlas o reabrirlas. Las franjas son controles internos. La calculadora sigue aceptando solicitudes por el recorrido actual.

- **A, después de una noche.** De 17:00 a 21:00 como máximo. Con turno esa noche, se aplica también el margen de desplazamiento: hasta las 21:00 en Zúrich, 20:45 en Winterthur y 20:15 en Schaffhausen. Tras la cuarta noche seguida se bloquea la tarde.
- **B, con turno esta noche.** Desde las 08:00 hasta las 21:15 en Zúrich, 20:45 en Winterthur o 20:15 en Schaffhausen.
- **C, libre.** De 08:00 a 18:00.

Los turnos van de las 22:15 a las 07:15 del día siguiente. El cambio de hora se calcula en `Europe/Zurich`. Entre franjas rigen los márgenes de 30, 45 o 60 minutos. Una cita confirmada sin duración operativa verificable bloquea nuevas franjas de ese día para no prometer capacidad inexistente.

## Conexión con Google Agenda

La cuenta propietaria será `antonionadre2@gmail.com`. El calendario privado **Kraken – Turnos** debe contener solo turnos de 22:15 a 07:15, incluidos los recurrentes. Para la revisión se usa otro calendario, **Kraken – Turnos TEST**, y una cuenta de servicio con permiso de escribir eventos exclusivamente en ese calendario. Comparte el calendario por su dirección de cuenta de servicio, sin hacerlo público. Usa el identificador del calendario específico, no `primary`.

En las variables de servidor del entorno de pruebas, configura:

- `KRAKEN_AVAILABILITY_ENABLED=true`
- `AVAILABILITY_GOOGLE_TEST_CALENDAR_ID`
- `AVAILABILITY_GOOGLE_TEST_SERVICE_ACCOUNT_JSON`, o el par `AVAILABILITY_GOOGLE_TEST_CLIENT_EMAIL` y `AVAILABILITY_GOOGLE_TEST_PRIVATE_KEY`

Para la futura conexión real se usan `AVAILABILITY_GOOGLE_CALENDAR_ID`, `AVAILABILITY_GOOGLE_SERVICE_ACCOUNT_JSON` o el par `AVAILABILITY_GOOGLE_CLIENT_EMAIL` y `AVAILABILITY_GOOGLE_PRIVATE_KEY`. Guárdalos en servidor. La función queda desactivada si la bandera se omite. TEST no toma credenciales de producción.

## Turnos y franjas

1. Selecciona el mes en Agenda. Pega las fechas de inicio de turno y elige «Vista previa de turnos». La vista previa no escribe en Google.
2. Revisa fechas y posibles cruces con encargos. La confirmación crea solo los turnos que faltan. Los reintentos conservan el mismo identificador y nunca borran el encargo confirmado. Si se interrumpe un lote, vuelve a previsualizar y confirma las mismas fechas.
3. Para guardar una franja, selecciona zona, fecha, inicio y fin, códigos postales y alcance. Puedes cerrar franjas o bloquear el día. Reabrir revalida el horario, las demás franjas y la Agenda.
4. Si cambias un turno en Google, vuelve a cargar el mes. Las franjas incompatibles aparecen como no disponibles. Ante un fallo de Google, el servidor rechaza publicaciones y reaperturas.

Firestore guarda únicamente los controles internos en `kraken_availability_admin_days`, separados por modo. La selección pública y el libro transaccional Postgres con exclusión de reservas quedan para la fase correspondiente. La comprobación de Google y la escritura en Firestore son operaciones entre servicios distintos. La Agenda revalida las franjas en cada consulta y estas nunca se ofrecen automáticamente a clientes en esta fase.

## Revisión de entrega, plazos y estados de pago

La rama añade la consulta de disponibilidad para apartamentos con limpieza de entrega a precio fijo. Para habilitarla en TEST, usa el calendario aislado de arriba y `KRAKEN_HANDOVER_AVAILABILITY_ENABLED=true`. Una franja visible se ofrece como solicitud. En Agenda, publica el tramo y el paquete máximo que has comprobado que cabe. Las franjas sin paquete siguen siendo internas. Los extras o tamaños sin duración validada y las solicitudes sin fecha pasan a revisión. Si el cliente acepta por escrito una franja y el mismo precio, registra la fecha de entrega y la cita en el encargo. Se vuelve a comprobar la capacidad, zona y garantía antes de confirmar.

La transacción de confirmación protege el día completo para el único operador. `kraken_availability_booking_days` separa TEST y LIVE por clave. Una cancelación con más de 72 horas libera ese día. A 72 horas o menos aparece en Agenda para que el propietario pueda revisarlo. Esto es independiente del plazo de cancelación gratuita de las AGB.

Cuando exista un ejecutor de correo operativo en TEST, `KRAKEN_PAYMENT_EXPIRATION_ENABLED=true` habilita revisar los vencimientos de estas nuevas franjas. Una franja impagada solo se libera si se acredita el recordatorio y no hay sesión de pago, factura con posible transferencia, ni un estado de conciliación. Los casos dudosos se muestran en Agenda. Reconciliar y cancelar o liberar manualmente evita vender dos veces la misma cita. Las facturas antiguas conservan su acuerdo y ruta de pago.

La consulta de devolución de Payrexx se hace al llegar a la página de pago. Mientras el servidor comprueba el estado, el botón de pago permanece deshabilitado. Las instrucciones QR o bancarias conservan el vencimiento y se distinguen del pago liquidado. El pago íntegro y la facturación mensual vigente se mantienen. Los importes de aparcamiento requieren confirmación comercial por zona. La pregunta de acceso para residentes no modifica el importe.

La verificación completa necesita Firebase de preproducción, calendarios separados, Payrexx TEST independiente y correo de pruebas. Verifica la consulta pública a 390 × 844, el aviso de pago y la recepción del webhook. Usa únicamente credenciales TEST en la preview.

El aviso de una comprobación que supera 15 minutos y tiene cita a menos de 12 horas usa exclusivamente un escenario Make de avisos al propietario. Configúralo con `PAYMENT_CHECKING_OWNER_WEBHOOK_URL` y `PAYMENT_CHECKING_OWNER_WEBHOOK_SECRET` en servidor. El escenario debe verificar la firma HMAC de `X-Kraken-Owner-Signature` sobre el cuerpo original y deduplicar por `Idempotency-Key`. TEST no llama al escenario. El cambio no reutiliza el webhook de Payrexx.

## Oferta de limpieza y garantía

La calculadora de fin de alquiler pide el código postal y las dimensiones de la vivienda antes de mostrar un total propio. La referencia inicial y las tarifas por unidad se leen del catálogo vigente. El importe de cada extra se desglosa al introducir la cantidad. La portada y las páginas de fin de alquiler enlazan al apartado 9.2 desde el resumen de la garantía.

Las facturas abiertas muestran «Instrucciones de pago emitidas» cuando existe una constancia para la misma factura, versión y acuerdo. Los correos de pago y recordatorios que aún se estén preparando pueden mostrar ese estado y siguen distinguiéndolo de un cobro confirmado.

Para completar la oferta del documento faltan la definición exacta de recuento de persianas, las tarifas nuevas y de aparcamiento por zona, las exclusiones explícitas y el alcance ampliado validado con MT-02. Las valoraciones requieren confirmar la ficha y la reseña en la fuente original.
