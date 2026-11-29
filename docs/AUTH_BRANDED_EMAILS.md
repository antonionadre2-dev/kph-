# Correos de acceso con identidad Kraken

Esta integración envía únicamente verificación del correo y restablecimiento de contraseña. No cambia sesiones, permisos de cliente/administrador, pagos ni acceso mediante enlace.

## Configuración y activación

`AUTH_BRANDED_EMAILS_ENABLED` está desactivado si no vale exactamente `true`. Activarlo únicamente en el entorno de producción previsto después de comprobar los permisos y un envío real autorizado.

Reutiliza la cuenta de servicio Firebase, el acceso a la base de datos, `BOOKING_TOKEN_SECRET`, la clave Resend de solo envío y la lista de supresiones ya existentes. No necesita nuevas credenciales. Envía como `Kraken PFM <noreply@krakenpfm.ch>` con respuesta a `kai@krakenpfm.ch`; el dominio/remitente debe estar verificado en Resend.

La cuenta de servicio necesita `firebaseauth.users.sendEmail` para generar los códigos mediante Firebase Admin SDK. La lectura y validación revocada de identidades usa el permiso existente `firebaseauth.users.get`. Este cambio no concede permisos y no requiere `users.update`, `users.delete`, un rol de administrador ni habilitar Identity Platform/TOTP.

La configuración pública comprueba flag, origen fijo de producción, transporte, almacenamiento, secreto, proyecto Auth y métodos del SDK, además de un planificador compatible con el ciclo de vida de Vercel. No prueba por sí misma la política IAM ni la entrega en el buzón. Esas dos comprobaciones deben realizarse al activar.

## Contrato

- `GET /api/account/auth-email/config`: `{enabled, provider}`.
- `POST /api/account/auth-email/reset`: `{email, language}`.
- `POST /api/account/auth-email/verify`: `{language}` y un ID token Firebase en `Authorization: Bearer …`. El destinatario procede únicamente de esa identidad y se vuelve a comprobar al enviar.
- Ambos POST requieren JSON, `Origin: https://krakenpfm.ch`, la captura CSRF emitida por `/api/booking/config` y una cabecera `Idempotency-Key` de 16–128 caracteres permitidos. El navegador obtiene primero esa configuración con sus cookies del mismo origen.
- Un trabajo registrado devuelve `202 {accepted:true}`. En reset, destinatarios inexistentes, deshabilitados, suprimidos y limitados por correo reciben la misma respuesta. La consulta de cuenta y el proveedor se ejecutan después de la respuesta.
- Límite persistente: diez solicitudes nuevas por IP/hora, tres por destinatario/hora y cinco por destinatario/día, compartidos entre los dos propósitos. Repetir exactamente un intento conserva su identidad y no consume otro envío. Los límites por destinatario no revelan si existe una cuenta.

## Seguridad y recuperación

El trabajo guarda propósito, destinatario, idioma e identidad del intento. **Nunca guarda el código de acción, enlace de acción, contraseña ni cuerpo del correo**. Los límites y las identidades opacas usan HMAC con separación de propósito. Las reglas actuales niegan acceso cliente a las nuevas colecciones `kraken_auth_email_outbox` y `kraken_auth_email_rates`.

El código solo se genera al consumir el trabajo. Se valida HTTPS, dominio/ruta Firebase permitidos, clave del proyecto, modo y formato del código. Se descarta cualquier continuación y se construye una URL fija `https://krakenpfm.ch/auth/action` con el idioma elegido. No hace falta modificar la URL de acción de las plantillas nativas de Firebase. Firebase sigue validando y consumiendo los códigos; no se inventa su duración.

El intento de entrega caduca a los quince minutos. Ese plazo limita la cola, no la validez de Firebase. Un fallo definitivo y transitorio puede reintentarse hasta tres veces; cada intento genera su propio código y su propia clave de proveedor. El trabajo inicial dispone de reintentos cortos dentro del ciclo de vida del servidor. Los resultados inciertos del transporte pasan a `delivery_unknown` y no se reenvían automáticamente. Las interrupciones anteriores al transporte pueden recuperarse con el mismo intento; una concesión antigua no puede enviar después de ser reemplazada.

El mantenimiento de reservas recupera esta cola después de procesar los correos de servicios/pagos y siempre dentro del presupuesto restante. Al ser diario, no garantiza recuperar un fallo dentro de los quince minutos: un visitante puede solicitar otro intento desde la pantalla. Los fallos de esta cola no cancelan el procesamiento anterior de reservas.

El mantenimiento también elimina, tras releerlos en una transacción, hasta veinte trabajos elegibles y veinte límites elegibles por ejecución. Los trabajos son elegibles a los siete días y los límites un día después de cerrar su ventana. Esta limpieza no depende de una política Firestore TTL; un volumen acumulado puede requerir varias ejecuciones. No se promete un borrado exacto al cumplirse siete días.

## Comprobaciones automatizadas

`node --import tsx --test tests/auth-branded-email.test.ts tests/sign-in-help.test.ts`

Incluye seis idiomas para los dos mensajes, respuesta neutral antes de consultar cuentas, esquema/CSRF/sesión, límites, repetición, enlaces inseguros, fallos IAM, caducidad y aceptación incierta. Tres pruebas ejecutan el adaptador Firestore real sobre una fixture transaccional para concesiones en competencia, resultados antiguos y limpieza con renovación concurrente. Son pruebas aisladas: no acreditan entrega real, políticas IAM reales ni un emulador/cloud Firebase.
