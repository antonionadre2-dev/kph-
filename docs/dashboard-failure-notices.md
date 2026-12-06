# Avisos de fallo del área — control horario y publicación

## Problema y cambio preparado

La versión anterior reservaba un aviso por hora en el registro compartido, pero reutilizaba `stable-v1` para todos los envíos del mismo origen y modo. La deduplicación de 24 horas del proveedor impedía aceptar un segundo aviso al cumplirse la hora. El cambio se preparó y comprobó primero en TEST. La publicación posterior en producción se describe al final; conserva la conexión y el destinatario ya configurados.

El registro sigue reuniendo tres fallos de lectura dentro de cinco minutos. Cuando corresponde avisar, la misma transacción reserva `lastNoticeAt` y un UUID opaco `lastNoticeId`. La respuesta al monitor incluye ese ID y su instante `claimedAt`. Una reserva nueva solo puede existir al menos 60 minutos después de la anterior: no se usan divisiones del reloj que permitan otro envío al pasar de 12:59 a 13:01.

La clave del proveedor combina el origen/modo y el ID de esa reserva. Esto permite un nuevo aviso de otra hora, mientras un reintento de la misma envoltura conserva su clave y contenido. Asunto, texto y HTML son deterministas, sin horas variables, UID, datos de clientes ni detalles de las excepciones. El ID no acredita entrega ni aceptación bancaria: únicamente identifica un intento de aviso técnico.

El monitor exige un claim durable válido, con UUID, hora de diagnóstico coherente e instante entero exactamente igual al enviado al registro. Claims de proceso, incompletos, futuros, atrasados o con campos desconocidos no autorizan envío. El adaptador es una dependencia de servidor de confianza; no se añade una capacidad pública ni se pretende autenticar criptográficamente un adaptador de servidor inventado. Antes de llamar al remitente se vuelve a comprobar el reloj; una reserva suspendida durante más de un minuto o un reloj que retrocede se difieren sin liberar la reserva.

## Caída del registro y resultados inciertos

**Si el registro compartido no existe, falla o devuelve datos inválidos, no se envía correo.** El proceso conserva como máximo tres observaciones locales dentro de cinco minutos para indicar el umbral visto por ese proceso y responde internamente `deferred`. Esto no es una cola persistida ni una promesa de envío posterior. Al recuperarse el almacén se vuelve a contar mediante el registro durable y se respeta cualquier reserva previa.

La diferencia respecto al fallback anterior es explícita: durante una caída total de ese almacén, este protocolo no puede avisar por correo de la caída. Se elige no inventar otro identificador de envío ni duplicar avisos desde procesos que no puedan coordinarse. No se han contratado servicios ni añadido otro almacén, ejecutor o secreto para sustituirlo.

Un timeout, un resultado sin ID o un fallo del remitente conserva el límite horario ya reservado. No se genera una clave nueva para reintentar ni se borra la reserva; el resultado queda como desconocido. Una reserva de una hora posterior requiere de nuevo el umbral de fallos. La reserva limita intentos coordinados; no garantiza que el proveedor acepte o entregue un correo exactamente cada hora.

## Compatibilidad y activación pendiente

Se conserva `lastNoticeAt` de los registros anteriores aunque no tengan ID. Un valor futuro válido no se reinicia para conseguir un envío nuevo; un estado corrupto falla de forma conservadora. Los campos se guardan en el mismo documento privado de `kraken_dashboard_health`; no se añaden colecciones, índices, reglas, permisos, región, cuotas ni facturación.

Mientras coexistan versiones que todavía envíen con el fallback `stable-v1`, no se afirma un límite global entre ambos protocolos durante una caída del registro. La versión antigua puede enviar sin reserva compartida durante esa caída y sus envíos sin registro no quedan registrados. La coexistencia y las versiones que puedan seguir atendiendo peticiones se revisan antes de dar por cerrada la publicación. La primera publicación del contraste conservó la lógica anterior; la publicación posterior del monitor está documentada al final.

