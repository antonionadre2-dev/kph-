# Facturas: organización e idioma · 30-11-2026

El nuevo diseño utiliza el logo original solo, con la referencia y fechas a la derecha. Los datos legales del emisor quedan debajo; destinatario, dirección del servicio, conceptos y total tienen bloques separados. Cuando ambas direcciones coinciden se indica expresamente, sin repetirlas. El estado impreso se identifica como el estado al emitirse. Los documentos normales de los seis idiomas caben en una página; las facturas extensas continúan en páginas numeradas, con el talón oficial al final.

Las nuevas emisiones congelan `brandingVersion:2`. Las versiones anteriores y los PDF archivados conservan sus bytes. No se modifican precios, condiciones, calculadora, importes, pagos ni el diseño de la web pública.

## Idioma del correo y del PDF

La emisión original ya utilizaba el idioma de comunicación guardado, pero los adjuntos se solicitaban siempre en ese idioma original aunque el cliente hubiera elegido otro para un nuevo mensaje. Ahora el envío utiliza el idioma exacto de su notificación y congela los descriptores y el idioma de los adjuntos junto al correo antes de contactar al proveedor. Los reintentos reutilizan ese sobre y esos bytes. Los mensajes antiguos ya preparados siguen intactos.

La descarga privada y los detalles QR utilizan el idioma de comunicación del encargo; el idioma del administrador, una cabecera del navegador o un parámetro de consulta no lo sustituyen. No se deduce el idioma de una cuenta ajena. Un idioma necesario ausente o inválido requiere revisión y no activa un idioma arbitrario.

Cuando hace falta otra lengua se archiva una copia traducida vinculada al original verificado. No reemplaza el original ni modifica la identidad financiera. Si la copia se crea pendiente conserva el talón de la misma factura; una copia nueva tras el pago no añade un talón cobrable. Esa decisión queda congelada en la copia y no cambia en posteriores lecturas.

Títulos, servicios, fechas, importes, avisos y recibos están disponibles en DE/EN/ES/PT/IT/FR. Para ES/PT el talón mantiene la plantilla bancaria en inglés: la especificación de SIX solo ofrece DE/FR/IT/RM/EN. Fuente: [SIX, versión2.4, §3.2](https://www.six-group.com/dam/download/banking-services/standardization/qr-bill/ig-qr-bill-v2.4-en.pdf).

## Comprobación

- Recorrido local con PDF real y adaptador Resend simulado: seis idiomas elegidos, cuenta de administrador en otra lengua, cuerpo y adjunto coincidentes, cambio de preferencia entre eventos, recibo, respuesta429 y reintento con el mismo sobre, clave y adjuntos.
- Revisión visual de las seis facturas y de documentos extensos, recibo y dos informes de una página. No se han generado facturas reales ni enviado correos reales para probar esta entrega.
- Diez documentos históricos sin diseño2 siguen byte por byte idénticos. Lectura independiente del QR de la nueva muestra PDF mediante zxing-cpp; datos SIX ficticios y TEST0,00, nunca datos bancarios reales en evidencias.
- No se han añadido permisos, proveedores, bibliotecas, índices ni reglas. Los nuevos metadatos de diseño/copia se guardan en los archivos privados ya existentes, bajo las mismas comprobaciones de acceso.

## Adjuntos de alcance más amplio

El documento del panel exige informe previo y visto bueno antes de programar. Se entregan el diagnóstico de seis puntos, ejemplos de los correos actuales y el plan de empresas; no se implementan todavía esos apartados. El ZIP de la portada se revisa como referencia y no sustituye la presentación Mi Kraken ya aprobada por una orden incluida en el archivo.
