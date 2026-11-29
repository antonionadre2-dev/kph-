# Entrega de cuentas y panel de Kraken

Implementación sobre la versión publicada `c450382`, preparada para revisión y pruebas. La web pública conserva su configuración de cobros reales. Esta entrega no aplica cambios de permisos, reglas ni datos de clientes en producción.

## Funciones implementadas

- Recuperación de contraseña con respuesta neutral, cola privada y enlace de un uso de sesenta minutos. El acceso por correo tiene un enlace de un uso de quince minutos. Ambos se anuncian únicamente cuando sus interruptores y servicios están configurados.
- Registro con teléfono, privacidad, contraseña de ocho caracteres y control para mostrarla. Acceso a la cuenta desde cabecera, menú móvil y pie, con seis idiomas.
- Confirmación de invitado con registro preparado. La vinculación de encargos exige correo verificado y nunca toma registros de otro usuario. Las viviendas incompletas conservan la dirección real y exigen completar las medidas antes de cotizar.
- Sesiones propias de treinta días para clientes y doce horas para administración. Cinco intentos fallidos de contraseña por correo e IP en quince minutos. Cierre de todas las sesiones y segundo paso TOTP obligatorio para administrar.
- Preferencias de vivienda, extras del catálogo, zonas y prioridades editables. Cancelación con importe calculado en servidor, solicitud de cambio de fecha, vencimiento y recibo privado en PDF.
- Exportación de datos y borrado separado por configuración. Se bloquea el borrado ante encargos, devoluciones, correos programados o activos externos pendientes de resolver. Los documentos financieros necesarios se conservan con acceso público revocado y datos reducidos. Las eliminaciones confirmadas pendientes del proveedor se pueden completar de forma idempotente desde el mantenimiento.
- Registro confirmado de transferencia o factura QR, recordatorios, alertas de vencimiento y de servicios de mañana sin pagar, caja mensual y CSV. Notas internas privadas, WhatsApp preparado sin envío automático y archivo de TEST sin eliminación.
- Recibos asociados al importe del evento y adjuntos en los correos. Las cantidades históricas sin fecha verificable quedan sin asignar a un mes.

La calculadora incorpora los accesos de cuenta y vivienda guardada. Las tarifas, el motor de precios y los documentos de condiciones permanecen en su versión de referencia.

## Verificación

La compilación y TypeScript pasan. La suite general termina con 997 pruebas correctas y 19 omitidas por requerir un entorno explícito; las 13 de esta entrega que usan Firebase local se ejecutaron por separado y pasan sin omisiones. Se mantienen seis comprobaciones antiguas de reglas fuera de esa corrida; la nueva prueba de reglas valida las restricciones actuales de administrador y las colecciones privadas.

La lista completa de archivos está en [ACCOUNT_WORKFLOWS_FILES.md](ACCOUNT_WORKFLOWS_FILES.md).

Los resultados finales y las listas de archivos se adjuntan en el directorio de entrega local `outputs/account-workflows-2026-11-29`. Las pruebas de Firebase exigen explícitamente los emuladores de `demo-kraken-account-workflows`, sin credenciales reales. Los recorridos de interfaz del propietario utilizan una muestra local señalada como TEST; no representan pagos Payrexx efectuados.

Se comprobó el registro móvil, la verificación del correo local, el guardado de vivienda y la precarga de preferencias. La recuperación de contraseña se completó con un correo capturado localmente en español. Hay capturas de cancelación en alemán y español y del registro manual de pago. El navegador dejó de estar disponible antes de completar toda la matriz visual: el escritorio de acceso y los recorridos posteriores de viviendas parciales requieren una nueva pasada visual. Las capturas conservan un manifiesto de sus dimensiones reales.

Las pruebas automatizadas verifican los tres tramos de cancelación, límites y concurrencia, permisos, aislamiento entre usuarios, recibos, caja, importación parcial, exportación y borrado. Los recorridos HTTP con Firebase local incluyen alemán, español y adopción de invitado; sus tiempos corresponden a llamadas del servidor, no al tiempo de una persona usando la página.

## Estado de producción

La comprobación pública final devuelve `mode: live`, `paymentReady: true`, `emailReady: true` y acceso por enlace desactivado en ambos puntos de configuración existentes. Mensajes internos y devoluciones permanecen configurados como en la auditoría inicial; no se modificaron sus interruptores. La disponibilidad del proveedor para un reembolso real no se ha probado en esta entrega.

