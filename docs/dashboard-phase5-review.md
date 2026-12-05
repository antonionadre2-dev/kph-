# Fase 5 · Mensajes para revisión

Esta fase completa el diseño Direct ya aprobado y las funciones de Mensajes del documento principal. Se prepara y comprueba en TEST local con cuentas, viviendas, fotos y mensajes ficticios. La fase 4 permanece en la base de esta rama; su comprobación con proveedores reales y la publicación del conjunto siguen pendientes. La web pública no se modifica en esta entrega.

## Comportamiento

- «Nuevo mensaje» busca por nombre o correo en un directorio autorizado y paginado de veinte en veinte. Conserva cada UID, incluso si dos cuentas tienen el mismo correo. Elegir un cliente abre su hilo, sin enviar nada. Se comprueban de nuevo la cuenta verificada, su pertenencia a Kraken, el entorno y su estado antes de abrirla.
- El proyecto de Firebase también contiene otras aplicaciones. No se enumeran todas sus cuentas ni se amplían permisos. El directorio identifica expresamente su cobertura parcial: clientes de Kraken con perfil conocido y cuenta vigente; una cuenta de Auth sin prueba de pertenencia a Kraken no se ofrece como destinatario. No se afirma haber localizado esas otras cuentas.
- Panel, ficha del encargo y respuesta de correo TEST utilizan la misma conversación por UID. Los mensajes y las citas conservan la referencia pública autorizada del encargo. La interfaz muestra un separador cuando cambia el contexto y mantiene la referencia accesible en cada mensaje; no sustituye una referencia ausente por el identificador interno.
- Las respuestas TEST por correo verifican remitente y ruta firmada por cuenta y encargo. Si un resumen contiene mensajes de varios encargos, la respuesta queda en General en vez de adjudicarse arbitrariamente a uno. Las rutas anteriores continúan siendo compatibles.
- El aviso del propietario conserva el cerrojo de diez minutos y el contador de conversaciones sin responder. Hoy vuelve a consultar su cola canónica al volver a Hoy o cuando cambian las conversaciones conocidas o su estado de respuesta; no añade una lectura del dashboard por cada texto o lectura del hilo. Si esa consulta falla, muestra la cola como no disponible y permite reintentar, en vez de inventar cero.
- Solo en la bandeja conectada del propietario se usa navegación de 72 px y un espacio limitado a la ventana. Se elimina la cabecera grande duplicada. Las demás secciones conservan navegación completa, calendario, perfil y pie. Al salir de Mensajes se recupera su distribución normal.
- El compositor queda dentro de la conversación; el historial y la lista tienen desplazamiento propio. En móvil se pasa de la lista al hilo y se vuelve con la flecha. La altura visible se adapta al teclado mediante `visualViewport`; sus escuchadores se retiran al salir.
- El panel de información conserva su preferencia de apertura. «Fotos compartidas» consulta todos los manifiestos autorizados del hilo, con paginación independiente de los últimos treinta mensajes. Se omiten imágenes borradas, caducadas y copias independientes de viviendas o encargos. La respuesta contiene referencias, sin rutas de objetos ni enlaces firmados.
- Las fotos de los mensajes mantienen la composición de una, dos o varias imágenes y «+N»; el panel de información permite ver todas las miniaturas cargadas. Ampliar, recorrer, descargar y guardar en una vivienda conservan las comprobaciones existentes. La cámara del cliente se abre directamente y copiar informa si es necesaria una selección manual.

Se conservan Manrope, navy, mint, las burbujas, los grupos, las respuestas rápidas editables, las horas de Zúrich, las seis lenguas del cliente y las versiones ES/DE del panel. Un mensaje fuera de horario solo genera el agradecimiento después de enviarse; abrir un chat vacío no lo genera. El propietario que entra en su área personal conserva su rol y accede al panel, sin intentar conversar consigo mismo.

## Pruebas y evidencias

Los resultados de cierre se guardan en `outputs/dashboard-phase5-test-2026-12-05`: pruebas de servicio, HTTP e interfaz, mediciones, capturas y comparación con el diagnóstico histórico. Los resultados conectados del 4 de diciembre se conservan como antecedentes y no se presentan como una nueva comprobación de esta revisión.

La nueva fixture usa los componentes React, el transporte HTTP y los servicios reales, con almacenes, Auth, reloj y correo sustituidos de forma explícita por datos de prueba. Incluye dos clientes, una cuenta de propietario, un directorio mayor que una página, doscientos mensajes y treinta y seis fotos repartidas fuera y dentro del último tramo. Se verifican las autorizaciones cruzadas, la paginación, la idempotencia, las referencias y la ausencia de efectos al renderizar o seleccionar un destinatario.

La revisión de geometría incluye 1440×900, 1200×668, 390×844 y 844×390, tanto propietario como cliente. Se miden el alto del documento, el compositor, el ancho de conversación con información cerrada, las burbujas de una línea y los controles táctiles. El pie real de la web está incluido en la fixture. Las comprobaciones de teclado simulado no sustituyen un iPhone o Android físico.

