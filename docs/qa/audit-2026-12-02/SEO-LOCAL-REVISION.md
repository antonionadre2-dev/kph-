# SEO de la auditoría del 02.12.2026 — revisión local

Esta preparación corresponde al apartado G. No autoriza su publicación: el usuario pidió publicar primero A y revisar capturas de los demás apartados antes de publicarlos.

## Páginas nuevas

- `/umzugsreinigung`: proceso, tabla de precios leída del motor existente, garantía tomada de las AGB y lista de preparación. Enlaza las tres ciudades y la guía de Zúrich.
- `/ratgeber/wohnungsabgabe-zuerich-checkliste`: preparación de documentos, salida, limpieza, accesos, confirmación y llaves. Enlaza fuentes oficiales y el calculador.
- Ambas tienen alemán, inglés, español, portugués, italiano y francés, HTML real generado con el mismo componente React, canonical propio, hreflang recíproco y entrada en sitemap. Se pasa de 150 a 162 URLs revisadas.
- `/umzugsreinigung-zuerich` redirige con 301 a `/umzugsreinigung/zuerich` en un salto. Conserva el idioma, los parámetros y el fragmento.

## Metadatos

La medición de la fuente anterior reproduce los 19 títulos de más de 60 caracteres y las 46 descripciones de más de 160 de la auditoría. Las 162 versiones preparadas quedan dentro de ambos límites. Son alternativas editoriales completas, sin cortar cadenas por número de caracteres.

La portada alemana usa el título solicitado, `Umzugsreinigung Zürich mit Abnahmegarantie | Kraken PFM`, y una descripción de 150 caracteres. El H1 continúa siendo `Umzugsreinigung Zürich`. Los importes, tarifas, reglas del calculador y documentos legales no se han modificado.

## Fechas reales del contenido

`src/seo/content-modified.json` guarda una fecha por ruta e idioma y su procedencia. Para contenido anterior conserva el máximo de las fechas de los commits registrados de sus archivos principales; no usa cambios en header, footer ni scripts de build. Los metadatos o contenidos efectivamente editados en esta auditoría se fechan el 02.12.2026.

`scripts/generate-sitemap.mjs` únicamente lee esas fechas. No usa la fecha de ejecución para rellenar `lastmod`. Cuando se modifique una página en el futuro, habrá que revisar su entrada y actualizar fecha y procedencia; un build por sí solo no constituye una modificación editorial.

## Contenido específico de Zúrich

La página conserva la tabla calculada, alcance de la garantía, contacto y enlace directo a AGB. Las explicaciones comerciales comunes se consultan en el nuevo hub, mientras que el artículo de Zúrich se centra en dirección, barrio, entrada, estacionamiento, ascensor y coordinación con la administración. Su esquema FAQ coincide con las cuatro preguntas visibles de esa página: dos locales y dos con las reglas de precio y la garantía íntegra tomadas de las fuentes vigentes.

Se comprobó el 02.12.2026 que las fuentes primarias respaldan los dos datos municipales utilizados:

- La división de la ciudad en doce distritos y 34 barrios estadísticos: [Open Data de la Ciudad de Zúrich](https://data.stadt-zuerich.ch/dataset/geo_statistische_zonen).
- La posibilidad de solicitar reserva de aparcamiento para mudanzas: [Ciudad de Zúrich: Parkplatzreservation](https://www.stadt-zuerich.ch/de/stadtleben/notfall/standorte-der-stadtpolizei/parkplatzreservation.html). Los plazos y la disponibilidad se consultan allí; no se presentan como condiciones ni como gestión incluida de Kraken.

La guía también enlaza [la información de los tribunales de Zúrich sobre el momento de devolución](https://www.gerichte-zh.ch/de/themen/miete/kuendigung-rueckgabe/rueckgabe-und-ausweisung/zeit-der-rueckgabe), sin inventar un plazo de entrega aplicable a todos los contratos.

## Cómo se midió la repetición

`tests/helpers/seo-duplicate-sentences.mjs` compara frases del contenido de `<main>`, excluyendo navegación, cabecera y celdas de tabla. Normaliza nombres de ciudades, cantidades, acentos y puntuación; conserva frases de al menos seis palabras. Así cambiar solo la ciudad o una cifra no cuenta como texto único.

Con exactamente este método, Zúrich en alemán pasa de **58/90 frases repetidas (64,4 %)** a **22/60 (36,7 %)** respecto a Schaffhausen o Winterthur. En las otras cinco lenguas queda entre **37,7 % y 38,7 %**. La cifra inicial de 72 % aportada en la auditoría utiliza un método no entregado; no se afirma que ambas mediciones sean idénticas.

## Propuesta para las otras páginas de servicio — sin reescribirlas

Mantener precios y condiciones comunes en el catálogo/hub. Cada combinación de ciudad y servicio debería responder a una necesidad local concreta con una selección breve de información comprobada, en vez de añadir párrafos intercambiables.

| Servicio | Diferenciación propuesta antes de escribir |
| --- | --- |
| Ventanas | Qué datos de apertura, altura y acceso seguro necesita la solicitud; cuando sea relevante, enlace municipal comprobado sobre estacionamiento para esa dirección. No prometer acceso a fachadas o trabajos en altura no confirmados. |
| Limpieza periódica | Organización de llaves, frecuencia, estancias y prioridades para la vivienda concreta. Usar ejemplos aprobados por el propietario o casos reales autorizados, sin atribuir tipos de vivienda a una ciudad sin respaldo. |
| Limpieza a fondo | Materiales, residuos y zonas que necesitan atención; alcance elegido y datos que permiten evaluar el trabajo. Diferenciar mediante casos reales autorizados cuando existan. |
| Pequeñas mudanzas | Recogida y destino, plantas, ascensor, paso de puertas y recorrido entre vehículo y entrada. Mostrar solo el vehículo y capacidad confirmados; verificar por ciudad los enlaces municipales de acceso o aparcamiento que se incluyan. |

No se han reescrito esos doce artículos. La línea compartida sobre pago en las tres páginas de mudanzas pertenece al apartado C2 y procede de `src/config/payment-methods.ts`; los métodos Payrexx permanecen vacíos hasta verificarlos. No se han añadido reseñas, estrellas, fotos de trabajos ni afirmaciones nuevas de seguro.

## Comprobaciones

Las pruebas específicas comprueban las dos páginas en seis idiomas, datos reales del motor, garantía de la fuente actual, 301, canonical/hreflang/sitemap, procedencia de las fechas, límites editoriales y repetición inferior al 40 %. La revisión visual y la medición de red deben hacerse sobre el build conjunto para las capturas que aprobará el usuario. No se han enviado solicitudes de indexación de contenido todavía sin publicar.
