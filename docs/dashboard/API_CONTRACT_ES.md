# Contrato real de la API del panel

Versión de integración: 28-11-2026. Base: `/api/kraken-dashboard`, siempre en el mismo origen de la aplicación. Este documento describe el backend conectado implementado; los tipos completos están en [`src/dashboard/types.ts`](../../src/dashboard/types.ts) y las selecciones comerciales en [`src/booking/pricing.ts`](../../src/booking/pricing.ts).

## Sesión y requisitos comunes

Las rutas privadas requieren `Authorization: Bearer <Firebase ID token>`. El servidor verifica el token con comprobación de revocación y obtiene de él el UID, correo verificado y permisos. El cliente no envía su UID, rol ni propietario. Los clientes solo acceden a sus documentos por UID; el personal usa la política verificada existente. No hay vinculación automática de reservas por correo.

El correo debe estar verificado, salvo para actualizar el propio perfil con `PATCH /profile` durante el registro. La verificación se hace con Firebase Auth existente, fuera de esta API.

Antes de **cada escritura**, el adaptador conectado realiza `GET /api/booking/config` con `credentials: 'same-origin'` y `cache: 'no-store'`. Esta ruta existente crea o renueva la cookie `kraken_capture` firmada, `HttpOnly`, `SameSite=Strict`, con una hora de vigencia y `Secure` en HTTPS. Su respuesta no usa el envoltorio `data` del panel. No debe leerse ni copiarse la cookie desde JavaScript.

Las escrituras del panel requieren:

- `Origin` exactamente igual al origen configurado por el servidor y cookie de captura válida. Esta API privada no admite la compatibilidad de Origin ausente de otras rutas existentes.
- `Content-Type: application/json`, cuerpo de hasta 32 KiB y `Idempotency-Key` de 8–160 caracteres: letras, números, `.`, `_`, `:`, `-`. Un UUID es válido.
- En las rutas marcadas **R**, `expectedRevision` entero positivo en el cuerpo y `If-Match: "<expectedRevision>"` con comillas literales.
- Solo los campos documentados. Las escrituras privadas están limitadas a 100 intentos por UID y hora.

Las respuestas son privadas, `Cache-Control: private, no-store`, `X-Robots-Tag: noindex, nofollow` y `Referrer-Policy: no-referrer`. El adaptador hace peticiones del mismo origen sin seguir redirecciones y descarta respuestas si cambia la cuenta Firebase.

## Rutas privadas

Todas las rutas de esta tabla parten de la base indicada. El éxito usa `{ "data": ... }`; las mutaciones que devuelven `null` deben ir seguidas de una recarga de `/dashboard`.

| Método y ruta | Cuerpo JSON | Éxito |
| --- | --- | --- |
| `GET /dashboard` | Sin cuerpo | `200`, `DashboardData` |
| `PATCH /profile` | `{input:{name,phone,locale}}` | `200`, `null` |
| `POST /properties` | `{input: PropertyInput}` | `200`, `Property` |
| `PATCH /properties/:id` **R** | `{input: PropertyInput,expectedRevision}` | `200`, `Property` |
| `POST /properties/:id/archive` **R** | `{expectedRevision}` | `200`, `null` |
| `POST /quotes` | `QuoteInput` | `200`, `Quote` |
| `POST /bookings` | `BookingRequest` | `200`, `Booking` inicial |
| `POST /bookings/:id/checkout` **R** | `{expectedRevision}` | `200`, `Checkout` |
| `POST /bookings/:id/accept-proposal` **R** | `{expectedRevision}` | `200`, `null` |
| `POST /bookings/:id/messages` | `{text}` | `200`, `null` |
| `POST /admin/bookings/:id/actions` **R** | `{expectedRevision,action}` | `200`, `null`; devolución: `202`, `null` |

Los identificadores de ruta admiten letras, números, `_` y `-`, de 1–128 caracteres. Archivar una vivienda es lógico; no borra snapshots históricos. No existen rutas de borrado ni endpoints individuales de lectura de viviendas/reservas: la lectura está en `/dashboard`.

## Datos de entrada y respuestas

`locale`: `de | en | es | fr | it | pt`. Los importes son enteros en céntimos de CHF; `null` significa que todavía no existe un precio confirmado. El cliente no calcula ni decide importes cobrables.

**Perfil:** nombre de 2–120 caracteres; teléfono de hasta 40, vacío permitido para completar el registro. Solicitar una reserva exige un teléfono válido de 7–40 caracteres. El correo procede del token y no se edita aquí.