Los interruptores nuevos de seguridad, recuperación, enlace al correo y borrado requieren despliegue y configuración. Las reglas reforzadas de Firestore se entregan como código, sin publicar. Los cuatro encargos TEST indicados por el propietario permanecen intactos.

| Función | Estado al cerrar la revisión |
|---|---|
| Pagos Payrexx | `live`; pago disponible según la configuración pública |
| Enlace por correo | Desactivado en los dos puntos de configuración públicos |
| Mensajes internos | Configurados como activos en la versión auditada; sin cambios |
| Devoluciones | Configuradas como activas; permiso efectivo de reembolso del proveedor sin probar |
| Respuestas por correo | Configuradas como activas; `emailReady: true`; sin enviar correos reales en esta entrega |
| Nueva seguridad y borrado | Código de revisión sin activar en producción |

## Cambios previstos en la base de datos

No se ejecutó una migración ni una escritura de esta entrega en la base de datos de producción. Los campos nuevos son opcionales para leer registros anteriores. Los datos de las pruebas se crearon en emuladores locales y se limpiaron por sus identificadores sintéticos.

- Nuevas colecciones privadas `kraken_account_security` y `kraken_account_auth_outbox`: sesiones y versiones de revocación, intentos, pruebas de contraseña, capacidades de un uso y cola de correo. Las capacidades del proveedor se cifran; los identificadores sensibles se derivan con HMAC. La caducidad se comprueba en servidor y no implica borrado físico instantáneo.
- Nueva colección privada `kraken_account_deletions`: estado duradero del borrado confirmado, identificador HMAC del usuario y barrera contra escrituras concurrentes. El mantenimiento puede terminar una eliminación de identidad ya autorizada; nunca inicia borrados por su cuenta.
- Nueva colección privada `kraken_dashboard_customer_notes`: nota interna por cliente, revisión y autoría. Nunca se incluye en la respuesta del cliente.
- `kraken_dashboard_properties`: preferencias de limpieza, selección del catálogo, zonas, frecuencia y prioridades. Las importaciones de invitado guardan el origen y los campos incompletos; no se pueden cotizar hasta completarlas.
- `kraken_bookings`: historial de pagos manuales y fecha verificable de cobro; solicitud de cambio de fecha, vista previa de cancelación, nota interna y archivo TEST dentro de `dashboard`. Los avisos de vencimiento, mañana sin pagar y devolución demorada se calculan al responder. Las operaciones reutilizan la auditoría e idempotencia existentes.
- `kraken_booking_outbox`: instantánea financiera limitada para cada recibo, conservada junto al evento de correo para que un reintento no cambie su importe. Los PDF se generan mediante acceso privado, sin crear enlaces públicos a documentos.
- Al borrar una cuenta se eliminan sus datos auxiliares autorizados y se reduce el encargo financiero a lo necesario para la conservación legal, con propietario seudonimizado, acceso público revocado y fecha de retención. Las obligaciones abiertas, envíos pendientes y activos externos sin resolver bloquean la operación.

## Configuración y pruebas externas pendientes

1. Preparar un proyecto Firebase TEST separado, con Identity Platform y TOTP. Su emulador no permite comprobar TOTP completo. El propietario debe introducir personalmente la clave en su aplicación y su código de confirmación. [Limitaciones oficiales del SDK](https://github.com/firebase/firebase-js-sdk/blob/main/packages/auth/README.md).
2. Conectar una segunda cuenta Payrexx dedicada a TEST, con su proveedor verificado en ese modo. Cambiar únicamente `PAYREXX_MODE` no cambia el modo del proveedor. Payrexx exige otra cuenta para probar mientras se mantienen cobros reales. [Pruebas de Payrexx](https://docs.payrexx.com/merchant/english/payment/testing).
3. Revisar y conceder al servidor del entorno correspondiente los permisos mínimos de generación de enlaces, actualización y eliminación de usuarios; probar el correo y el segundo paso antes de activar el nuevo acceso en producción. El procedimiento está en `ACCOUNT_SECURITY_SETUP.md`.
4. Completar la matriz visual pendiente y el recorrido real de Payrexx TEST antes de la publicación conjunta. No se ha realizado ningún pago ni devolución real.

La conservación financiera de diez años desde el cierre del ejercicio sigue el artículo 958f del Código de Obligaciones suizo. [Portal oficial de pymes](https://www.kmu.admin.ch/en/electronic-bookkeeping). El código conserva los comprobantes necesarios, no una copia íntegra de las preferencias o notas privadas.

La guía de uso para el propietario está en `GUIA_PANEL_KRAKEN_ES.md`.
