# Fase 4 · área de cliente para revisión

Implementación autorizada el 5 de diciembre de 2026. Esta entrega es de TEST: la publicación de `krakenpfm.ch` sigue en la fase 3 (`b13a695`). El documento de trabajo exige revisar la preview y dar el visto bueno antes de publicar cada fase. La fase 5 no se inicia en esta entrega.

## Qué puede hacer el cliente

- Guardar hasta doce fotos por vivienda, desde cámara o galería, con etiqueta opcional. Cada foto tiene su propio progreso, cancelación, reintento y borrado. Las fotos se guardan al subirlas; no dependen de enviar una solicitud.
- Solicitar un servicio con las fotos de la vivienda ya seleccionadas, añadir otras o desmarcarlas. El encargo recibe copias independientes de las elegidas, con sus etiquetas; borrar el original no rompe el historial del encargo.
- Revisar vivienda, servicio, cantidades, extras, indicaciones y fotos antes de enviar. El asistente mantiene el foco, admite Escape y pide confirmación antes de descartar cambios. Se conserva un borrador por cuenta en la sesión de la pestaña durante un máximo de 24 horas; precios, autorizaciones, credenciales y aceptación de condiciones quedan fuera.
- Ver el siguiente paso del encargo y el progreso de solicitud, confirmación, pago y servicio. Consultar el importe de cancelación calculado por el servidor antes de confirmar. La cancelación requiere presupuesto vigente y revisión coincidente; no ejecuta una devolución bancaria automática.
- Pedir otra fecha mediante una petición al propietario. La cita y los importes actuales se mantienen hasta que Kraken la gestione.
- Ver el número de cliente, editar sus datos, solicitar el cambio de contraseña por el flujo de Kraken, elegir avisos opcionales por correo y volver a abrir el recorrido existente. La preferencia de avisos no desactiva comunicaciones contractuales de reservas y pagos.
- Solicitar borrar la cuenta mediante confirmación y verificación reciente de su propia identidad. Si la operación tarda o tiene un resultado incierto, se explica el estado y se permite continuar o comprobarlo, sin anunciar un borrado que no esté confirmado.
- Salir con confirmación, Cancelar con foco inicial y aviso rojo si hay algo sin enviar. Solo un cierre confirmado elimina los borradores y vuelve a la portada con el aviso correspondiente. Si falla el cierre, se conserva la identidad real y se muestra el error para reintentar.

Se conservan y comprueban la vinculación de encargos de invitado mediante el mismo correo verificado y la descarga autorizada de recibos PDF. No se transfieren encargos que ya pertenezcan a otra cuenta.

## Fotos, borrado y datos privados

La preparación en el navegador limita a 2000 px y convierte HEIC a JPEG. El servidor comprueba el contenido real, rechaza entradas superiores a 10 MB, vuelve a codificar la imagen y elimina EXIF y GPS. El almacenamiento sigue siendo privado, con referencias temporales firmadas y autorización en servidor. Las pruebas de ingestión usan imágenes sintéticas; no se han usado fotos de viviendas reales.

Borrar una vivienda o una cuenta elimina sus originales. Las copias de los encargos mantienen la retención aprobada de tres meses después del servicio. Los documentos y datos necesarios para contratos, pagos y facturación conservan sus reglas existentes; no se promete borrar registros que deban conservarse.

El borrado de cuenta registra una intención privada y bloquea nuevas escrituras. Antes de eliminar la identidad, vacía el chat por lotes para impedir que un token antiguo lea mensajes restantes. La eliminación de Firebase usa la identidad del propio usuario, recién verificada; no amplía permisos del servidor. Un resultado incierto se comprueba antes de intentar una nueva eliminación. El mantenimiento existente continúa tareas pendientes, pero nunca elimina una identidad ni mueve dinero por su cuenta.

La nueva configuración de cuenta y las intenciones de borrado usan `kraken_account_settings` y `kraken_account_deletions`, accesibles únicamente desde servidor. El identificador KD se obtiene del registro existente, sin crear un encargo ni renumerar clientes. Los avisos opcionales se sincronizan con la conversación que ya los controla. No hay migración masiva ni cambios de propietario.

## Nueva explicación de privacidad para aprobar