**PropertyInput:** `name`, `type` (`apartment | house`), `street`, `number`, `postalCode`, `city`, `rooms`, `areaM2`, `bathrooms`, `floor`, `elevator`, `fragranceFree`, `pets`, `notes`, `favoriteService`. La vivienda exige código postal suizo de cuatro cifras, habitaciones positivas en incrementos de 0,5, superficie positiva y baños enteros no negativos. Los tres campos de características son booleanos. El servidor asigna `id`, `ownerId`, `revision` y `archived`.

**QuoteInput:** `{propertyId,service,scope,locale}`. Servicios: `windows | regular | deep | moveout | moving | construction`. `scope` contiene `{extras:string[],notes:string,selection?:BookingSelection}`. Solo regular/deep admiten los IDs `oven` y `fridge` en `extras`; deben coincidir con la selección explícita. Las demás cantidades, cuando existan, van en la selección real del motor.

`Quote` devuelve `{id,price:{totalCents,currency:"CHF",pricingVersion},expiresAt,propertyRevision,requiresReview,isTest}`. Caduca a los 30 minutos y congela la vivienda y su revisión. Una vivienda modificada requiere una nueva cotización.

- Regular/deep sin horas y alcance completos, o ventanas sin cantidades, quedan sin precio y requieren revisión.
- `construction` conserva su identidad de fin de obra. Con selección explícita se valida la calculadora real y `areaM2` debe coincidir con la vivienda. Sin selección se conserva únicamente el servicio y la superficie real: `totalCents:null`, revisión, sin inventar modo, horas ni extras.
- Mudanzas siempre requieren revisión. Fin de alquiler puede usar las medidas reales de la vivienda y los extras explícitos disponibles.
- Un código postal no promete cobertura ni disponibilidad. Fuera de zona se acepta la solicitud y queda revisión interna.

**BookingRequest:** `QuoteInput` más `{quoteId,requestedStart,termsVersion,acceptTerms:true}`. El alcance, idioma, vivienda y revisión deben coincidir con la cotización vigente. `termsVersion` se obtiene de `/api/booking/config`; la versión actual es `kraken-agb-2026-11-28-v3`. Las fechas son ISO con zona explícita, validadas como cita futura por el motor existente en `Europe/Zurich`, sin ajustes silenciosos.

**DashboardData:** `{session,customers,properties,bookings,messages,audit,capabilities}`. `session.uid` es la cuenta verificada. El cliente recibe solo sus datos; el personal recibe los registros autorizados. Los snapshots de vivienda, alcance, idioma, presupuesto inicial y condiciones no cambian al editar el perfil o vivienda.

La respuesta del personal puede añadir `contactEnquiries`, una lista de consultas de `contact_messages` con campos públicos del formulario, ID real y fecha/referencia histórica cuando existen. Los clientes no consultan ni reciben esta colección. Es una bandeja de lectura, separada de reservas, caja y entrega de correos; sus enlaces `mailto:`/`tel:` no envían automáticamente ni registran respuesta. Sin referencia, fecha, canal o servicio históricos se devuelve `null`/vacío, sin inventarlos. Se aplica el mismo límite explícito de 500 documentos. El campo es opcional para conservar compatibilidad con clientes y fixtures anteriores.

En cada `Booking`, `price` es el presupuesto inicial; `confirmedPrice` es el importe completo confirmado o propuesto. Incluye fechas solicitada/confirmada/propuesta, revisiones, importes verificados `paidCents`/`refundedCents`, `isTest`, `legacy`, `requiresCustomerAcceptance`, `billingMode`, periodo mensual si existe y `refundableAllowanceCents` calculado por servidor. No inferir aceptación solo de `confirmedPrice`: una propuesta puede mostrar ese importe y seguir pendiente.

Estados de reserva: `requested | date_proposed | confirmed | in_progress | completed | cancelled`. Pago: `not_requested | awaiting_payment | processing | paid | failed`. Devolución: `none | review | processing | partial | refunded | failed`. Disputas y contracargos se muestran como pago en revisión (`processing`), sin habilitar otro cobro.

`Checkout`: `{url:string|null,isTest:boolean,message:string}`. Una URL permite abrir el gateway existente; no acredita cobro. `url:null` indica que hay que revisar el resultado y no iniciar otra operación a ciegas. Solo la verificación Payrexx modifica el dinero registrado.

