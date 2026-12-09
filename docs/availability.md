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
