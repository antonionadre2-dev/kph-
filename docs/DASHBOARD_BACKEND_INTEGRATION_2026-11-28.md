# Integración del backend del panel

## Datos y despliegue

La API privada `/api/kraken-dashboard` usa el mismo Firebase Admin inicializado, proyecto Firestore, servicio de reservas, Payrexx y outbox que la calculadora pública. No utiliza datos demo ni introduce un segundo motor de precios. No requiere migrar ni modificar documentos existentes para desplegar.

Las siguientes colecciones se crean de forma aditiva cuando se usan las funciones correspondientes:

| Colección | Contenido |
| --- | --- |
| `kraken_dashboard_profiles` | Perfil por UID, nombre, teléfono, idioma, revisión y marca TEST |
| `kraken_dashboard_properties` | Viviendas por `ownerId`, revisión y archivo lógico |
| `kraken_dashboard_quotes` | Presupuesto, selección real, vivienda y revisión congeladas; caducidad de 30 minutos |
| `kraken_dashboard_messages` | Mensajes persistidos por reserva y UID; idioma congelado y referencia interna al outbox |
| `kraken_dashboard_audit` | Actor, acción, fecha, revisión, versión de condiciones/precios y resumen comercial del evento |
| `kraken_dashboard_operations` | Idempotencia duradera: actor/operación/clave, hash canónico, respuesta original y efecto |
| `kraken_dashboard_effects` | Intentos externos de checkout/devolución, claim, resultado y estado incierto |
| `kraken_bookings` | Reservas reales existentes, ampliadas con `ownerUid`, `dashboard` y `dashboardExecution` |
| `kraken_booking_outbox` | Outbox existente, sin copias de correos ni un segundo proveedor |

No se abren permisos Firestore del cliente: las colecciones nuevas quedan bajo la denegación global existente. Las consultas nuevas usan igualdad de un solo campo (`ownerUid`, `ownerId`, `status` o `result.status`) y los índices automáticos actuales; no requieren índices compuestos nuevos. No se modifican reglas, credenciales ni roles externos.

## Identidad, privacidad y concurrencia

Cada petición autenticada verifica el token Firebase y su revocación. El UID verificado es la autoridad de propiedad. El correo no adopta reservas históricas ni viviendas. El personal conserva la política actual de identidad verificada; ningún atributo de rol enviado por el navegador autoriza operaciones.

Solo el propio `PATCH /profile` permite una cuenta aún sin correo verificado, para conservar el idioma del registro. El resto requiere verificación. Las escrituras requieren Origin exacto, cookie de captura firmada, JSON limitado, rate limit e `Idempotency-Key`; las modificaciones existentes también requieren `If-Match`. Las respuestas privadas usan `no-store` y `noindex`.

La revisión, estado de dominio, outbox, auditoría y respuesta idempotente se guardan en una transacción Firestore. Una clave repetida con el mismo contenido canónico devuelve la respuesta original incluso después de caducar el presupuesto o la fecha; contenido diferente produce conflicto. Las llamadas externas se ejecutan después de la transacción mediante un claim persistido.

## Presupuesto, aceptación y cobro

Los precios salen de `calculatePrice` y sus tarifas existentes. Ventanas u horas sin cantidades reales permanecen sin precio; mudanzas siempre requieren revisión. La cobertura fuera de zona requiere revisión y no bloquea la solicitud. La vivienda, alcance, presupuesto inicial, idioma y aceptación de condiciones quedan congelados al pedir el servicio.

`price` conserva el presupuesto inicial. `confirmedPrice` contiene el importe completo confirmado o propuesto. Si cambia fecha, importe o periodo mensual, el cliente propietario debe aceptar la propuesta antes del checkout. Una propuesta pendiente permanece pendiente aunque el operador vuelva a confirmar los valores originales. Para mensual se exige un periodo natural y visitas explícitas; no hay multiplicador de cuatro semanas. El total confirmado es el total del periodo. Una propuesta de solo fecha reutiliza el periodo aceptado únicamente si la nueva fecha cae dentro de él.

Los cobros usan la reserva canónica y el gateway Payrexx existente. Abrir o repetir checkout no registra dinero. Solo la verificación del proveedor actualiza `amountPaidCents` y el recibo. Un resultado incierto queda en revisión y no inicia un segundo POST a ciegas. Los orígenes de checkout permitidos proceden de la configuración validada del proveedor.

Las rutas de operador anteriores conservan búsqueda y lectura de las reservas del panel, pero rechazan sus mutaciones con `DASHBOARD_ACTION_REQUIRED`. La API pública de checkout también bloquea propuestas sin aceptación. El enlace antiguo para cambiar el idioma rechaza reservas del panel, cuyo idioma histórico permanece inmutable.

