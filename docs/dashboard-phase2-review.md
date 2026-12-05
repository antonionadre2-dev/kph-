# Fase 2 · ficha completa del encargo · revisión TEST

La fase 2 fue aprobada, publicada y comprobada en krakenpfm.ch el 5 de diciembre de 2026: fuente `7db016d`, despliegue `dpl_AxWGPjHiHZsgY1nBk5gf7eVzkwSv`. Se verificaron primero el candidato y después el dominio público. La fase 3 continúa en su rama de revisión, también autorizada para publicación al completar sus pruebas.

## Resultado

- Las nuevas solicitudes públicas y de la cuenta conservan una copia inmutable del contacto, vivienda, selección del servicio e indicaciones. Los datos que el formulario no recoge permanecen desconocidos; no se inventan plantas, ascensores, mascotas, horas ni fotografías.
- Los cambios posteriores del perfil o la vivienda no sustituyen el contacto del encargo. Se conserva cada dato conocido de encargos antiguos; los restantes muestran «No indicado» o «Nicht angegeben».
- Número de cliente e historial calculados en el servidor. La asignación comparte una transacción entre las solicitudes públicas y de cuenta, con espacios TEST/LIVE separados; no migra ni modifica encargos antiguos.
- Ficha completa sin desplegables: contacto, dirección única y Maps, vivienda, alcance, indicaciones destacadas, galería, fechas, importes, pago, versión/hora de aceptación y actividad. Indicadores de notas/fotos en la lista. Enlaces de correo abren el encargo concreto.
- Las fotos de la vivienda se copian a objetos privados independientes para el encargo. Solo se guardan referencias, nunca enlaces temporales. Acceso sujeto al propietario, encargo, entorno y caducidad. Archivar la vivienda o borrar el original del chat no destruye la copia del encargo. Máximo doce; conservación de tres meses naturales desde la finalización registrada o fecha prevista del servicio y, si ambas faltan, desde la solicitud.
- Cada solicitud nueva crea un único aviso al propietario en la misma transacción. Incluye los datos originales, fecha/precio solicitados, miniaturas privadas y enlace al encargo. Los cambios posteriores de fecha/precio no alteran ese aviso. El envío solo admite el destinatario autorizado; las miniaturas se validan y cargan al enviar, sin guardarlas como binarios en la cola ni abrir imágenes para correos de clientes.
- Precios, calculadora y AGB no cambian en esta fase. No se han enviado correos a clientes reales ni se han realizado cobros o cambios en encargos de producción.

## Pruebas

- Suite general: 1.571 pruebas; 1.558 aprobadas, cero fallos y 13 omitidas por necesitar conexiones específicas. Después se ejecutaron las pruebas focalizadas de los últimos ajustes de identidad, correo y privacidad; véase su registro final. No equivale a afirmar que se ejecutaron todas las pruebas externas.
- Arranque compilado real aislado: salud, seis páginas y tres recursos con respuesta 200; cero conexiones a proveedores y cero lecturas de credenciales. TypeScript y build de producción local aprobados. Permanecen avisos ya existentes del empaquetado; no se han añadido dependencias.
- Interfaz ES/DE: 1440×900, 1200×668, 390×844 y 844×390. Ocho vistas sin desbordamiento horizontal, sin desplegables en la ficha y con controles visibles nuevos de al menos 44 px. Copiar correo funcionó mediante interacción nativa.
- Galería privada abierta, avance con flecha derecha a «2 / 2», cierre con Escape y retorno de foco al botón de apertura. Fotografías de las evidencias: diagramas TEST explícitos, nunca fotos de clientes.
- Ficha antigua: 2,5 habitaciones, 65 m² y un baño visibles; planta, ascensor, mascotas e indicaciones desconocidas siguen como «No indicado».
- Correo ES/DE capturado en el límite del proveedor: un envío local por idioma, dos miniaturas y cero duplicados tras reintentos concurrentes. No se contactó con Resend. Cuatro vistas de correo, sin desbordamiento, con botón de 52 px.
- Emulador local de Firestore: 40 denegaciones reales del SDK en las dos nuevas colecciones privadas y 30 solicitudes concurrentes correctas. Mismo correo comparte número; la repetición de la misma petición no duplica encargo ni aviso; correos distintos reciben números distintos. Emulador detenido, sin cambios en reglas remotas.

## Cierre de publicación

