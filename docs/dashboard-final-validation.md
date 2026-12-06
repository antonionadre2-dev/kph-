# Validación final del área de Kraken · 6 de diciembre de 2026

Esta página conserva el cierre de las pruebas locales. La comprobación posterior con cuentas, fotos y entrega de correo reales en TEST, y el envío del certificado a Payrexx, se recoge en [validación conectada](dashboard-connected-validation.md). Sus resultados actualizan los pendientes de conexiones de este documento.

La fase móvil aprobada está publicada en krakenpfm.ch desde el código `e9174ae7923e1948e83cf7a42edf475f671b5b88`. El artefacto precompilado se verificó antes de promocionarlo y después se comprobaron diez rutas públicas y los 89 recursos del frontend por huella SHA-256. La API privada devuelve 401 sin sesión; las configuraciones públicas identifican chat de producción y reservas live disponibles. Esto acredita la publicación y protección anónima, no un recorrido autenticado con proveedores reales.

## Cambio en este cierre

Se añade únicamente `tests/dashboard-final-journey.test.ts`, sin cambios de producto. Integra los servicios actuales para crear una vivienda, ingerir y sanear tres JPEG, copiar las fotos privadas a una solicitud, confirmar el precio original, generar una factura y justificante PDF en español, ejecutar una vez el recordatorio durable, conciliar un pago simulado TEST, calcular cancelación a 30 horas con 50% de devolución, verificar una devolución simulada idempotente, registrar efectivo y exportar CSV. También inicia un chat con un destinatario nuevo, recibe una respuesta citada en el mismo hilo y rechaza el acceso de un tercero.

Firestore y objetos se sustituyen por memoria. Payrexx y Resend usan transportes explícitos locales. El fetch global rechaza cualquier destino distinto del origen loopback de la prueba. No se utilizan claves reales ni fotos, bancos o cuentas de clientes. Las once aceptaciones de correo registradas son respuestas simuladas, sin entrega externa. El pago y el reembolso no mueven dinero.

## Comprobaciones

- Recorrido integrado: una prueba aprobada, ninguna omitida; 2,79 segundos en la repetición final.
- Tipos del nuevo test y sus dependencias: correctos. Un intento global con límite de 384 MiB agotó su memoria antes de producir diagnóstico; no se presenta como comprobación global aprobada. La fuente de producto publicada ya tenía sus tipos y compilación verificados en fase 8.
- Seguridad: 174 pruebas focalizadas, 41 verificaciones HTTP A/B y 436 operaciones de Firestore en emulador local, todas aprobadas. Se usó el fichero actual de reglas, un proyecto `demo-*`, loopback y Java con 128 MiB; después se cerró.
- Navegador: 40 recargas reales del documento —20 por `/es/admin` y `/es/dashboard`— en 37,374 segundos, usando React y los handlers actuales con identidades y base de datos de memoria.
- Navegador: ocho recorridos de seis pasos y 16 flujos de salida (cancelar y confirmar), en DE/ES a 1440×900, 1200×668, 390×844 y 844×390. Son 180 verificaciones combinadas aprobadas, sin errores JavaScript, respuestas API fallidas ni peticiones externas en la evidencia retenida.
- Los dos intentos parciales del harness se conservan. Uno se detuvo al pedir el paso de facturas cuando esa función estaba deshabilitada en la fixture inicial; se retienen solo sus recargas válidas. El otro usó una expectativa incorrecta para la portada alemana (`/de` en vez de `/`) y se excluye. La pasada final completa de los flujos usa esas condiciones corregidas sin cambios de producto.

Las capturas y medidas de móvil de fase 8 corresponden al mismo código publicado. No son una revisión en iPhone o Android físicos. La caja de este ensayo contiene únicamente facturas TEST y los PDF permanecieron en memoria durante la ejecución.

## Pendientes y límites

1. Completar el recorrido con cuentas y almacenamiento TEST conectados, iPhone y Android físicos, y entrega real a buzones de prueba. No hay una sesión de Payrexx accesible en los navegadores disponibles para esta comprobación.
2. Reservas TEST tiene pago, correo transaccional y facturas desactivados. Configurarlos requiere credenciales aisladas y una lista obligatoria de destinatarios TEST. La configuración y claves de producción no se han copiado.
3. `PAYREXX_MODE=test` verifica la respuesta esperada, pero la petición de creación de Gateway no fuerza el sandbox del proveedor. Antes de hacer la prueba conectada, acreditar la instancia y métodos TEST de Payrexx, sin posibilidad de cobro live.
4. Medir cinco muestras autenticadas reales de la API y de carga del área. La medición anterior de la fixture con 4G lenta fue 2,197 s y supera 1,5 s; los 150 ms de API simulada no acreditan menos de 500 ms reales.
5. Revisar contraste completo y las diferencias funcionales ya documentadas: aviso de fallo limitado a uno por 24 horas frente a uno por hora solicitado, y caja por mes de emisión de factura.
6. **Firestore remoto continúa pendiente:** no se han aplicado ni inspeccionado nuevas reglas cloud, índices, región, cuotas, permisos o facturación. La prueba local no acredita la versión desplegada.

Las fotos usan enlaces firmados de cinco minutos: para emitirlos se exige autorización, pero quien recibe el enlace completo puede ver temporalmente su contenido. No se afirma que esos enlaces estén ligados al UID del navegador.

No se ha modificado, reenviado, cobrado, cancelado, archivado ni reembolsado ningún encargo real. La tabla de diez criterios conserva notas provisionales basadas en evidencia; el objetivo 9/10 no se da por acreditado por estas pruebas locales.

## Evidencia local

En la carpeta de entregas del proyecto: `outputs/dashboard-final-validation-2026-12-06/`.

- `journey-evidence.json`, `journey-test.log`, `journey-report.txt`.
- `browser-proof.json`, las pruebas de procedencia y `browser-final.mjs`.
- `security/summary.json` e informe de aislamiento.
- `connections/READINESS_ES.md`, `FINAL_SCORECARD_ES.md` y JSON de notas.
- Publicación: `outputs/dashboard-phase8-mobile-2026-12-05/production-live-proof.json` y `release-state.json`.
