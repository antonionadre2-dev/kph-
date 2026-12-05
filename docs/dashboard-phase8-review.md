# Fase 8 · Área de cliente y panel en móvil

Esta fase adapta la presentación y el uso con teclado. La fuente de referencia es la publicación `db5f1420deb4b87dd8ad96fb25189adcf8ec81f1`. No modifica precios, estados de encargos, cobros, plazos, permisos ni servicios remotos. Firestore sigue pendiente; no se cambian reglas, índices, región, cuotas o facturación.

## Presentación

El área de cliente usa una cabecera de 56 px y una única barra inferior. El espacio reservado al final coincide con la altura de esa barra y su zona segura. En horizontal la barra conserva iconos y etiquetas en una fila; las etiquetas siguen traducidas y los nombres completos permanecen en las etiquetas accesibles. Los formularios móviles mantienen texto de 16 px para evitar el zoom automático de entrada de iOS.

Inicio conserva el servicio próximo, su estado, el acceso al detalle, los pasos de una solicitud, las viviendas y sus acciones, el último servicio y la información sobre solicitudes sin cuenta. Se reduce el espacio ornamental y se aprovechan dos columnas en horizontal. Los borradores, errores y solicitudes caducadas mantienen su orden de lectura; una cantidad no acotada de avisos o viviendas no se oculta para forzar una altura fija.

El panel del propietario compacta contadores, colas y avisos sin quitar filas, importes o acciones. La búsqueda conserva una entrada real de al menos 44 px. En la ficha aparecen primero Llamar y WhatsApp cuando el teléfono guardado permite construir esos enlaces. Cancelar conserva su confirmación y se separa visualmente de las demás acciones.

Los teléfonos se leen de la instantánea original del encargo. Los números nacionales suizos y los prefijos internacionales explícitos se convierten en enlaces válidos; no se cambia el teléfono guardado o mostrado. Un número local ambiguo mantiene Llamar y no inventa un destino de WhatsApp. Validar el formato no acredita que exista el número o que utilice WhatsApp.

En los espacios privados móviles se reutiliza el pie legal compacto de la pantalla de acceso, con sus tres enlaces en seis idiomas. Las páginas públicas y las vistas de escritorio conservan su pie completo. El chat del cliente se abre desde la barra inferior: la burbuja flotante redundante se oculta en móvil para no tapar las tarjetas. Al cerrar se recupera el foco en el botón que lo abrió o en un acceso visible.

## Teclado

El menú móvil del propietario recibe el foco, tiene cierre visible y conserva Tab dentro del menú. Escape lo cierra y devuelve el foco al botón. El contenido queda inerte mientras está abierto y se restaura el desplazamiento al cerrarlo. Si se abre una confirmación nativa sobre el menú, el menú cede Tab y Escape a esa confirmación. La ventana de cierre de sesión conserva su propio bucle de foco y no ejecuta la salida al cancelarla.

## Validación y límites

Las pruebas usan los componentes reales, Auth y datos sintéticos, almacenamiento en memoria y proveedores bloqueados. Las medidas de geometría proceden de un servidor de desarrollo; no se presentan como mediciones de velocidad de producción. La jornada poblada es una proyección explícita de cuatro encargos y una conversación para probar la presentación: no acredita ni sustituye el filtrado real de TEST que ya aplica el servidor.

Se comprueban 390×844, 844×390, 1440×900 y 1200×668 en alemán y español, con una pasada adicional de navegación a 375 px en las seis lenguas y a 320 px en alemán. Las medidas del documento incluyen el pie legal y la reserva de navegación. Se conservan por separado las medidas del área principal y las de la página completa.

La comprobación incluye entradas táctiles, ausencia de desplazamiento horizontal, ficha y confirmación de cancelación sin enviar, menú, cierre de sesión cancelado, chat sin enviar y recorrido guiado. No se realizan cobros, reembolsos, envíos a clientes ni escrituras en producción. iPhone y Android físicos, proveedores TEST conectados y la comprobación integral de una cuenta real siguen siendo comprobaciones separadas.

Los resultados, capturas y límites finales se entregan en `outputs/dashboard-phase8-mobile-2026-12-05`. La fase se prepara para revisión; la publicación requiere el visto bueno de las capturas indicado en el plan por fases.

## Resultado de revisión local

- Suite completa: 1.729 pruebas, 1.716 aprobadas, 13 omitidas y cero fallos. Tras el guardado de alcance del pie para el área personal antigua del propietario: 13 comprobaciones focalizadas aprobadas. TypeScript: correcto.
- Navegador: 482 comprobaciones seleccionadas con procedencia explícita, 16 escenarios principales, siete de idiomas/tamaños, cuatro flujos de detalle/menú/salida y cuatro recorridos con 24 pasos. Hay cuatro aperturas/cierres de chat y comprobaciones de las otras pestañas. Ningún error JS, petición externa o respuesta HTTP fallida en el resultado final seleccionado.
- Altura total móvil, incluido pie y reserva inferior: Inicio 1,57–1,89 pantallas; Hoy con la jornada sintética descrita, 1,51–2,07. Cabecera del cliente 56 px y controles efectivos comprobados de al menos 44×44 px. Sin desplazamiento horizontal.
- Una pasada visual final de cuatro escenarios y 28 comprobaciones verifica también el acabado navy/mint de la barra horizontal, con fuentes y huellas finales. La condición de alcance del pie y los ajustes de tipos no cambian los estados normales medidos; su procedencia se documenta por separado.
- El diagnóstico local de CLS con 300 ms artificiales de API queda por debajo de 0,05 antes y después. No acredita rendimiento autenticado de producción.
- No se cuentan como éxito los intentos interrumpidos por falta de espacio ni las verificaciones de oclusión sustituidas. Los controles dentro de contenido desplazable se llevan al área útil antes de comprobar su destino de pulsación; se reservan la cabecera, la barra fija y las zonas seguras.

Evidencias: `browser/proof.json`, `browser/summary.json`, `browser/navskin-proof.json`, capturas y registros de la carpeta de entrega. La preview se inicia explícitamente desde el repositorio con `node --import tsx ../../dashboard-phase8-mobile-2026-12-05/browser/serve.mjs --start --port 4368`. Usa sólo datos locales sintéticos; las rutas públicas/legales fuera de la fixture muestran un límite de prueba explícito.