## Ejecución, devoluciones y caja

Iniciar requiere el pago completo verificado y ausencia de devoluciones pendientes. Completar requiere un inicio real y registra horas, nota y auditoría; las horas ejecutadas no recalculan precio, saldo ni factura adicional automáticamente. Cualquier ampliación comercial requiere su proceso explícito antes del servicio.

Solicitar devolución no registra una devolución realizada. La cantidad se limita a la política de cancelación v3 o al crédito de una liquidación revisada ya existente. No se autoriza una devolución arbitraria de todo el neto por marcar completado. `refundableAllowanceCents` refleja ese límite, descontando devoluciones verificadas y bloqueando nuevas solicitudes mientras existe una reserva o intento incierto. El resultado financiero requiere verificación Payrexx. Las actualizaciones del estado de devolución comprueban el ID y claim actuales para que un reconciliador antiguo no sobrescriba una solicitud nueva.

La caja excluye cualquier reserva marcada `record.isTest`, `mode: test` o `dashboard.isTest`. Usa importes recibidos y devueltos verificados, nunca ingresos deducidos del estado de la UI. Disputas y contracargos aparecen como revisión, sin habilitar un nuevo pago. Los conjuntos de más de 500 documentos por consulta devuelven un error explícito en lugar de una caja parcial; la paginación de grandes historiales queda pendiente.

## Correos, mensajes y efectos pendientes

El idioma de cada reserva y notificación procede de su snapshot. Los mensajes del cliente se guardan en la conversación. Las respuestas del personal solo se encolan por correo si existe transporte real; en caso contrario quedan como borrador visible. `sent` significa aceptado por el proveedor, no entrega en la bandeja. Los estados inciertos no permiten reenvío automático.

El reenvío utiliza el outbox original y sus guardas: mismo destinatario, sobre preparado inmutable, clave estable, rechazo definitivo y límite de intentos. Los mensajes de sistema muestran título, idioma y estado; la API no devuelve HTML privado ni tokens de correo.

Cada confirmación aceptada programa el recordatorio existente 24 horas antes del vencimiento cuando la capacidad real está disponible. Reconﬁrmar cancela únicamente trabajos antiguos y preserva el recordatorio de la revisión vigente. Un trabajo atrasado de cancelación de una propuesta tampoco cancela el recordatorio nuevo. Se conservan los estados desconocidos del proveedor sin prometer una cancelación o entrega no verificadas.

Los efectos de devolución pendientes se drenan mediante la ruta de mantenimiento ya protegida. Un efecto con operación financiera existente se reconcilia con el mismo identificador. Si la ejecución se interrumpió antes de registrar una operación canónica verificable, se conserva como incierta para revisión; no se reenvía un POST sin prueba de su resultado.

## Compatibilidad y pendientes concretos

- Las condiciones v2 y anteriores son de solo lectura en el panel. Sus registros y semántica financiera original no se migran ni recalculan; sus flujos originales siguen disponibles.
- Las reservas públicas v3 sin UID se muestran al personal. Cambiar su precio o fecha exige un propietario verificado y devuelve `GUEST_ACCEPTANCE_REQUIRED`; no se vinculan por correo automáticamente. Su flujo original continúa disponible.
- Los datos históricos de vivienda que no existen se marcan `snapshotIncomplete`; la UI debe ocultar cantidades desconocidas, sin presentarlas como medidas reales.
- La recuperación por correo usa únicamente la infraestructura real y la bandera `customerAccess`; con ella desactivada, la UI muestra indisponibilidad. No se activa externamente durante esta integración.
- Los problemas de calidad que no tienen crédito contractual calculable necesitan revisión comercial; el panel no concede por sí solo permisos de devolución adicionales.
- No se ha hecho ninguna prueba real de cobro, envío, cambio de reserva, cron ni datos de negocio en producción. La limpieza de las tres referencias TEST solicitadas y el pago Payrexx TEST siguen separados y pendientes del acceso autorizado a las cuentas.

## Validación local

Las pruebas usan Firestore transaccional simulado y los servicios reales de reservas con proveedores falsos en memoria. Cubren propiedad por UID, revisión, idempotencia duradera, snapshots, expiración, aceptación comercial, mensual explícito, cobro completo, resultados inciertos, cancelación, reserva de devoluciones, reconciliadores retrasados, ejecución sin alteración comercial, mensajes, reenvíos, recordatorios y exclusión TEST. No llaman proveedores reales ni necesitan secretos.
