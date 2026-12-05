# Fase 6 · Recorrido del área de cliente

Revisión local de la fase de recorrido guiado. La rama incluye las fases anteriores; esta entrega no despliega código ni modifica servicios remotos. Firestore remoto sigue pendiente: no se cambia plan, cuota, región, reglas ni índices. No se modifican precios, calculadora ni condiciones.

## Comportamiento

- Un cliente autenticado sin preferencia anterior recibe la bienvenida cuando termina de cargar su cuenta. Se conserva el texto alemán solicitado y su traducción en las seis lenguas. «Más tarde», Escape o cerrar guardan la decisión de omitirlo; terminar guarda la finalización.
- La preferencia utiliza el campo existente `onboarding` del perfil privado y las rutas de cuenta autenticadas. Una lectura no escribe ni repara datos. La ausencia permite una primera bienvenida; un valor corrupto no activa automáticamente el recorrido. Las decisiones ya guardadas permanecen silenciosas al volver a entrar desde otro navegador.
- Solo se ofrece a clientes. El área personal del propietario no muestra un botón de recorrido sin función. En Mi cuenta queda un único botón para repetirlo. Repetir un recorrido guardado conserva su estado anterior. Al salir de una repetición se vuelve al botón de Mi cuenta, se desplaza para mostrarlo y se recupera el foco.
- Los pasos siguen este orden: solicitar un servicio, viviendas y sus fotos, encargos, facturas, chat y cuenta. Se ordenan de igual manera los accesos del cliente y se añade el acceso al chat existente. Facturas y chat se omiten cuando no están disponibles. Un chat deshabilitado tampoco se presenta como un botón utilizable.
- Se resaltan botones, no títulos. En escritorio el primer paso señala Solicitar un servicio; en móvil señala su acceso en la barra inferior. Los demás pasos señalan sus controles de navegación. Antes de medirlos se prepara la sección y se desplaza el botón a la vista. Los trabajos pendientes se cancelan al cerrar, cambiar de paso o cambiar de cuenta.
- La burbuja mide 320 px y se reduce para dejar margen en pantallas estrechas. Se coloca junto al botón, con flecha, sin tapar el botón ni la barra inferior. La flecha se dibuja fuera de la zona desplazable de la burbuja para que no quede cortada.
- Los textos de cada paso son breves, con un máximo de cuatro líneas en las vistas comprobadas. Hay puntos de progreso, Anterior, Siguiente, Omitir y cierre. Los controles tienen al menos 44 px. Funcionan flechas izquierda/derecha, Tab y Escape, con el foco dentro del diálogo.
- Los títulos y el contenedor principal no reciben marcos de foco; los controles conservan `:focus-visible` para teclado. Se respeta reducir movimiento. La burbuja flotante del chat se oculta durante el recorrido para no tapar el botón explicado y reaparece al cerrarlo.
- Las etiquetas móviles son breves y traducidas; el nombre completo sigue siendo la etiqueta accesible. La barra utiliza su número real de accesos y no hereda las cinco columnas antiguas del CSS de Facturas. También se conserva una sola barra en ventanas bajas.

## Persistencia y seguridad

La identidad y el permiso de la escritura se comprueban en el servidor. No se acepta otro UID ni una propiedad de propietario en el cuerpo. Las respuestas tardías de una cuenta anterior no pueden actualizar la nueva sesión. Las escrituras fallidas no se presentan como guardadas; se muestra el aviso de sincronización. El estado incierto tras perder una respuesta se reconcilia mediante una nueva lectura de la cuenta, sin inventar una finalización local.

No se crean colecciones ni una migración masiva. Tras una futura publicación, un cliente existente sin metadatos del recorrido puede recibir su primera bienvenida; completar u omitir escribe el campo existente de su propio perfil. Los perfiles con finalización u omisión previas no se reinician.

## Pruebas y límites

Las pruebas utilizan cuentas y datos sintéticos, el transporte HTTP y los componentes de la aplicación, con Auth, almacenamiento y proveedores externos sustituidos expresamente. La prueba de Facturas muestra una lista vacía autorizada para verificar su paso; no acredita emitir ni pagar una factura. El chat no se abre ni envía mensajes durante el recorrido.

Las medidas y capturas se guardan en `outputs/dashboard-phase6-test-2026-12-05`. Se comprueban las seis lenguas a 1440×900, 1200×668, 390×844 y 844×390, además de alemán a 320 px. La revisión incluye completar, omitir, recargar, repetir, foco, teclado, puntos, funciones ausentes, chat deshabilitado y fallo de guardado.

Los emuladores y los proveedores TEST reales no se inician para esta revisión. Los móviles físicos y la validación conectada de las fases anteriores siguen pendientes antes de publicar el conjunto. Las capturas de Chrome con tamaños móviles no se presentan como pruebas en iPhone o Android físicos.


## Resultado de cierre

- Batería completa: 1.719 pruebas, 1.706 aprobadas, cero fallos y 13 omitidas por necesitar emuladores o servidores de prueba específicos. TypeScript y compilación: correctos. La compilación conserva el aviso conocido de `import.meta` al generar CJS; no impide producir los archivos.
- Geometría: seis idiomas en los cuatro tamaños indicados, más alemán a 320×720: 25 escenarios, 150 pasos medidos. Burbujas de 320 px, o 296 px en pantalla de 320. Los textos usan como máximo dos líneas en estas capturas; los controles miden al menos 44 px. No hay solapamiento con el botón ni la barra inferior, ni cortes de los accesos de navegación.
- Ciclo de uso: 57 comprobaciones adicionales de recarga, persistencia, foco visible tras repetir, teclado, puntos, reducir movimiento, funciones ausentes, proveedor de chat no disponible y fallo de guardado. El chat deshabilitado se omite tras una espera acotada de 1.629 ms; los indicadores de funciones ausentes se filtran de inmediato.
- La prueba final combina la ejecución de geometría con las comprobaciones posteriores de ciclo de uso. `geometryProvenance` identifica las mediciones reutilizadas y excluye los fallos de arranque de la fixture, corregidos antes de las comprobaciones finales. El resultado combinado tiene 3.481 comprobaciones aprobadas, cero excepciones del navegador y cero peticiones externas. La ejecución inicial con el conflicto de cinco columnas queda conservada como diagnóstico, no como resultado final.
- La fixture respeta el mismo resolutor de idioma que la web al recargar. La lista de facturas sigue siendo una lista sintética vacía; no se afirman pruebas nuevas de emisión, cobro, correo o Firebase conectado.

Evidencias en la carpeta de entrega: `Revision-Fase-6.html`, `browser/proof.json`, `browser/proof-lifecycle.json`, capturas, `full-suite.log`, `typescript.log`, `build.log` y `changed-files.json`. La preview local se abre con `node --import tsx scripts/dashboard-phase6-test-server.ts --start --port 4364` y conserva datos solo durante ese proceso de prueba.
