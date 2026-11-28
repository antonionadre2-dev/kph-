# Entrega del área privada de Kraken · 28 de noviembre de 2026

Actualización posterior: el propietario autorizó publicar. La versión y la verificación activa se registran en [la entrega de publicación](DASHBOARD_RELEASE_2026-11-28.md). El texto siguiente describe el estado de la entrega local inicial.

Implementación local en la rama `codex/dashboard-integration-2026-11-28`, sobre `783cf3564657d9c738eb02ea36d3fd3318f3225b`. Se integra exclusivamente el último paquete de dashboard y sus accesos en la aplicación React/Express existente. No se ha publicado, enviado a un remoto ni cambiado ninguna cuenta, secreto o configuración de producción.

## Resultado

- `/dashboard`: Inicio, Mis viviendas, Mis encargos y Mi cuenta. Viviendas editables y archivables, solicitudes con snapshot, repetición editable, propuestas que acepta su propietario, detalle de pago/devolución y conversación.
- `/admin`: Hoy, Encargos, Agenda, Clientes, Caja, Mensajes y Ajustes. Revisión de solicitudes, confirmación o propuesta, cancelación con motivo, inicio, registro de horas/finalización y solicitud de devolución dentro del derecho calculado por servidor.
- `/login`, `/register`, `/customer-access`: nueva presentación adaptada al Firebase Auth existente, contraseña, Google, verificación y acceso por correo condicionado a la configuración real. El visitante conserva la opción de solicitar sin cuenta.
- Interfaz en alemán, inglés, español, portugués, italiano y francés mediante el proveedor de idiomas existente; zona horaria de presentación Europe/Zurich.
- Logo original, recursos Kai del paquete, Manrope local y estilos limitados al área privada. No se importan la demo ni un selector de roles en las rutas de producción.

## Integración real

El adaptador utiliza tokens del Firebase Auth actual y comprueba que no cambie el UID durante una operación. La API comprueba token revocado, propiedad por UID, verificación de correo y la política actual del personal. Las escrituras tienen Origin exacto, cookie firmada, límite de cuerpo y frecuencia, clave idempotente persistente y revisión transaccional. Los tokens no se guardan manualmente en localStorage.

Los precios proceden de la calculadora del servidor. Cantidades desconocidas, pequeñas mudanzas o alcances no autorizados quedan para revisión con precio desconocido. Fin de obra conserva su servicio y sus cantidades reales. No se convierten importes de ejemplo en tarifas.

Se conservan separadamente presupuesto inicial, precio confirmado, aceptación, ejecución y dinero verificado. Cambiar vivienda o idioma del perfil no reescribe encargos. Cambiar fecha, precio o periodo exige aceptación del cliente antes de pagar. El checkout usa el 100 % autorizado y la integración Payrexx existente; un redirect no acredita pago. Las devoluciones se reservan y reconcilian con el proveedor antes de anotarse como realizadas. Completar horas no crea cargos adicionales. La caja excluye todos los TEST.

Los mensajes utilizan la conversación persistente y el outbox existente. «Aceptado por proveedor» no se presenta como «Entregado». Sin transporte, las respuestas quedan como borrador y la capacidad aparece desactivada.

## Persistencia y migraciones

Se añaden colecciones de perfiles, viviendas, presupuestos, mensajes, auditoría, operaciones idempotentes y efectos. Las reservas continúan en `kraken_bookings`, ampliadas con UID y metadatos del panel. No se borran ni migran reservas históricas. No hay SQL, nuevas dependencias, cambios de lockfile, nuevos índices compuestos ni apertura de reglas Firestore. Las nuevas colecciones están cubiertas por la denegación global existente y se leen/escriben desde servidor.

Véanse la [guía del backend](DASHBOARD_BACKEND_INTEGRATION_2026-11-28.md) y el [contrato de la API implementada](dashboard/API_CONTRACT_ES.md).

## Comprobaciones realizadas

| Comprobación | Resultado |
| --- | --- |
| `npm run lint` (TypeScript, `tsc --noEmit`) | Aprobada. Este repositorio no tiene script `typecheck`. |
| `npm test` | 896 pruebas: 890 aprobadas, 0 fallos, 6 omitidas por requerir emulador Firestore. |
| `npm run build` | Aprobada. Advertencia de tamaño del chunk de traducciones existente. |
| Servidor compilado con Node y rutas privadas | Pruebas de carga directa, HTML privado, no-store, JSON inválido y límites de cuerpo aprobadas. |
| Autorización y negocio con proveedores falsos | UID ajeno, política de personal, snapshots, caducidad, replay, conflicto de revisión, aceptación, cobro completo, eventos duplicados, devoluciones concurrentes, resultados inciertos, mensajes y recordatorios. |
| Reproductores independientes de seguridad | Cuatro fallos reproducidos inicialmente; los cuatro corregidos y verificados. |

Las pruebas de integración utilizan el servicio real con una implementación transaccional de Firestore y proveedores falsos en memoria. No equivalen a una prueba contra Firestore o Payrexx reales.