## Capacidades y orígenes de pago

`capabilities` incluye `allowedCheckoutOrigins`, `emailReady`, `paymentReady`, `messages`, `emailReplies`, `payments` y `refunds`. Son capacidades del runtime, no permisos concedidos al cliente ni prueba de entrega/pago.

Los orígenes se derivan de la instancia Payrexx validada configurada en servidor: orígenes HTTPS exactos de esa instancia en `.payrexx.com` y `.payrexx.ch`, o lista vacía si no está disponible. El adaptador incorpora la lista recibida al cargar `/dashboard`, exige HTTPS y rechaza credenciales en URL y orígenes distintos. No añadir dominios comodín ni inferir una instancia desde datos del cliente. El modo conectado de la interfaz rechaza respuestas TEST de cotización/checkout; TEST no debe usarse para un cobro real.

## Acciones de personal

Cada acción va en `action`, con revisión y clave idempotente del encabezado comunes:

| `action.type` | Campos adicionales | Condición y efecto |
| --- | --- | --- |
| `confirm` | `confirmedStart,totalCents,billingPeriod?` | Confirma disponibilidad e importe completo. Si cambia fecha, precio o periodo, exige aceptación del propietario antes del checkout. |
| `propose_date` | `proposedStart,message` | Siempre exige aceptación. En mensual conserva el periodo aceptado solo si contiene la nueva fecha; de lo contrario requiere una confirmación completa con periodo. |
| `cancel` | `reason` | Registra cancelación y auditoría, sin simular ni ejecutar devolución automática. |
| `start` | Ninguno | Requiere pago íntegro verificado, aceptación vigente y ausencia de devolución pendiente. |
| `complete` | `actualHours,note` | Requiere inicio registrado y pago completo. Horas positivas en cuartos, máximo 744; guarda ejecución sin recalcular precio ni crear saldo extra. |
| `request_refund` | `amountCents,reason` | `202`: reserva un intento, no afirma devolución. Requiere derecho calculable y transacción original verificada. |
| `retry_message` | `messageId` | Solo rechazo de correo definitivo y sobre original seguro; nunca reenvía un resultado incierto. IDs de sistema pueden ser `mail:<jobId>`. |

`reason` admite 3–2000 caracteres; la nota hasta 2000, el mensaje de propuesta 1–2000 y los mensajes de conversación 1–4000. Los cuerpos no admiten campos adicionales.

Mensual: `billingPeriod:{start:"YYYY-MM-DD",end:"YYYY-MM-DD",visits:1..31}` pertenece a un único mes natural e incluye la cita. `totalCents` es el total íntegro del periodo y debe distribuirse en céntimos enteros entre las visitas indicadas; no hay multiplicador de cuatro semanas. Una selección regular sin frecuencia acordada no inventa una modalidad mensual.

Las propuestas no pueden modificarse después de iniciar checkout o cobrar. Una propuesta pendiente no se acepta por una segunda confirmación del personal: la acepta su propietario mediante `/accept-proposal`. Un alcance todavía sin precio no se puede aceptar para pagar.

Las devoluciones se limitan a la política contractual de cancelación o al crédito de una liquidación revisada ya existente. `refundableAllowanceCents:0` bloquea nuevas cantidades; `null`/ausente no concede autorización. Las reservas de devolución y resultados desconocidos bloquean nuevos intentos. El trabajador protegido reconcilia la operación original; no repite un POST incierto. Las rutas antiguas de operador rechazan mutaciones de reservas del panel con `DASHBOARD_ACTION_REQUIRED`.

## Conversación y entrega

Los mensajes quedan persistidos con autor e idioma de la reserva. Si no hay transporte real para la respuesta del personal, quedan `draft`. Estados: `draft | queued | sent | failed | unknown`; el tipo compartido admite `demo` por compatibilidad del paquete, pero el backend conectado no lo emite. `sent` significa aceptación del proveedor, no entrega en la bandeja. La lectura no expone HTML preparado, tokens de acceso ni credenciales del proveedor. Los avisos de sistema muestran título, idioma y estado del outbox real.

## Recuperación de acceso sin sesión

Estas dos rutas son públicas y también usan el envoltorio del panel:

| Ruta | Solicitud | Respuesta |
| --- | --- | --- |
| `GET /access/config` | Sin token | `200 {data:{enabled:boolean}}` |
| `POST /access-requests` | `{email,locale}` | `202 {data:{accepted:true}}` si el procesamiento está habilitado |

