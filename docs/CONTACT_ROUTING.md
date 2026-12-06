# Direcciones y rutas de Contacto

Actualizado el 6 de diciembre de 2026. La publicación y las llamadas reales autenticadas se acreditan por separado en las evidencias del despliegue; las pruebas con respuestas simuladas no acreditan una conexión real.

## Interfaz vigente

`/kontakt` conserva el mapa regional aprobado y sus enlaces de Zürich, Winterthur y Schaffhausen. Un botón abre un planificador opcional bajo ese mapa. El componente y la consulta de configuración solo se cargan al abrirlo. No se restaura el antiguo mapa D3 ni la galería conceptual.

El visitante introduce una dirección, localidad o código postal de Suiza y pulsa Buscar o Enter. No se consulta al escribir. Los resultados de swisstopo requieren selección expresa, incluso si solo hay uno. Un código postal o localidad identifica un punto aproximado; la interfaz lo explica. No confirma cobertura comercial ni disponibilidad.

El servidor fija la sede en Seewadelstrasse 3, 8203 Schaffhausen: `[8.655662, 47.699447]`. Cada sentido solicita un cálculo independiente al proveedor. Distancia y duración proceden de su respuesta, no de una línea recta. El tiempo es una estimación sin tráfico en directo; el perfil driving-car no certifica restricciones de altura, carga o circulación de una furgoneta.

La geometría se proyecta sobre las coordenadas del mapa aprobado, sin estirarlo ni sustituir su geografía. Solo se dibuja si todo el recorrido y la sede caben en su extensión. En móvil se respeta el recorte original y se oculta la capa si no cabe entera. Se muestra un aviso y un enlace para abrir el trayecto completo en Google Maps; no se carga Google Maps automáticamente.

## Configuración privada

La única variable necesaria es `CONTACT_ROUTING_API_KEY`, en el servidor. No debe incluirse en JSX, variables `VITE_`, repositorio, capturas ni recursos públicos. `/api/contact/config` devuelve únicamente disponibilidad y proveedor.

El 6 de diciembre la cuenta HeiGIT muestra una Basic Key y cuota Directions V2 de 2.000 al día y 40 por minuto. La clave se ha guardado como secreto únicamente en el entorno Production del proyecto Vercel `kpfm`, con autorización del titular y manteniendo el plan gratuito. La prueba real autenticada del 6 de diciembre con Bahnhofplatz 15, 8001 Zürich devolvió HTTP 200 en ambos sentidos: 51.565,2 m / 2.697,7 s de ida y 53.180,9 m / 2.778,3 s de vuelta. La promoción exige repetir la comprobación en el despliegue candidato y en el dominio público.

La prueba real detectó y corrigió el HTTP 406 del proveedor: el endpoint GeoJSON requiere `Accept: application/geo+json`; geocodificación conserva `application/json`. Una regresión reproduce el rechazo del formato anterior.

URL vigente: `https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson`, con `Authorization` enviado solo por el servidor. Ante clave ausente, fallo, límite o ausencia de ruta, la interfaz oculta métricas y explica el estado; no usa ejemplos precalculados como sustituto.

## API y privacidad

- `GET /api/contact/config`: búsqueda y disponibilidad de rutas, sin credenciales.
- `POST /api/contact/geocode`, `{query, language}`: hasta ocho candidatos de swisstopo, con texto seguro, coordenadas y tipo.
- `POST /api/contact/route`, `{coordinates, direction}`: geometría, metros y segundos de openrouteservice.

Antes de buscar se informa de que swisstopo recibe el destino consultado y HeiGIT/openrouteservice recibe las coordenadas para calcular. La política de privacidad incorpora el mismo aviso en los seis idiomas. Solo al pulsar el enlace externo se comparten con Google Maps las coordenadas del recorrido.

Las búsquedas y coordenadas se envían en el cuerpo de la API de Kraken, no en su URL pública. Respuestas `private, no-store`. El código no registra ni persiste direcciones o rutas; no usa geolocalización. El limitador conserva solo contadores temporales de cliente acotados. Valida entrada, coordenadas en el ámbito suizo, etiquetas sin HTML, métricas finitas y geometría; impone ocho segundos, 1 MiB máximo y límites de frecuencia. La URL del proveedor y la sede no son configurables por el navegador. Los errores no incluyen secretos ni mensajes internos del proveedor.

Editar el destino borra inmediatamente selección, candidatos, métricas y trazado. Cambiar el sentido no revive resultados anteriores. Las peticiones tardías se cancelan o descartan; cerrar/remontar aborta tareas y elimina la ruta. El idioma cambia textos y formatos sin repetir una ruta válida. La interfaz utiliza controles nativos de teclado, foco visible, estados anunciados y carga diferida sin animación añadida.

## Validación

Las pruebas automatizadas de API, validación, cuotas, secretos, timeout, ambos sentidos, respuestas tardías, desmontaje, proyección geográfica y seis idiomas están en `tests/contact-*`. La comprobación visual local usa un servidor aislado identificado como TEST, con métricas simuladas y sin envío de formularios. No se debe confundir con la validación real del proveedor ni publicarlo en producción.

La comprobación de publicación debe incluir configuración activa, geocodificación real, trayectos de ida y vuelta a un lugar público, errores sin métricas obsoletas, recursos públicos sin clave, móvil de 375 px y escritorio de 1280 px. Conservar ambos mantenimientos programados y la configuración de producción de Firebase; no modificar pagos, banco, chat ni las reglas pendientes de Firestore.

## Fuentes

- [SearchServer de swisstopo](https://docs.geo.admin.ch/access-data/search.html).
- [Portal oficial HeiGIT](https://account.heigit.org/) y [API interactiva](https://playground.heigit.org/).
- [Claves solo en servidor y cuotas](https://giscience.github.io/openrouteservice/frequently-asked-questions.html).
- [Procedencia del mapa regional](./CONTACT_COVERAGE_MAP.md).