La integración genérica sigue exigiendo `DASHBOARD_FAILURE_ALERTS_ENABLED`, remitente configurado y destinatario permitido. En la revisión posterior, TEST dispone de una conexión separada descrita abajo. El handler sigue observando únicamente lecturas autenticadas que fallen durante la carga; los límites normales de mutaciones no generan estos avisos.

## Comprobaciones locales

Catorce pruebas pasan con el almacén en memoria y un remitente simulado con ventana de idempotencia de 24 horas:

- Tres fallos y una reserva por hora; otro aviso puede aceptarse antes de terminar el día, con contenido idéntico salvo su clave nueva.
- Reintento de la misma envoltura sin nueva aceptación del proveedor simulado; 30 instancias concurrentes del monitor producen una reserva y un envío.
- Límite móvil exacto de una hora, incluido el salto 12:59 → 13:01, y caducidad de las observaciones al cumplirse cinco minutos.
- Caída, procesos fríos y recuperación del registro sin duplicar un aviso anterior; no hay envíos ni cola inventada durante el fallback.
- Compatibilidad con `lastNoticeAt` anterior, valores futuros, estados corruptos, claims malformados y reloj inválido o suspendido.
- Timeout después de aceptación simulada y respuestas desconocidas sin reintento automático, clave nueva ni liberación del intervalo.
- Destinatario y origen restringidos; veinte lecturas normales no consumen el limitador de mutaciones; 503 y 429 conservan sus contratos.

Estas catorce pruebas locales no se conectan a Firebase, Resend o clientes reales ni envían correos. La aceptación simulada del proveedor no acredita entrega real. La comprobación conectada posterior se documenta por separado abajo.

## Preview publicada y límites de la comprobación

La primera versión sin conexión real del monitor se publicó desde `3cb1f3b15e43aa26e0c05e57f5346fce2c592794`, despliegue TEST `dpl_8b3MsApQTNCrWmx2zJJ3Xe9wNVhL`. El candidato y el alias superaron ocho rutas y los 90 recursos del frontend por SHA-256. La configuración indicaba modo TEST y correo genérico/pago no disponibles. Las API privadas mantuvieron el 401 sin sesión y la fixture local devolvió 410.

Pasaron TypeScript global, build y carga local del servidor y sus dependencias. En esa primera versión, las pruebas del protocolo usaron el registro y el remitente simulados, sin provocar una caída real ni activar la entrega del monitor en Resend. El cooldown limita reservas: si una llamada al proveedor se demora dentro del minuto permitido, dos llamadas podrían quedar separadas por menos de 60 minutos. No se promete un intervalo exacto entre entregas.

Las evidencias están en `outputs/dashboard-hourly-alerts-2026-12-06/` del espacio de trabajo padre: `reliability-tests.log`, `typecheck.log`, `hourly-build-proof.json`, `hourly-candidate-proof.json`, `hourly-alias-proof.json` y `release-state.json`. Rollback TEST: `dpl_GwjrorMAQ9B6hmr1QkiDpDdBGYFD`. La publicación simultánea de contraste en producción contiene solo CSS y conserva el servidor anterior.


## Conexión y entrega real de TEST · 6 de diciembre

La conexión posterior está en el commit `34c552742257bc9675e529fab90c6eabbc2448a3`, rama `codex/dashboard-alert-delivery-test-2026-12-06`, despliegue `dpl_F5hhz7K6hYaJcPhdvZJGXLz6HTki`. Está publicada en la preview estable `https://kpfm-chat-test-20261203.vercel.app`. La nueva bandera `KRAKEN_DASHBOARD_TEST_ALERTS_ENABLED=true` se añadió únicamente al entorno Preview del proyecto Vercel TEST, sin sustituir ninguna variable anterior. No se copió la clave del chat a `RESEND_API_KEY` ni se habilitó correo de reservas o pagos.

