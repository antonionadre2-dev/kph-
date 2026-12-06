# Contraste del área de Kraken · 6 de diciembre de 2026

Se refuerzan los textos secundarios de cliente, propietario, facturas y chat. Las referencias de encargos, etiquetas, fechas, textos de ayuda, pasos futuros y encabezados de tabla usan un gris azulado más oscuro. El perfil lateral y los placeholders corregidos conservan opacidad completa. Los colores navy/mint, estados semánticos y logotipos permanecen.

El foco de teclado de los controles corregidos combina verde oscuro y una banda blanca interior. El verde se distingue sobre blanco y mint; la banda blanca se distingue sobre navy. No se añaden marcos a títulos ni páginas.

La comparación de árboles CSS verifica que las seis hojas conservan reglas y selectores; solo cambian `color`, `opacity`, `outline` y `box-shadow`. Se conservan tamaños, tipografía, espaciado y estructura. No cambian precios, calculadora, condiciones, estados, permisos, autenticación ni lógica financiera.

## Comprobación local

La fixture de las fases anteriores usa el árbol React y los handlers actuales con identidades, datos y almacenamiento en memoria. Se recorren cliente y propietario en alemán y español a 1440×900, 1200×668, 390×844 y 844×390. Se añaden dos fixtures locales de `InvoicePanel` para presentar los estados que la lista vacía anterior no permitía revisar: lista, pendiente, vencido, pagado, anulado, devolución parcial/total, revisión, vacío, error, carga y registro manual. Las cuentas y facturas son ficticias; el IBAN es inválido y la imagen dice que no es un QR. Los callbacks financieros están bloqueados y las fixtures exigen desarrollo en 127.0.0.1.

La revisión usa axe-core 4.14.1 instalado fuera de las dependencias de la aplicación. El umbral de texto es 4,5:1 también para títulos grandes, conforme a la petición. Los estados adicionales abren formularios, detalle de encargo, cancelación sin enviarla, chat, respuesta citada, respuestas rápidas, fotos, información, nuevo mensaje, cierre de sesión, hover y foco. Los controles inactivos y logotipos no se contabilizan como texto aprobado.

Antes se seleccionaron 280 escenas únicas con 377 observaciones de fallo directo; son apariciones repetidas de los mismos estilos, no 377 defectos distintos. Los intentos parciales y la pasada preliminar que reemplazaba opciones predeterminadas del auditor se conservan separados. La selección conserva la procedencia de cada escena y sus huellas CSS.

La selección posterior coincide exactamente con las 280 escenas iniciales: **377 → 0 detecciones automáticas directas**, con 8.757 comprobaciones aprobadas por axe. La selección se forma con 104 escenas principales, 76 de facturas y los estados adicionales; cuatro saltos de un recorrido combinado del wizard se sustituyen por la pasada reparada completa de 32 estados, conservando ambas procedencias. No hubo solicitudes externas, excepciones de JavaScript ni fallos de calibración en las observaciones seleccionadas.

El auditor mantiene 5.740 observaciones incompletas. El ensayo complementario de pintura alcanza 4,5:1 en 5.298 de sus rectángulos elegibles; 58 observaciones quedan exentas y 384 permanecen para revisión manual. No son 384 fallos distintos demostrados. Los placeholders se revisan además por separado: 114 observaciones, 46 con umbral de pintura alcanzado, 62 manuales y seis exentas. Se registran 72 apariciones de controles inactivos sin contabilizarlas como aprobados. Estos números no sustituyen la revisión de oclusión y dispositivos físicos.

El foco se comprobó en cliente y propietario, con anillo verde oscuro de tres píxeles. El Tab de cliente terminó en un enlace diferente al control de la captura inicial: acredita el tratamiento compartido de foco, no una comparación geométrica del mismo elemento. Las huellas de las seis hojas utilizadas en AFTER coinciden con el código compilado para TEST.

Las 29 pruebas existentes de interfaz seleccionadas y TypeScript global pasan. La validación AST de las seis hojas confirma el alcance cosmético descrito. No se añaden dependencias al producto.

## Casos que requieren interpretación

Un resultado incompleto del auditor no se convierte en aprobado. Se conservan por separado degradados, imágenes, solapamientos, texto parcialmente oculto y contenido demasiado corto. Como ayuda adicional se captura el fondo pintado con los glifos temporalmente ocultos, manteniendo colores, fondos y geometría. Se contrasta con el color calculado del texto y una calibración RGB; los casos con efectos, máscaras, oclusión conocida o geometría fuera de captura permanecen pendientes.

Este muestreo es conservador: el rectángulo completo de un control nativo puede incluir su borde y producir un mínimo bajo aunque el placeholder sobre el fondo blanco pase. Una línea que cruza la barra inferior fija puede incluir la sombra de esa barra. Ninguno de esos resultados aislados prueba un fallo del texto cuando se desplaza a una zona libre. No se corrigen colores a ciegas a partir de esos mínimos, ni se atribuye una certificación integral de accesibilidad a esta pasada.