El POST exige Origin exacto, cookie de captura obtenida con `/api/booking/config`, JSON de hasta 1 KiB e `Idempotency-Key` de 16–128 letras, números, `_` o `-` (UUID válido). Límite: 10 intentos por IP/hora y 3 por correo/día. Se usa la identidad Firebase existente y el outbox real; cuenta ausente, desactivada o suprimida recibe la misma respuesta genérica, sin enviar en esos casos. `accepted` no asegura que exista la cuenta ni que haya llegado un correo.

`enabled:false` implica desactivar la solicitud en la UI. Infraestructura o bandera ausente devuelve `503`, no un envío simulado. La clave de acceso deduplica el trabajo del outbox; no usa la transacción comercial de idempotencia descrita abajo.

## Idempotencia, errores y límites

Las operaciones privadas guardan duraderamente actor, tipo de operación, clave y hash canónico del cuerpo junto con su resultado. Igual clave y cuerpo devuelve el resultado original, aunque después caduquen presupuesto/fecha o cambie una revisión. Igual clave con contenido diferente devuelve `IDEMPOTENCY_MISMATCH`. Cambiar el orden de claves JSON no crea una operación distinta. En checkout se conserva el mismo efecto y gateway; el resultado externo puede avanzar al reconciliarse.

Ante timeout o fallo de red, conservar la clave, consultar el estado y reintentar únicamente la misma intención. No crear una clave nueva para eludir un resultado desconocido. Una nueva revisión comercial requiere una intención y clave nuevas.

Los errores tienen la forma `{error:{code,message,fields}}`. La interfaz traduce por `code`; `message` es orientativo, no texto estable de negocio.

| HTTP | Códigos relevantes |
| --- | --- |
| `400` | `INVALID_BODY`, `INVALID_INPUT`, `INVALID_PROPERTY`, `INVALID_SELECTION`, `PROPERTY_SCOPE_MISMATCH`, `SCOPE_MISMATCH`, `UNSUPPORTED_EXTRAS`, `INVALID_DATE`, `INVALID_LOCALE`, `TERMS_REQUIRED`, `BILLING_PERIOD_REQUIRED`, `INVALID_IDEMPOTENCY_KEY` |
| `401 / 403` | `SESSION_REQUIRED`, `EMAIL_VERIFICATION_REQUIRED`, `FORBIDDEN`, `CSRF_REQUIRED` |
| `404` | `NOT_FOUND` (también propiedad ajena; no revela su existencia) |
| `409` | `REVISION_CONFLICT`, `IDEMPOTENCY_MISMATCH`, `QUOTE_EXPIRED`, `PROPERTY_CHANGED`, `QUOTE_SCOPE_MISMATCH`, `PROFILE_PHONE_REQUIRED`, `BOOKING_LOCKED`, `PROPOSAL_NOT_READY`, `PAYMENT_NOT_ALLOWED`, `GUEST_ACCEPTANCE_REQUIRED`, `LEGACY_BOOKING_READ_ONLY`, `START_NOT_ALLOWED`, `COMPLETE_NOT_ALLOWED`, `REFUND_IN_PROGRESS`, `INVALID_REFUND_AMOUNT`, guardas `EMAIL_*` de reenvío |
| `412 / 413 / 415 / 429` | Revisión/`If-Match` ausente o discordante; cuerpo excesivo; JSON requerido; límite de intentos |
| `503` | `DASHBOARD_UNAVAILABLE`, `PAYMENT_UNAVAILABLE`, `REFUND_UNAVAILABLE`, `DATASET_LIMIT_REACHED`; acceso público: `CUSTOMER_ACCESS_NOT_CONFIGURED`, `ACCESS_EMAIL_DISPATCH_UNAVAILABLE`, `ACCESS_UNAVAILABLE` |

Limitaciones concretas: v2 y anteriores son de solo lectura en el panel, sin migración financiera; reservas públicas v3 sin UID no admiten propuestas comerciales por esta API; snapshots históricos incompletos llevan `snapshotIncomplete` y no permiten presentar medidas desconocidas como reales; más de 500 documentos por consulta requiere paginación futura y falla explícitamente; no se hace envío/cobro ficticio si faltan capacidades. La caja excluye todas las reservas marcadas TEST. Detalles de persistencia y operación en [la guía de integración](../DASHBOARD_BACKEND_INTEGRATION_2026-11-28.md).
