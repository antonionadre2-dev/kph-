# Facturas Kraken: primera integración y pruebas locales

Estado a 29 de noviembre de 2026. Rama `codex/invoices-test-integration-2026-11-29`.
El usuario ha elegido preparar primero las pruebas locales. Esta entrega no se
publica en producción y no crea facturas, cobros, usuarios ni correos reales.

## Qué está implementado

- Módulo TEST aislado en `integrations/invoices-test`: numeración, emisión,
  estados, pagos manuales, verificaciones de webhook, PDF y justificantes.
- Puente puro desde el registro real de una reserva confirmada. Conserva el
  precio, los descuentos, el alcance multilínea, los plazos y el acuerdo
  aceptado. Rechaza registros LIVE, no confirmados, antiguos incompatibles o
  con un pago ya iniciado; no altera las tarifas de la calculadora.
- Datos fiscales y bancarios congelados por factura. Contrato de archivo
  privado de creación única: conserva los bytes del PDF original y versiona
  justificantes de reembolsos. La implementación de la preview es en memoria.
- Panel reutilizable de facturas y caja, con seis idiomas, lista de escritorio,
  tarjetas móviles, filtros, detalle, descarga y registro manual del propietario.
- Cliente HTTP con sesión del anfitrión, plazo de espera, validación de importes
  y rechazo de respuestas de una identidad anterior.
- Vista de revisión dentro del DashboardShell actual. Usa un servidor local,
  identidades ficticias y reservas producidas por el servicio real en memoria;
  no se ha copiado la aplicación de demostración como aplicación de clientes.

El panel se recibe mediante la propiedad opcional `invoiceSection` del shell.
El anfitrión publicado no la proporciona. No hay montaje del router TEST en
`server.ts` ni importación de la vista de revisión desde `App.tsx`.

## Arranque reproducible

Desde la raíz del repositorio, con las dependencias principales instaladas:

```sh
npm ci --prefix integrations/invoices-test --ignore-scripts --no-audit --no-fund
node --import tsx reference/invoices-test-review/server.ts
```

Abrir `http://127.0.0.1:4319/reference/invoices-test-review/index.html?lang=es`.
El proceso escucha solo en `127.0.0.1`, rechaza entornos Vercel/production y
se detiene con Ctrl+C. Los cambios locales se pierden al reiniciarlo.

El selector superior elige entre dos clientes ficticios y el propietario TEST.
Las identidades se validan en el servidor mediante sesiones fijas exclusivas
de esta revisión; no constituyen un sistema de autenticación para publicar.
No hay claves de proveedores ni llamadas bancarias. El botón de pago online y
los datos de transferencia permanecen sin conectar. Los PDF muestran TEST;
el QR usa datos públicos de SIX y CHF 0.00 y **no sirve para pagar**.

## Comprobaciones propias

```sh
npm run lint
npm run build
node --import tsx --test --test-concurrency=2 tests/*.test.* integrations/invoices-test/tests/*.test.ts
```

La comprobación de la antigua demo HTML requiere el archivo original del ZIP:

```sh
INVOICE_TEST_REFERENCE_HTML='/ruta/kraken-facturas-test/deliverables/kraken-facturas-preview.html' \
  node --import tsx --test --test-concurrency=2 tests/*.test.* integrations/invoices-test/tests/*.test.ts
```

Con esa referencia, la ejecución final obtuvo **1.089 pruebas correctas, cero
fallos y seis omitidas**, de 1.095 en total. Las seis omitidas requieren el
emulador Firestore, que no se ha arrancado en esta fase. Incluye 47 del módulo, 13 del
puente, siete del transporte, nueve del panel y una integración HTTP completa.
Sin la referencia se omite adicionalmente la comprobación de la demo HTML.
TypeScript y build pasan. El build conserva el aviso existente de fragmentos
grandes; no se ha modificado el reparto de código de la web en esta tarea.

Las pruebas verifican concurrencia y numeración, descuentos, confirmaciones
manuales, idempotencia, firmas y reembolsos sintéticos, separación entre
clientes, permisos del propietario, ocultación de notas y banco en JSON,
PDF inmutable y justificante. Una respuesta del navegador o un retorno de
checkout nunca se consideran prueba de pago.

Revisión en navegador a 375 y 1280 px: seis idiomas, detalle sin scroll
horizontal, controles móviles, diálogo nativo y fondo inerte, Escape,
restauración del foco, cambio entre clientes, cierre de sesión sin datos
residuales, PDF y justificante descargados. Se registró un pago manual ficticio
desde el diálogo y se comprobó el estado Pagada. Con movimiento reducido, las
transiciones de los controles del panel son instantáneas. PDF y justificante
recién descargados se renderizaron y revisaron visualmente. Un decodificador
independiente leyó el QR desde la página rasterizada: 15 comprobaciones pasan,
incluidos CHF 0.00, referencia SCOR y su checksum, datos ficticios y aviso de
no utilizarlo para pagar. Esto no sustituye la validación oficial de SIX.

Las evidencias nuevas se guardan en el directorio de salida de esta tarea.
El informe, capturas y PDF del ZIP son evidencias del paquete original y no se
presentan como comprobaciones propias de proveedores ni de producción.

## Pendiente antes de conectar o publicar

1. Proyecto Firebase TEST separado, reglas/emulador y transacciones reales de
   concurrencia. Integrar el puente con la confirmación y outbox existentes,
   sin emitir dentro de callbacks que Firestore pueda repetir.
2. Archivo privado persistente con escritura atómica de creación única;
   archivar el original antes de checkout/correo y gestionar reintentos.
3. Reutilizar la sesión real, autorización de administrador, protección de
   mutaciones y accesos de invitados con vencimiento. Montar el router solo
   bajo un prefijo TEST y antes del analizador JSON para conservar la firma.
4. Coordinar una sola fuente de pago con el checkout/webhook actual. No añadir
   un segundo webhook LIVE ni duplicar cobros. Probar Payrexx TEST/TWINT y
   eventos auténticos con importe, moneda, referencia e instancia correctos.
5. Datos bancarios verificados, direcciones estructuradas y validación oficial
   SIX. Los ejemplos actuales no se sustituyen por datos supuestos.
6. Adaptador Resend/outbox que adjunte los documentos privados, seguimiento de
   entrega y pruebas de correo. El adaptador actual no envía estos adjuntos.
7. Revisión final de todos los flujos del área privada. No se da por completado
   el conjunto de cambios móviles, mensajes y administración de la demo solo
   por haber integrado este primer panel de facturas.

No se han cambiado producción, IAM, DNS, reglas Firebase, variables de Vercel,
cuentas Payrexx ni el remitente de autenticación pendiente.

## Procedencia

Paquete: `kraken-facturas-codigo-y-evidencias (1).zip`.
SHA-256: `756d859f8ed427869fc7a3294f0a374ac06c7f36d9c788c21f572693f7f97cc6`.
Se comprobaron las 323 entradas del manifiesto, tamaños y hashes. Se adaptaron
los módulos necesarios; no se importaron la demo que modifica cobros en memoria,
los PDF públicos de ejemplo ni la colección de capturas al código publicado.
Las dependencias PDF/QR y fuentes quedan en el submódulo privado; no se han
cambiado `package.json` ni el archivo de dependencias principal.
