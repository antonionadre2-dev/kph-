# Avisos de fallo del área — revisión horaria en TEST

## Problema y cambio preparado

La versión anterior reservaba un aviso por hora en el registro compartido, pero reutilizaba `stable-v1` para todos los envíos del mismo origen y modo. La deduplicación de 24 horas del proveedor impedía aceptar un segundo aviso al cumplirse la hora. El cambio se prepara y comprueba en TEST; no modifica la conexión, el destinatario ni la activación del correo de producción.

El registro sigue reuniendo tres fallos de lectura dentro de cinco minutos. Cuando corresponde avisar, la misma transacción reserva `lastNoticeAt` y un UUID opaco `lastNoticeId`. La respuesta al monitor incluye ese ID y su instante `claimedAt`. Una reserva nueva solo puede existir al menos 60 minutos después de la anterior: no se usan divisiones del reloj que permitan otro envío al pasar de 12:59 a 13:01.

La clave del proveedor combina el origen/modo y el ID de esa reserva. Esto permite un nuevo aviso de otra hora, mientras un reintento de la misma envoltura conserva su clave y contenido. Asunto, texto y HTML son deterministas, sin horas variables, UID, datos de clientes ni detalles de las excepciones. El ID no acredita entrega ni aceptación bancaria: únicamente identifica un intento de aviso técnico.

El monitor exige un claim durable válido, con UUID, hora de diagnóstico coherente e instante entero exactamente igual al enviado al registro. Claims de proceso, incompletos, futuros, atrasados o con campos desconocidos no autorizan envío. El adaptador es una dependencia de servidor de confianza; no se añade una capacidad pública ni se pretende autenticar criptográficamente un adaptador de servidor inventado. Antes de llamar al remitente se vuelve a comprobar el reloj; una reserva suspendida durante más de un minuto o un reloj que retrocede se difieren sin liberar la reserva.

## Caída del registro y resultados inciertos

**Si el registro compartido no existe, falla o devuelve datos inválidos, no se envía correo.** El proceso conserva como máximo tres observaciones locales dentro de cinco minutos para indicar el umbral visto por ese proceso y responde internamente `deferred`. Esto no es una cola persistida ni una promesa de envío posterior. Al recuperarse el almacén se vuelve a contar mediante el registro durable y se respeta cualquier reserva previa.

La diferencia respecto al fallback anterior es explícita: durante una caída total de ese almacén, este protocolo no puede avisar por correo de la caída. Se elige no inventar otro identificador de envío ni duplicar avisos desde procesos que no puedan coordinarse. No se han contratado servicios ni añadido otro almacén, ejecutor o secreto para sustituirlo.

Un timeout, un resultado sin ID o un fallo del remitente conserva el límite horario ya reservado. No se genera una clave nueva para reintentar ni se borra la reserva; el resultado queda como desconocido. Una reserva de una hora posterior requiere de nuevo el umbral de fallos. La reserva limita intentos coordinados; no garantiza que el proveedor acepte o entregue un correo exactamente cada hora.

## Compatibilidad y activación pendiente

Se conserva `lastNoticeAt` de los registros anteriores aunque no tengan ID. Un valor futuro válido no se reinicia para conseguir un envío nuevo; un estado corrupto falla de forma conservadora. Los campos se guardan en el mismo documento privado de `kraken_dashboard_health`; no se añaden colecciones, índices, reglas, permisos, región, cuotas ni facturación.

Mientras coexistan versiones que todavía envíen con el fallback `stable-v1`, no se afirma un límite global entre ambos protocolos durante una caída del registro. La versión antigua puede enviar sin reserva compartida durante esa caída y sus envíos sin registro no quedan registrados. Antes de activar esta revisión en producción deben revisarse esa coexistencia y las versiones que puedan seguir atendiendo peticiones. La publicación del contraste conserva la lógica anterior; esta corrección horaria permanece separada en TEST.

La integración existente solo activa el monitor con `DASHBOARD_FAILURE_ALERTS_ENABLED`, remitente configurado y destinatario permitido. En TEST conserva la lista de destinatarios TEST y en LIVE los destinatarios de propietario ya autorizados. Esta revisión no cambia esos ajustes ni manda correos para probarlos. El handler sigue observando únicamente lecturas autenticadas que fallen durante la carga; los límites normales de mutaciones no generan estos avisos.

## Comprobaciones locales

Catorce pruebas pasan con el almacén en memoria y un remitente simulado con ventana de idempotencia de 24 horas:

- Tres fallos y una reserva por hora; otro aviso puede aceptarse antes de terminar el día, con contenido idéntico salvo su clave nueva.
- Reintento de la misma envoltura sin nueva aceptación del proveedor simulado; 30 procesos concurrentes producen una reserva y un envío.
- Límite móvil exacto de una hora, incluido el salto 12:59 → 13:01, y caducidad de las observaciones al cumplirse cinco minutos.
- Caída, procesos fríos y recuperación del registro sin duplicar un aviso anterior; no hay envíos ni cola inventada durante el fallback.
- Compatibilidad con `lastNoticeAt` anterior, valores futuros, estados corruptos, claims malformados y reloj inválido o suspendido.
- Timeout después de aceptación simulada y respuestas desconocidas sin reintento automático, clave nueva ni liberación del intervalo.
- Destinatario y origen restringidos; veinte lecturas normales no consumen el limitador de mutaciones; 503 y 429 conservan sus contratos.

Estas pruebas no se conectan a Firebase, Resend o clientes reales. No se han enviado correos, modificado datos remotos ni ejecutado una prueba de entrega a buzón. La aceptación simulada del proveedor no acredita entrega real.

## Preview publicada y límites de la comprobación

El código de esta revisión está en `3cb1f3b15e43aa26e0c05e57f5346fce2c592794`, despliegue TEST `dpl_8b3MsApQTNCrWmx2zJJ3Xe9wNVhL`, accesible desde `https://kpfm-chat-test-20261203.vercel.app`. El candidato y el alias superaron ocho rutas y los 90 recursos del frontend por SHA-256. La configuración sigue indicando modo TEST y correo genérico/pago no disponibles; el proveedor de correo del chat es una conexión separada y no se utiliza para activar estos avisos. Las API privadas mantienen el 401 sin sesión y la fixture local devuelve 410.

Pasaron TypeScript global, build y carga local del servidor y sus dependencias. Las pruebas del protocolo usan el registro y el remitente simulados; no se ha provocado una caída real ni activado o probado la entrega de este monitor en Resend. El cooldown limita reservas: si una llamada al proveedor se demora dentro del minuto permitido, dos llamadas podrían quedar separadas por menos de 60 minutos. No se promete un intervalo exacto entre entregas.

Las evidencias están en `outputs/dashboard-hourly-alerts-2026-12-06/` del espacio de trabajo padre: `reliability-tests.log`, `typecheck.log`, `hourly-build-proof.json`, `hourly-candidate-proof.json`, `hourly-alias-proof.json` y `release-state.json`. Rollback TEST: `dpl_GwjrorMAQ9B6hmr1QkiDpDdBGYFD`. La publicación simultánea de contraste en producción contiene solo CSS y conserva el servidor anterior.