El transporte técnico usa la clave TEST existente de solo envío, fija `kraken-chat-test/(default)`, el origen canónico TEST y el único destinatario autorizado `antonionadre2@gmail.com`. Exige el prefijo `[TEST]`, remitente aprobado y clave de reserva válida; limita el tamaño del contenido y no sigue redirecciones. Respeta las supresiones tanto del chat como de reservas. Cualquier fallo al comprobar esas supresiones impide el envío. La conexión genérica del monitor también pasa ahora por su wrapper de supresión; este cambio sigue exclusivamente en TEST.

La prueba explícita `dashboard-alert-connected-test-smoke.mjs` creó solo un documento técnico aislado en `kraken_dashboard_health` de TEST, con tres fallos simulados y un identificador de ejecución. No creó encargos, usuarios ni facturas ni cambió reglas, índices, IAM, región o facturación. Antes del único POST a Resend se guardó el intento en disco; una ejecución que encuentre ese registro no vuelve a enviar. El mensaje dice claramente que es una prueba con fallos simulados y que no representa una incidencia real ni una solicitud de pago.

**Se envió un único correo real y se verificó su entrega en Resend y en INBOX de Gmail.** La primera respuesta quedó como desconocida porque el proveedor devolvió un identificador UUID v7 y el transporte inicial solo admitía v4. No se repitió el POST: la entrega se reconcilió con lectura del proveedor y del buzón. Se corrigió la validación de identificadores del proveedor para admitir UUID estándar, manteniendo UUID v4 estricto para las reservas internas. Una prueba de regresión conserva esa separación y rechaza IDs malformados. El registro original de resultado incierto se conserva sin reescribirlo como éxito.

Una segunda instancia del monitor dentro de otro proceso Node de comprobación respetó la reserva de TEST y no solicitó reenvío. Esto acredita la persistencia de esa reserva técnica; no se provocó un fallo deliberado del servicio publicado. Las pruebas locales cubren las instancias concurrentes y el intervalo horario sin enviar más correos. El límite sigue siendo de reservas, sin prometer instantes exactos de entrega.

Las 34 pruebas seleccionadas y TypeScript global pasan. El build contiene las mismas 90 piezas del frontend que la versión TEST anterior. El candidato y el alias superaron ocho rutas y los 90 hashes. Además, el acceso real de propietario y cliente TEST verificó sesión, dashboard y chat sin crear encargos ni enviar correos adicionales. La consulta de logs de ejecución no estuvo disponible y no se presenta como comprobación positiva de esos registros. La revisión de producción confirmó el recurso de entrada anterior y las configuraciones públicas de reservas y chat: no se publicó esta lógica en `krakenpfm.ch`.

Evidencias de esta fase: `outputs/dashboard-alert-delivery-test-2026-12-06/`, incluidos `tests.log`, `typecheck.log`, `real-mail/connected-test-mail-state.json`, `real-mail/provider-readback.json`, `real-mail/reconciliation.json`, `delivery-build-proof.json`, `delivery-candidate-proof.json`, `delivery-alias-proof.json`, `authenticated-runtime-proof.json`, `production-unchanged-proof.json` y `release-state.json`. Rollback TEST: `dpl_8b3MsApQTNCrWmx2zJJ3Xe9wNVhL`; para desactivar la conexión sin volver de versión basta retirar o apagar la bandera dedicada en Preview. En ese punto la revisión y activación de producción seguían pendientes; se completan en la publicación posterior descrita a continuación.


## Publicación de producción · 6 de diciembre

La versión pública incorpora únicamente el monitor horario y su conexión al wrapper que comprueba supresiones, desde `3c418e3c4b053d55d40a056ad33cce557fa46053` en la rama aislada `codex/dashboard-alerts-production-2026-12-06`. Su base es `19ce7ec8e54ce751f83737a48160c180d15fdcd6`, la versión pública exacta anterior. El diff tiene dos módulos de servidor y la prueba del protocolo; no incluye el transporte TEST, las mejoras intermedias de Payrexx ni el modelo bancario pendiente.