La siguiente adición se prepara en `/gdpr` en alemán, inglés, español, portugués, italiano y francés. Las seis versiones están en `src/account/request-draft-privacy-copy.ts` y en el informe visual de revisión. Se publicarán junto con el flujo tras el visto bueno.

> En el área de cliente, el borrador de una solicitud sin enviar se guarda para su cuenta en el almacenamiento de sesión de esta pestaña durante un máximo de 24 horas. Incluye la vivienda seleccionada, servicio, fecha, indicaciones y referencias de fotos, pero no contraseñas, tokens de acceso, datos de pago, precios calculados ni aceptación de condiciones. El borrador se elimina al enviarlo, descartarlo expresamente, cerrar sesión o cerrar la pestaña. Descartar el borrador no elimina las fotos ya guardadas en una vivienda.

## Comprobaciones y límites

Las evidencias de esta fase se guardan fuera del código en `outputs/dashboard-phase4-test-2026-12-05`: registros de pruebas, medidas de interfaz, comprobaciones HTTP y acceso privado a la preview. Las 24 capturas del recorrido y su registro están en `outputs/chat-production-release-2026-12-04/dashboard-phase4-review-evidence-2026-12-05`.

Resultado de cierre: 1658 pruebas registradas, 1645 aprobadas, 13 omitidas por sus dependencias externas y cero fallos. TypeScript y build terminan correctamente. El recorrido completo en Chrome con perfil aislado registra cero excepciones y cero peticiones externas; envía exactamente una solicitud TEST con dos copias de fotos. Se han medido anchos sin desbordamiento en 390×844, 844×390, 768×1024 y 1280×900. El contenido de Inicio mide 1388 px en vertical y 747 px en horizontal en esos móviles; estas medidas no incluyen el marco ni la banda de controles de TEST y no sustituyen la auditoría móvil final.

- Pruebas de permisos, UID distinto, correo no verificado, revisión concurrente, idempotencia y entradas manipuladas. Cancelación a ambos lados de los límites de 48 y 12 horas; ninguna llamada de devolución a Payrexx.
- Borrado por lotes, repetición segura, fallo de almacenamiento, fallo de autenticación, respuesta incierta y recuperación. Una configuración de borrado ausente desactiva esa acción sin impedir reservas y pagos.
- Fotos seleccionadas, selección vacía, máximo concurrente, aislamiento de clientes, borrado de originales y conservación independiente de copias del encargo; saneamiento y caducidad de accesos.
- SDK real contra emulador local: cuarenta intentos denegados en las dos nuevas colecciones privadas, para anónimo, clientes A/B y navegador del propietario. Leer, listar, crear, modificar y borrar quedan denegados. El emulador se ha detenido y las reglas no han cambiado.
- Interfaz real de React y pasarela HTTP real en memoria TEST, con autenticación, correos, geocodificación y servicios externos sustituidos por respuestas de prueba. Se comprueban seis idiomas, teclado, foco, errores, recuperación y tamaños móvil/escritorio.
- Los campos nativos de archivo ocultos mantienen su caja de 1 px frente a los estilos generales de formulario; no amplían el ancho del móvil. Cámara y galería conservan sus botones visibles de 44 px. Se comprueban también las viviendas y el asistente de solicitud, además de Inicio.
- Las pruebas que necesitan conexiones externas y no se ejecutan quedan identificadas como omitidas. La preview acredita el flujo con datos ficticios; no demuestra un envío real de correo, pago real ni eliminación de una cuenta real.

La comprobación física de cámara/HEIC y teclado en iPhone y Android queda para la revisión con dispositivos reales. Los objetivos finales de velocidad, altura de pantallas y valoración global corresponden a las fases posteriores y no se declaran alcanzados aquí.

También queda por validar la operación contra Auth y almacenamiento reales con una cuenta TEST dedicada y revisar las conexiones existentes de correo y mantenimiento al preparar producción. El flujo local y la preview aislada sustituyen esos servicios: no se presentan como una prueba de sus cuentas reales.

## Configuración pendiente y publicación

Firestore remoto queda pendiente por indicación expresa: no se cambian cuota, facturación, región, reglas ni índices. No se modifican precios, calculadora, condiciones generales ni configuración de Payrexx, Resend, Supabase o Cloudflare.

