# Presentación Mi Kraken

`MiKrakenSection` recibe idioma y sesión resuelta desde el host. No inicializa Firebase, no consulta datos, no conserva borradores y no crea cuentas ni encargos al montar. Las rutas usan `publicHref`, como las páginas reales.

- `language`: idioma activo, con alemán como respaldo.
- `variant`: `full` en portada, `confirmation` después de una solicitud.
- `session`: sesión real resuelta, o `null`. Un objeto con nombre cambia a bienvenida y un único acceso a `/dashboard`.
- `onNavigate`: opcional; conserva enlaces HTML reales y sus acciones de teclado/modificadores.
- `onDismiss`: operación real opcional; la versión corta solo muestra «Ahora no» si existe.
- `confirmationDataReady`: `false` por defecto. Solo pasar `true` si existe una continuación autorizada que incorpore los datos a la cuenta. Incluso entonces se pide revisarlos y confirmarlos.
- `id`: permite evitar fragmentos duplicados si hay dos ubicaciones en un mismo documento.

## Ajustes de contenido

La petición describía repetir en un minuto/dos toques y guardar los datos con un clic. El flujo real de `components/account/CustomerDashboard.tsx`, `RepeatService`, pide elegir vivienda o copia, revisar alcance, pedir fecha y obtener un presupuesto actualizado. Se han sustituido esas promesas por «más fácil de planificar» y la revisión del siguiente servicio. La redacción no cambia precios ni condiciones.

La cuarta ventaja de facturas queda preparada en los seis idiomas y apagada por `MI_KRAKEN_INVOICE_BENEFIT_ENABLED = false`. No existe una prop pública para encenderla: el texto incluye métodos de pago cuya disponibilidad no se ha demostrado en una transacción real. La preparación de QR por sí sola no activa esa promesa comercial.

## Requisito de publicación

La pantalla de registro ya incluye un aviso enlazado a `/gdpr` en `components/account/AccountAuthPage.tsx`. En la revisión inicial del 30-11-2026, `components/legal/privacy.ts` todavía no explicaba expresamente cuentas, Firebase Auth, viviendas guardadas y mensajes. La integración amplía la política con cuentas y un borrador opcional de treinta minutos; el registro mantiene su aviso. La sección de portada depende de estos dos requisitos y no los elude.

## Diseño y recursos

Una tarjeta ilustrada de HTML/CSS, con `role="img"`, etiqueta traducida y su interior `aria-hidden`. No hay controles, campos, enlaces, logos, fotos ni Kai dentro. Datos de ejemplo fijos («Anna»), sin direcciones privadas. Cero bytes de imágenes añadidos; la tarjeta usa los iconos Lucide ya instalados.

Estilo alineado con `components/account/experience/auth.css`: Manrope, navy `#05294b`, texto secundario `#4a6379`, mint suave y bordes redondeados. Texto mínimo 14 px, enlaces de 44 px y CTA de 48 px. La tipografía del título baja de 44 a 30 px en móvil; el resto mide 14–17 px. Colores de texto contrastados con 4,5:1 o más en las pruebas. Sin animación automática, solo hover/pulsación; con movimiento reducido, cambios instantáneos.

El orden móvil es texto, ventajas, CTA, acceso, confianza y tarjeta. Los seis idiomas tienen columnas con `minmax(0,1fr)` y texto sin recortes ni alturas fijas. La misma estructura cubre escritorio y móvil sin imágenes cuyo tamaño pueda producir saltos.

## Comprobación

`node --import tsx --test tests/mi-kraken-presentation.test.mjs` valida rutas e idiomas, sesión, ejemplo sin controles, confirmación sin falsas promesas, separación de IDs, ventaja desactivada y contraste/tamaño de fuente. Las capturas reales de 375/1280 px deben producirse en el host que integra la sección; el componente por sí solo no asegura la colocación final de la portada.