### Revisión manual de navegador

Se revisaron los componentes integrados en Chrome, utilizando una vista aislada fuera del repositorio con datos ficticios claramente señalados. No se abrieron cuentas, emitieron correos o crearon cobros.

| Vista o interacción | Alcance observado |
| --- | --- |
| Cliente | 1280 px y 375 px en español; 768 px en francés; diálogo de vivienda a 320 px, sin desbordamiento horizontal. |
| Propietario | 1280 px y 375 px; vista Encargos a 320 px, sin desbordamiento horizontal. |
| Viviendas | Editar y guardar datos en memoria; el nombre nuevo no altera el snapshot del encargo anterior. |
| Navegación | Pestañas con URL, Atrás, cambio ES→FR sin perder el estado en memoria. |
| Diálogos | Apertura con foco, cierre con Escape y devolución del foco al botón de origen en cliente y propietario. |
| Caja | Siete reservas ficticias TEST excluidas; cero importes de ingresos en esa muestra. |
| Movimiento reducido | Preferencia emulada: transiciones y animaciones de botones observadas a 0 s. Se restauró la preferencia al terminar. |
| Accesos de la aplicación compilada | Login a 1280 y 375 px; login/registro a 320 px. Botones habilitados al resolver Firebase; contraseña mínima de 8 caracteres. |
| Acceso por correo sin configuración | Aviso visible e input/botón desactivados. |
| Solicitar sin cuenta | Enlace desde el acceso abre la calculadora real localizada; no se remitió una solicitud. |
| Imágenes | Logo y recursos visibles cargados en las vistas comprobadas. |

Las seis traducciones se comprobaron también con pruebas de renderizado y catálogos. No se afirma una revisión manual de todas las combinaciones de vista, dispositivo e idioma. La consola de Chrome registró avisos de canal de mensajería de una extensión; no se certifica una consola completamente vacía.

Las capturas y registros de ejecución están en la carpeta de resultados `outputs/dashboard-integration-2026-11-28/`, fuera del código distribuido. Los servidores temporales se detienen al finalizar. Para revisar el código real, ejecutar `npm run dev` desde este checkout y abrir las rutas de acceso; el área conectada exige las cuentas y servicios reales ya configurados.

## Límites y pendientes concretos

1. **Validación externa:** faltan la prueba con dos cuentas Firebase reales, el personal autorizado y el proveedor Payrexx en un entorno TEST. No se han usado clientes, cobros ni envíos reales para QA. Las seis pruebas de reglas necesitan un emulador Firestore local.
2. **Acceso por correo:** se respeta `BOOKING_CUSTOMER_ACCESS_ENABLED` y la disponibilidad del outbox/recuperación. No se activa esa configuración externa durante esta integración. Contraseña y Google conservan los flujos existentes.
3. **Historial:** condiciones v2 y anteriores son de solo lectura en el panel, conservando sus flujos originales. Las reservas públicas v3 sin UID no se adoptan automáticamente por correo; una nueva propuesta comercial exige vinculación verificada.
4. **Volumen:** más de 500 documentos por consulta produce un error explícito; falta paginación para grandes historiales. No se muestran totales financieros parciales.
5. **Operaciones inciertas:** sin prueba canónica del proveedor, el panel exige revisión y no reenvía una operación financiera a ciegas. No concede permisos de devolución fuera de la política vigente.
6. **Tareas anteriores separadas:** la eliminación de K-2026-LHXMMLVI, K-2026-NGIO0LRN y K-2026-HUQBOZFK, y el pago TEST real siguen pendientes del acceso a las cuentas. Esta entrega no las marca como realizadas.

No se han cambiado Home, Servicios, About, Contacto, tarifas, calculadora, condiciones v3 ni el esquema de pagos públicos, salvo las guardas e integración compartidas necesarias para impedir que otra ruta eluda la aceptación y autorización del nuevo dashboard.

## Archivos

La lista exacta se encuentra en el diff de esta rama. Los bloques principales son:

- `components/account/`: pantallas, shell, autenticación, UI, estilos y seis catálogos de textos.
- `src/dashboard/`: contratos adaptados, reglas compartidas, cliente HTTP y conexión a la sesión actual.
- `src/auth/account-persistence.ts`: persistencia IndexedDB con fallback de sesión.
- `server/dashboard-{access,domain,service,store}.ts` y `server/dashboard.ts`: acceso público seguro, dominio, API, transacciones y efectos.
- Integración en `components/App.tsx`, Login/Register/CustomerAccess, router y política de rutas, `server.ts` y servicio existente de reservas, operador, recordatorios, Payrexx y notificaciones.
- `public/dashboard-approved/`: Kai y la ilustración de vivienda; el logo original no se ha modificado.
- `tests/dashboard-*` y las pruebas existentes de operaciones, correos y servidor compilado.
- Esta entrega, la guía del backend y el contrato real de API.