1. Ficha y aviso de privacidad aprobados y publicados. Comprobación pública: salud y configuración LIVE correctas; acceso privado sin sesión 401; seis páginas principales y seis políticas con las traducciones aprobadas; dieciséis recursos y doce PDF con sus huellas verificadas.
2. Entrega real del nuevo correo TEST verificada en la bandeja de entrada de `antonionadre2@gmail.com`: exactamente un mensaje con sus dos miniaturas JPEG. Se ejecutó el transporte dentro de un despliegue temporal del proyecto TEST, usando su secreto existente sin extraerlo ni crear claves. La solicitud, fotos y cola fueron sintéticas y permanecieron en memoria; la función de prueba no accedió a Firestore y no se modificaron encargos reales, realizaron cobros ni enviaron correos a clientes. Esta prueba acredita la recepción de este aviso, no todos los correos de la web ni un rebote real. El despliegue temporal ya está retirado (404); la dirección estable del entorno TEST conserva su despliegue anterior y el acceso temporal ha sido eliminado. Todo consta en la prueba consolidada.
3. Firestore queda pendiente por indicación del usuario: no se cambia su cuota gratuita global, capacidad, facturación, región ni reglas remotas. Las nuevas colecciones se verificaron solo localmente; sus accesos de navegador siguen denegados por las reglas propuestas/existentes del repositorio.

El cargador completo de fotos por vivienda y los demás puntos de las fases 4–8 siguen en sus fases. Esta fase copia las fotos ya guardadas en una vivienda; no añade todavía ese nuevo cargador.

## Texto de privacidad aprobado y publicado

Al enviar una solicitud desde el área de cliente, las fotos guardadas en la vivienda se copian de forma independiente al encargo. El personal autorizado de Kraken puede verlas allí y se envían miniaturas al propietario de Kraken mediante Resend. Las copias del encargo se eliminan a los tres meses naturales desde la finalización registrada; si no consta, desde la fecha prevista del servicio o, si falta esa fecha, desde la solicitud. Esta eliminación no borra las miniaturas ya recibidas por correo.

Las seis traducciones completas están en `Texto-privacidad-para-revision.json` de las evidencias y en `src/account/chat-privacy-copy.ts`. Las miniaturas recibidas por correo no desaparecen al borrar el almacenamiento privado; el texto lo indica expresamente.

## Preview

Ficha: http://127.0.0.1:4356/?role=owner&lang=es&tab=orders&bookingId=phase2-test-unpaid

Histórica: http://127.0.0.1:4356/?role=owner&lang=de&tab=orders&bookingId=phase2-test-legacy-guest

Correo ES: http://127.0.0.1:4357/owner-request-es.html

Todos los datos, identidades, objetos, claves y transportes de estas previews son sintéticos y locales. No acceden a cuentas ni proveedores reales.

## Archivos cambiados

- `components/account/AdminBookingSnapshot.tsx`
- `components/account/AdminDashboard.tsx`
- `components/account/admin-presentation.ts`
- `components/account/admin.css`
- `components/account/adminCopy.ts`
- `components/account/booking-detail-copy.ts`
- `docs/booking-intake-photos.md`
- `docs/dashboard-phase1-review.md`
- `scripts/dashboard-phase2-owner-email-preview.ts`
- `scripts/dashboard-phase2-test-server.ts`
- `server.ts`
- `server/booking-email.ts`
- `server/booking-intake-snapshot.ts`
- `server/booking-media-snapshots.ts`
- `server/booking-owner-request-email.ts`
- `server/booking-store.ts`
- `server/booking.ts`
- `server/chat-integration.ts`
- `server/chat-media-service.ts`
- `server/dashboard-domain.ts`
- `server/dashboard-service.ts`
- `server/dashboard-store.ts`
- `src/account/chat-privacy-copy.ts`
- `src/dashboard/types.ts`
- `tests/booking-media-snapshots.test.ts`
- `tests/booking-owner-request-email.test.ts`
- `tests/booking-scheduled-reminders.test.ts`
- `tests/chat-privacy-copy.test.ts`
- `tests/dashboard-admin-ui.test.mjs`
- `tests/dashboard-phase2-detail-ui.test.mjs`
- `tests/dashboard-phase2-intake.test.ts`
- `tests/fixtures/dashboard-phase2-review-auth.ts`
- `tests/fixtures/dashboard-phase2-review.html`
- `tests/fixtures/dashboard-phase2-review.tsx`
- `tests/fixtures/phase2-private-photo.svg`
- `tests/helpers/dashboard-phase2-review-runtime.ts`