El oráculo local del instrumento pasa once controles: texto negro válido, gris insuficiente, textarea con banda superior oscura, máscara alfa, opacidad de un descendiente, superposición, inactivo y retirada de la máscara. El primer intento no pudo serializar un elemento del navegador; otro control positivo conservaba por error un text-fill `!important` que impedía ocultar sus glifos y produjo un rechazo conservador. Se corrigió solo el ensayo y se conservaron ambos registros. No se mezclan esos intentos con la pasada aprobada.

## Publicación y pendientes

La primera integración se publicó en TEST para revisión visual, desde `ea819cc83eff211ca848069e64170fcad266316d`, despliegue `dpl_GwjrorMAQ9B6hmr1QkiDpDdBGYFD`. Las pruebas de escritorio/móvil son Chrome con tamaños emulados; no se presentan como pruebas físicas de iPhone/Android, Firefox o Safari. Los límites del objetivo global 9/10 siguen vigentes.

Preview estable: `https://kpfm-chat-test-20261203.vercel.app`. Se verificaron ocho rutas y los 90 recursos del frontend por SHA-256 tanto en el candidato como en el alias. Las API privadas rechazan el acceso anónimo con 401; la fixture local no se publica y su ruta devuelve 410 con `noindex`. El ensayo esperaba inicialmente 404 y se corrigió tras comprobar esa política existente, sin cambiar el servidor. La compilación verifica 581 archivos estáticos y 211 HTML del runtime; la función contiene sus dependencias y supera importación y salud local. Rollback TEST: `dpl_DHGkcMMhZZCTb7fJgAemQfTNwBKw`.

Cuatro capturas adicionales sin máscara, revisadas una a una, acreditan el aspecto final de cliente DE/ES en móvil y propietario ES en móvil/escritorio. Esperan fuentes, imágenes, dos fotogramas y 150 ms; sus CSS coinciden con AFTER. `verified-screenshots.json` conserva dimensiones, hashes y procedencia.

Tras la aprobación del usuario se publicó el contraste en `krakenpfm.ch`, desde la rama aislada `codex/contrast-production-2026-12-06`, commit `19ce7ec8e54ce751f83737a48160c180d15fdcd6` y despliegue `dpl_Fm8rPniyooKNpiPStGMByhsK8Yuv`. La base fue el código exacto de producción `e9174ae7923e1948e83cf7a42edf475f671b5b88`; el diff contiene únicamente las seis hojas CSS aprobadas. Las mejoras intermedias de pagos, banco y avisos horarios no se incluyeron.

Antes de activar el dominio, el candidato de producción superó once rutas y 26 recursos seleccionados. Después de la promoción, las mismas once rutas y los 89 recursos del frontend coincidieron por SHA-256 con la compilación revisada. Las API privadas siguen devolviendo 401 sin sesión. Las proyecciones públicas de reservas y chat coinciden con la lectura anterior: no se cambiaron conexiones, medios de pago ni modo LIVE. Se conservaron los dos cron ya existentes. Pasaron 28 pruebas de interfaz de esa base, TypeScript global, compilación y carga local del servidor y sus dependencias, sin peticiones a proveedores. Rollback de producción: `dpl_9huXXU4W9EfKBgypbArQj2sTF25M`.

Evidencias de publicación: `outputs/contrast-production-2026-12-06/` en el espacio de trabajo padre, incluidos `approved-css-scope.json`, `build-production-proof.json`, `skip-domain-proof.json`, `production-candidate-proof.json` y `production-live-proof.json`. Dos comprobaciones iniciales del ayudante de build rechazaron el archivo documentativo `.env.example` y las fuentes de Manrope; se corrigieron las comprobaciones sin cambiar esos recursos y se conservaron ambos fallos. No se probó un pago real ni se cambiaron las conexiones pendientes.

Revolut, el pago completo Payrexx TEST y Firestore remoto permanecen pendientes por decisión del usuario; ver `dashboard-pending-2026-12-06.md`. No se cambian reglas, índices, región, permisos, cuotas o facturación ni se modifican encargos reales.

Evidencias locales: `outputs/dashboard-contrast-2026-12-06/` en el espacio de trabajo padre. Incluyen selección y manifiesto iniciales, informes posteriores, capturas, `css-scope-proof.json`, `ui-regression.log`, `typecheck.log` e `instrument-oracle.json`. Los JSON iniciales comprimidos conservan su contenido mediante comprobación SHA-256 tras descomprimir, con correspondencia en `evidence-archive-manifest.json`.

## Referencias

- [W3C: contraste mínimo, placeholders y estados visibles](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html).
- [W3C: interpolación y representación de colores CSS](https://www.w3.org/TR/css-color/).
- [API oficial de axe-core](https://github.com/dequelabs/axe-core/blob/develop/doc/API.md).
