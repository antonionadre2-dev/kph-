# Contraste del área de Kraken · 6 de diciembre de 2026

Se refuerzan los textos secundarios de cliente, propietario, facturas y chat. Las referencias de encargos, etiquetas, fechas, textos de ayuda, pasos futuros y encabezados de tabla usan un gris azulado más oscuro. El perfil lateral y los placeholders corregidos conservan opacidad completa. Los colores navy/mint, estados semánticos y logotipos permanecen.

El foco de teclado de los controles corregidos combina verde oscuro y una banda blanca interior. El verde se distingue sobre blanco y mint; la banda blanca se distingue sobre navy. No se añaden marcos a títulos ni páginas.

La comparación de árboles CSS verifica que las seis hojas conservan reglas y selectores; solo cambian `color`, `opacity`, `outline` y `box-shadow`. Se conservan tamaños, tipografía, espaciado y estructura. No cambian precios, calculadora, condiciones, estados, permisos, autenticación ni lógica financiera.

## Comprobación local

La fixture de las fases anteriores usa el árbol React y los handlers actuales con identidades, datos y almacenamiento en memoria. Se recorren cliente y propietario en alemán y español a 1440×900, 1200×668, 390×844 y 844×390. Se añaden dos fixtures locales de `InvoicePanel` para presentar los estados que la lista vacía anterior no permitía revisar: lista, pendiente, vencido, pagado, anulado, devolución parcial/total, revisión, vacío, error, carga y registro manual. Las cuentas y facturas son ficticias; el IBAN es inválido y la imagen dice que no es un QR. Los callbacks financieros están bloqueados y las fixtures exigen desarrollo en 127.0.0.1.

La revisión usa axe-core 4.14.1 instalado fuera de las dependencias de la aplicación. El umbral de texto es 4,5:1 también para títulos grandes, conforme a la petición. Los estados adicionales abren formularios, detalle de encargo, cancelación sin enviarla, chat, respuesta citada, respuestas rápidas, fotos, información, nuevo mensaje, cierre de sesión, hover y foco. Los controles inactivos y logotipos no se contabilizan como texto aprobado.

Antes se seleccionaron 280 escenas únicas con 377 observaciones de fallo directo; son apariciones repetidas de los mismos estilos, no 377 defectos distintos. Los intentos parciales y la pasada preliminar que reemplazaba opciones predeterminadas del auditor se conservan separados. La selección conserva la procedencia de cada escena y sus huellas CSS.

Las primeras 180 escenas posteriores —104 principales y 76 de facturas— completaron la revisión sin fallos directos de color. La comparación final de estados adicionales se registra después del cierre de la matriz.

Las 29 pruebas existentes de interfaz seleccionadas y TypeScript global pasan. La validación AST de las seis hojas confirma el alcance cosmético descrito. No se añaden dependencias al producto.

## Casos que requieren interpretación

Un resultado incompleto del auditor no se convierte en aprobado. Se conservan por separado degradados, imágenes, solapamientos, texto parcialmente oculto y contenido demasiado corto. Como ayuda adicional se captura el fondo pintado con los glifos temporalmente ocultos, manteniendo colores, fondos y geometría. Se contrasta con el color calculado del texto y una calibración RGB; los casos con efectos, máscaras, oclusión conocida o geometría fuera de captura permanecen pendientes.

Este muestreo es conservador: el rectángulo completo de un control nativo puede incluir su borde y producir un mínimo bajo aunque el placeholder sobre el fondo blanco pase. Una línea que cruza la barra inferior fija puede incluir la sombra de esa barra. Ninguno de esos resultados aislados prueba un fallo del texto cuando se desplaza a una zona libre. No se corrigen colores a ciegas a partir de esos mínimos, ni se atribuye una certificación integral de accesibilidad a esta pasada.

El oráculo local del instrumento pasa once controles: texto negro válido, gris insuficiente, textarea con banda superior oscura, máscara alfa, opacidad de un descendiente, superposición, inactivo y retirada de la máscara. El primer intento no pudo serializar un elemento del navegador; otro control positivo conservaba por error un text-fill `!important` que impedía ocultar sus glifos y produjo un rechazo conservador. Se corrigió solo el ensayo y se conservaron ambos registros. No se mezclan esos intentos con la pasada aprobada.

## Publicación y pendientes

La integración se prepara únicamente para TEST y revisión visual. Las pruebas de escritorio/móvil son Chrome con tamaños emulados; no se presentan como pruebas físicas de iPhone/Android, Firefox o Safari. Los límites del objetivo global 9/10 siguen vigentes.

Revolut, el pago completo Payrexx TEST y Firestore remoto permanecen pendientes por decisión del usuario; ver `dashboard-pending-2026-12-06.md`. No se cambian reglas, índices, región, permisos, cuotas o facturación ni se modifican encargos reales.

Evidencias locales: `outputs/dashboard-contrast-2026-12-06/` en el espacio de trabajo padre. Incluyen selección y manifiesto iniciales, informes posteriores, capturas, `css-scope-proof.json`, `ui-regression.log`, `typecheck.log` e `instrument-oracle.json`. Los JSON iniciales comprimidos conservan su contenido mediante comprobación SHA-256 tras descomprimir, con correspondencia en `evidence-archive-manifest.json`.

## Referencias

- [W3C: contraste mínimo, placeholders y estados visibles](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html).
- [W3C: interpolación y representación de colores CSS](https://www.w3.org/TR/css-color/).
- [API oficial de axe-core](https://github.com/dequelabs/axe-core/blob/develop/doc/API.md).
