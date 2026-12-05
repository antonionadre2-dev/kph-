# Fase 3 · trabajo diario del propietario

La fase 2 ya está publicada (`7db016d`). El usuario autorizó continuar y publicar esta fase al completar las comprobaciones. La publicación final y su fuente exacta se registran en `phase3-publication-proof.json` de las evidencias de entrega. No se inicia la fase 4.

## Comportamiento

- Una sola clasificación de TEST comprueba las banderas y el entorno existentes, el nombre que empieza por TEST y el correo `test@example.com`, también en la copia original de la solicitud. No reescribe los indicadores financieros guardados. TEST queda fuera de las colas operativas, agenda, incidencias y Caja; «Mostrar TEST» permite consultar los encargos.
- Archivar y restaurar funciona también en encargos antiguos. Solo cambia metadatos privados de organización, revisión técnica y actividad del personal; conserva estado comercial, fechas, presupuesto, pagos, factura, fotos y acceso del cliente. Archivar no cancela el servicio ni sus obligaciones de pago.
- Una solicitud sin confirmar cuya fecha ya pasó muestra «Fecha vencida», con filtro propio, sin alterar su estado comercial guardado ni aparecer en «Por confirmar».
- «Hoy» usa cuatro contadores y colas calculados por el servidor: por confirmar, sin pagar, conversaciones sin respuesta y servicios de hoy y mañana. Listas de cinco en cinco; las alertas urgentes se conservan en rojo y también se paginan. Si no se puede consultar el chat, indica que no está disponible en vez de inventar cero mensajes.
- Agenda usa el calendario de Europe/Zurich y su formato completo en español y alemán, sin convertir todas las palabras a mayúscula inicial.
- Clientes presenta una ficha por correo normalizado, con viviendas y fotos privadas, encargos, cobros menos devoluciones y notas internas. La agrupación no fusiona cuentas, conversaciones ni permisos; se conservan todos los UID originales. Importes históricos incoherentes muestran «Por revisar».
- Las notas son solo del personal. Se guardan por entorno y grupo, con autenticación verificada, protección frente a peticiones ajenas, control de revisión e idempotencia. No llegan a datos, actividad ni correos del cliente. Los eventos de archivar/restaurar también se omiten de su actividad.
- «Servicio realizado» requiere confirmar expresamente la ejecución; en una contratación mensual se confirma todo el período. Para un servicio a precio cerrado plenamente pagado se registra la finalización y un agradecimiento único. No inventa horas, liquidaciones, cobros o reembolsos. El recorrido existente por horas permanece disponible.
- El generador de referencias ya cumplía el requisito: K y doce caracteres criptográficos del alfabeto sin O/0/I/1. Se verificaron mil ejemplos y la compatibilidad exacta con referencias antiguas; no se cambiaron estas últimas.

## Comprobaciones

- Pruebas de servicio y HTTP: clasificación, fechas vencidas, paginación, archivo/restauración con pagos intactos, finalización idempotente, notas con revisiones concurrentes, autorización, agrupación sin cambios de propietario y datos del cliente sin información del personal.
- Pruebas de interfaz: contadores, cinco filas, chat no disponible, filtros, archivo de registros antiguos, confirmación de ejecución, fechas ES/DE y singular. Renderizar no ejecuta operaciones.
- SDK real contra emulador local: veinte accesos denegados a `kraken_admin_customer_notes` (anónimo, cliente A, cliente B y navegador del propietario; leer, listar, crear, modificar y borrar). Emulador detenido. Las reglas del repositorio no se modificaron.
- Interfaz real en 1440×900, 1200×668, 390×844 y 844×390, ES y DE: ocho vistas de Hoy sin desbordamiento horizontal y controles medidos de al menos 44 px. «Ver más» pasó de cinco a diez filas; fecha española completa correcta; ficha agrupada con las viviendas de sus dos cuentas; nota guardada y conservada tras cerrar y reabrir.
- Las pruebas funcionales se ejecutan en memoria aislada con semántica LIVE para comprobar las colas reales, identidades y fotos sintéticas, autenticación simulada y transporte de correo local. Esto no crea encargos de producción ni envía mensajes, correos o pagos reales.
- Los registros de la suite completa, TypeScript, prueba HTTP, capturas y publicación forman las evidencias de esta fase. Las pruebas externas omitidas no se presentan como ejecutadas.

## Datos y límites

Nueva colección privada creada de forma diferida al guardar una nota: `kraken_admin_customer_notes`. Nuevo metadato `dashboardAdmin` solo al archivar/restaurar por decisión del propietario. No hay migración, combinación de UID, modificación masiva ni borrado.

Firestore remoto sigue pendiente por indicación del usuario: no se cambia cuota, capacidad, plan, región ni reglas. No se modifican precios, calculadora, condiciones ni configuración de proveedores. La revisión final de altura móvil y los objetivos de velocidad corresponden a las fases 7–8: estas capturas acreditan adaptación y controles, no que esos objetivos posteriores se hayan alcanzado.

La preview local se puede iniciar explícitamente con `node --import tsx scripts/dashboard-phase3-test-server.ts --start --port 4358`. Sus controles amarillos y datos TEST no forman parte de la publicación.

## Archivos de esta fase

- `components/account/AdminCustomerDetail.tsx`
- `components/account/AdminDashboard.tsx`
- `components/account/AdminOrderStatus.tsx`
- `components/account/AdminToday.tsx`
- `components/account/ConnectedInvoices.tsx`
- `components/account/DashboardShell.tsx`
- `components/account/admin.css`
- `components/account/adminCopy.ts`
- `components/account/dashboard.css`
- `components/account/phase3-copy.ts`
- `docs/dashboard-phase2-review.md`
- `docs/dashboard-phase3-review.md`
- `scripts/dashboard-phase3-test-server.ts`
- `server/booking-classification.ts`
- `server/booking-invoice-cash.ts`
- `server/dashboard-customer-load.ts`
- `server/dashboard-customers.ts`
- `server/dashboard-domain.ts`
- `server/dashboard-service.ts`
- `server/dashboard-store.ts`
- `server/dashboard-workday.ts`
- `server/dashboard.ts`
- `src/dashboard/http.ts`
- `src/dashboard/types.ts`
- `tests/booking-invoice-cash.test.ts`
- `tests/chat-history-ui.test.mjs`
- `tests/dashboard-admin-ui.test.mjs`
- `tests/dashboard-backend.test.ts`
- `tests/dashboard-customer-loading.test.ts`
- `tests/dashboard-phase2-detail-ui.test.mjs`
- `tests/dashboard-phase3-fixture.test.ts`
- `tests/dashboard-phase3-ui.test.mjs`
- `tests/dashboard-phase3-workday.test.ts`
- `tests/fixtures/dashboard-phase3-review-auth.ts`
- `tests/fixtures/dashboard-phase3-review.html`
- `tests/fixtures/dashboard-phase3-review.tsx`
- `tests/helpers/dashboard-phase3-review-runtime.ts`
- `tests/messages-shell.test.mjs`