`DASHBOARD_FAILURE_ALERTS_ENABLED=true` ya existía en Production, con destinatario `antonionadre2@gmail.com` y remitente del dominio Kraken. Se consultaron únicamente esos tres ajustes de correo no secretos y los metadatos de las variables. No se extrajeron claves API ni se sustituyó ninguna variable de producción. El proveedor LIVE existente ya admite los identificadores UUID v7 de Resend. No hace falta un cron nuevo: el hook observa las lecturas autenticadas del dashboard cuando fallan durante la carga.

Despliegue publicado: `dpl_3vzLXASSU2c2Fbyxeet38kYZUPPv`, en `https://krakenpfm.ch`. Se creó y revisó como candidato de producción sin mover el dominio; después se promovió a los dominios públicos. El candidato superó once rutas y 26 recursos seleccionados, y el dominio público superó once rutas y los 89 recursos del frontend por SHA-256. El build exige que los 89 recursos y 211 HTML coincidan íntegramente con la versión pública anterior. Las proyecciones de configuración de reservas y chat conservan los mismos valores. Las API privadas siguen respondiendo 401 sin sesión.

Las catorce pruebas del protocolo y TypeScript global pasan en la fuente aislada. Diez pruebas adicionales comprueban las guardas del ayudante de compilación. La función contiene sus dependencias y supera la importación y salud local sin credenciales ni peticiones a proveedores. Se comprobó que el código compilado contiene `hourly-v2` y que ya no contiene `stable-v1`. Permanecen los dos cron previos y la misma configuración de región. El funcionamiento de entrega se probó en el entorno TEST descrito arriba; no se provocaron errores deliberados ni se mandaron avisos de ensayo desde producción.

El proyecto ya tenía protección Vercel `all_except_custom_domains`. Sus únicos dominios personalizados son `krakenpfm.ch` y `www.krakenpfm.ch`; este último redirige al primero. Se confirmó por API que el dominio principal apunta al nuevo despliegue. La URL directa de la versión anterior exige autenticación y se conserva para rollback. El timeout observado con `vercel inspect --json` de esa versión es de 300 segundos; el cierre de la comprobación espera ese plazo más quince segundos y vuelve a verificar dominio, redirección, salud y protección antigua. El resultado queda en `cutover-final-proof.json`. Esta revisión controla el tráfico público habitual; no se invocaron los endpoints privados del rollback mediante acceso privilegiado.

El monitor conserva las reservas antiguas. Un resultado incierto mantiene la reserva; si el registro compartido no está disponible no existe envío ni cola garantizada. Los datos de clientes no aparecen en estos avisos. No se cambiaron reglas, índices, IAM, cuotas o facturación de Firestore, ni datos bancarios, precios o pagos.

Evidencias: `outputs/dashboard-alerts-production-2026-12-06/`, incluidos `approved-source-scope.json`, `selected-public-mail-settings.json`, `current-production-alias.json`, `protection-and-domain-proof.json`, `old-function-duration.json`, `build-production-proof.json`, `compiled-monitor-proof.json`, `production-candidate-proof.json`, `production-live-proof.json`, `cutover-start-proof.json`, `cutover-final-proof.json` y `release-state.json`. Los ajustes seleccionados se guardan con permisos privados. Rollback: `dpl_Fm8rPniyooKNpiPStGMByhsK8Yuv`. Restaurarlo también restauraría el protocolo anterior; no debe darse por vigente el control horario nuevo tras una reversión.

Referencias operativas: [protección de despliegues de Vercel](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/vercel-authentication) y [duración e invocaciones pendientes de las funciones](https://vercel.com/docs/functions/configuring-functions/duration).