El borrado de cuenta requiere que la identidad de Firebase y su clave pública existente correspondan al mismo proyecto; si no puede verificarse, se desactiva de forma segura. No hace falta una clave privada nueva ni ampliar IAM. Las tareas de limpieza aprovechan el mantenimiento ya existente; esta fase no crea un nuevo reloj ni otro servicio de pago.

La preview se despliega únicamente en el proyecto TEST ya existente, en una dirección independiente, con entrada temporal privada y datos sintéticos en memoria. No sustituye la web ni su alias de producción. No introduzca contraseñas, fotos o datos personales reales en ella. Los datos de prueba pueden reiniciarse.

Inicio local explícito: `node --import tsx scripts/dashboard-phase4-test-server.ts --start --port 4360`. La autenticación y las etiquetas TEST de esa preview son herramientas de revisión; no se incorporan a la aplicación de producción.

## Archivos de esta fase

- `components/App.tsx`
- `components/Auth.tsx`
- `components/account/AccountDashboard.tsx`
- `components/account/ConfirmSignOut.tsx`
- `components/account/CustomerAccountSettings.tsx`
- `components/account/CustomerBookingProgress.tsx`
- `components/account/CustomerCancellation.tsx`
- `components/account/CustomerDashboard.tsx`
- `components/account/CustomerModal.tsx`
- `components/account/PropertyPhotos.tsx`
- `components/account/SignedOutNotice.tsx`
- `components/account/account-settings-copy.ts`
- `components/account/account-settings.css`
- `components/account/chat/ChatThread.tsx`
- `components/account/customer.css`
- `components/account/onboarding/KrakenOnboarding.tsx`
- `components/account/phase4-copy.ts`
- `components/account/property-photos-copy.ts`
- `components/account/property-photos.css`
- `components/account/sign-out-copy.ts`
- `components/account/sign-out.css`
- `docs/dashboard-phase4-review.md`
- `scripts/dashboard-phase4-test-server.ts`
- `server/account-maintenance.ts`
- `server/booking-customer-action-email.ts`
- `server/booking-media-snapshots.ts`
- `server/booking.ts`
- `server/chat-integration.ts`
- `server/chat-media-ingest.ts`
- `server/chat-media-routes.ts`
- `server/chat-media-service.ts`
- `server/chat-service.ts`
- `server/chat-store.ts`
- `server/dashboard-account-deletion.ts`
- `server/dashboard-account.ts`
- `server/dashboard-customer-actions.ts`
- `server/dashboard-domain.ts`
- `server/dashboard-service.ts`
- `server/dashboard-store.ts`
- `server/dashboard.ts`
- `server/property-media-capacity.ts`
- `server/property-media-cleanup.ts`
- `src/account/draft-privacy-copy.ts`
- `src/account/request-draft-privacy-copy.ts`
- `src/account/sign-out-notice.ts`
- `src/auth/account-security.ts`
- `src/auth/session.ts`
- `src/chat/client.ts`
- `src/chat/property-photo.ts`
- `src/chat/types.ts`
- `src/dashboard/connected.ts`
- `src/dashboard/http.ts`
- `src/dashboard/request-draft.ts`
- `src/dashboard/types.ts`
- `src/dashboard/unsaved.ts`
- `tests/account-maintenance.test.ts`
- `tests/account-security-actions.test.ts`
- `tests/auth-session.test.ts`
- `tests/booking-initialization-diagnostics.test.mjs`
- `tests/booking-media-snapshots.test.ts`
- `tests/chat-locale.test.ts`
- `tests/chat-media-free.test.ts`
- `tests/chat-media.test.ts`
- `tests/dashboard-connected.test.ts`
- `tests/dashboard-phase4-backend.test.ts`
- `tests/dashboard-phase4-fixture.test.ts`
- `tests/dashboard-phase4-review.browser.mjs`
- `tests/dashboard-phase4-ui.test.mjs`
- `tests/dashboard-request-draft.test.ts`
- `tests/fixtures/dashboard-phase4-connected-adapter.ts`
- `tests/fixtures/dashboard-phase4-review-auth.ts`
- `tests/fixtures/dashboard-phase4-review.html`
- `tests/fixtures/dashboard-phase4-review.tsx`
- `tests/helpers/dashboard-phase4-review-runtime.ts`