## Datos y configuración pendiente

No hay nuevas colecciones, migración masiva, combinación de cuentas ni cambios de precios, calculadora o condiciones. Se añaden metadatos opcionales compatibles (`bookingReference` y `lastPhotoCount`) y tres lecturas autorizadas: `/chat/recipients`, `/chat/photos` y `/chat/admin-queue`. El directorio usa los perfiles privados existentes y la galería sus manifiestos existentes. El contador consulta solo metadatos acotados de chat y los perfiles de los candidatos, sin releer encargos ni datos financieros. Un fallo o más de quinientas conversaciones deja la cola como no disponible.

La configuración pública de chat de `krakenpfm.ch` respondió 200 y señaló el entorno de producción. Esta comprobación fue anónima, sin consultar clientes ni efectuar operaciones; no acredita una nueva prueba de acceso, mensajes, correo o fotos reales. No se cambian esas banderas ni credenciales.

La recepción de respuestas por correo en LIVE sigue sin conectar. La ruta pública devuelve un rechazo explícito `503 CHAT_RECEIVING_NOT_CONFIGURED`, sin leer mensajes ni iniciar proveedores. Para activarla faltan un dominio receptor con MX dedicado, un webhook verificado, autorización de lectura de mensajes entrantes y la adaptación/verificación del remitente y la ruta UID/encargo en LIVE. No se reutiliza una clave autorizada solo para TEST ni se modifica la recepción de Outlook.

Antes de producción quedan las pruebas con las cuentas y proveedores TEST reales y el teclado físico en iPhone/Android, además del visto bueno de revisión. Firestore remoto sigue pendiente: no se cambia cuota, facturación, región, reglas ni índices. No se envía ningún mensaje o correo a clientes reales y no se ejecuta ningún pago, devolución o borrado real.

Esta entrega utiliza una preview local de proceso único. La demo remota temporal de la fase 4 conserva únicamente utilidad visual: su memoria entre instancias no ofrece una prueba fiable de guardado. No se crean nuevas cuentas, servicios ni despliegues para esta fase.

## Resultado de la revisión del 5 de diciembre de 2026

- Batería completa: 1.687 pruebas, 1.674 aprobadas, cero fallos y 13 omitidas. Las omitidas necesitan los servidores de chat o emuladores locales indicados en el registro; no se presentan como pruebas con Firebase real.
- TypeScript y compilación de producción: correctos. La compilación mantiene el aviso conocido de `import.meta` al empaquetar CJS; no impide generar los archivos. No se ha desplegado esa compilación.
- Navegador: 272/272 comprobaciones, 32 combinaciones de rol/idioma/tamaño y ocho mediciones de teclado simulado. Sin errores de JavaScript, peticiones externas ni recursos locales ausentes. También pasa reducir movimiento: salto inmediato al último mensaje y sin animación de los mensajes.
- Historial: 25/25 comprobaciones adicionales con fotos cuya autorización se retrasa 800 ms. Deriva inferior a 0,5 px al anteponer mensajes; las tres vistas siguen las fotos iniciales hasta el final y el botón llega al último mensaje en menos de 450 ms. Se cargan 200 mensajes sin duplicados.
- Navegación y Hoy: 39/39 comprobaciones. En móvil y escritorio, el propietario entra desde su área personal al panel sin abrir un chat consigo mismo. Los textos y las lecturas de una misma conversación pendiente no vuelven a consultar la cola ni el dashboard. Cambiar el estado de respuesta o regresar a Hoy solicita una sola cola canónica. Un 503 muestra «no disponible» y el reintento se recupera. El resto de contadores y la fecha del resumen permanecen iguales. La regresión de una conversación contestada fuera de las 200 iniciales se comprueba sobre la expresión real del componente.
- Directorio: 70 cuentas verificadas de Kraken, búsqueda y páginas de 20. Galería: 36 fotos de todo el historial, frente al tramo inicial de 30 mensajes. Todas son sintéticas.

A 1200×668, el documento mide 668 px; la conversación con información cerrada mide 766 px de ancho, la cápsula de escritura 44 px de alto y su borde inferior queda en 631 px. Las burbujas de una línea miden 37 px. El pie real está oculto únicamente en el espacio de Mensajes y se restaura al salir.

Los registros iniciales conservan dos regresiones detectadas (anclaje al cargar fotos y desplazamiento hasta el último mensaje), corregidas antes de esta revisión. El primer recorrido completo también tuvo un timeout aislado del navegador; el recorrido final completo y la prueba enfocada en vertical y horizontal terminaron sin ese fallo.

Evidencias: `browser/proof.json`, `scroll/proof.json`, `navigation/proof.json`, `full-suite.log`, `typescript.log` y `build.log`, junto a las capturas y `Revision-Fase-5.html` de la carpeta de entrega.
