# Recorrido guiado conectado · 6 de diciembre de 2026

La preview TEST existente superó nueve comprobaciones conectadas del recorrido guiado y de separación de accesos. Se usaron cuatro perfiles independientes de Chrome y cuentas reales de Firebase TEST, con entrada por correo y contraseña. No se simularon la autenticación, los endpoints ni la persistencia del perfil.

Origen: `https://kpfm-chat-test-20261203.vercel.app`. La referencia de publicación sigue siendo el despliegue `dpl_9shXYb9yPAe3wTuWf1s6a5e3AZkW`, código de producto `6cdc5119cd5be134efbcc65ff4bb9e8c79ef1621`. Esta entrega agrega pruebas y documentación; no cambia el producto ni crea otro despliegue de producción.

## Resultado

| Comprobación | Resultado conectado |
| --- | --- |
| Completar la bienvenida | Cinco pasos en español a 375 × 812; preferencia `completed` guardada por la interfaz y confirmada en servidor |
| Entrar desde otra sesión | Otro perfil de navegador, con inicio de sesión independiente en alemán, recibió `completed` y no abrió la bienvenida |
| Navegar de nuevo al documento | La preferencia siguió presente después de una navegación completa al dashboard |
| Repetir el recorrido | Cinco pasos en alemán a 1280 × 900; no se volvió a escribir la preferencia y el foco regresó al botón para repetir |
| Cerrar una repetición con Escape | Se conservó `completed`, sin otra escritura |
| Elegir «Más tarde» | La interfaz guardó `dismissed` y el servidor lo confirmó |
| Volver desde una tercera sesión de cliente | Conservó `dismissed`, tanto al entrar como al navegar de nuevo al documento |
| Intentar acceder como propietario desde la cuenta de cliente | La página no mostró el panel; la API privada de caja devolvió 403 `FORBIDDEN`, sin datos |
| Entrar con la cuenta de propietario | Una cuarta sesión real mostró el panel de administración y no el recorrido de cliente |

Se midieron diez pasos: cinco por cada recorrido completo. Todos quedaron dentro del viewport, sin desbordamiento horizontal, con el foco de teclado contenido en el diálogo. Los textos y el número de indicadores se compararon con el catálogo del idioma activo. La guía mantuvo cerrado el chat mientras señalaba su acceso.

La preview tiene facturas desactivadas. Por eso se muestran cinco pasos —solicitud, viviendas, encargos, chat y cuenta— y se omite Facturas. No se presenta esta prueba como un recorrido conectado de seis funciones habilitadas.

## Seguridad, datos y limpieza

El ejecutor exige autorización explícita de escritura TEST, proyecto y origen fijos, y archivos privados concretos. Comprueba el UID y proyecto de la respuesta real de Firebase antes de usar la interfaz. Su control de peticiones permite las lecturas, la preferencia de recorrido del cliente y los acuses de lectura de su propia conversación; bloquea otras mutaciones, incluidos encargos, pagos, fotos y seguridad de cuenta.

El ensayo prepara únicamente la preferencia del cliente TEST, guardando antes una copia privada para restaurarla. La pasada final realizó dos preparaciones acotadas del estado de bienvenida y dos escrituras desde la interfaz, ambas con respuesta 200. Al terminar se restauró la presencia o ausencia original de la preferencia y su valor. Los demás campos del perfil permanecieron idénticos; la revisión avanzó de forma monotónica y no se rebobinó.

Los cuatro navegadores aislados quedaron cerrados. No hubo excepciones JavaScript, peticiones bloqueadas ni errores inesperados de API. El 403 de caja fue la comprobación negativa deliberada. Las credenciales y los enlaces privados no aparecen en las evidencias públicas de la prueba.

No se crearon encargos, pagos, devoluciones, correos ni fotos mediante esta prueba. La configuración de Firestore continúa pendiente: no se cambiaron reglas, índices, región, permisos, cuotas o facturación. Las escrituras descritas se limitaron al perfil sintético de TEST, además de la persistencia técnica normal del acceso a su área.

## Verificador y procedencia

Se añade `tests/dashboard-tour-connected.browser.mjs` con opt-in separado y un registro de limpieza. Se reutiliza el inicio de sesión real del ensayo de fotos, ampliándolo con una entrada a Inicio; su entrada original al chat conserva los valores predeterminados. Cuatro pruebas nuevas verifican las fronteras de proyecto, origen, archivos privados, consentimiento de ejecución y esquema de mutaciones. Junto a las dos pruebas existentes del ensayo de fotos, las seis pasaron.

Se conservan cuatro intentos incompletos anteriores y no se cuentan como pruebas completas aprobadas:

1. El verificador de Node no había cargado el catálogo de idioma antes de leer sus textos. Se añadió la precarga local correspondiente.
2. Dos intentos de puntero se detuvieron al esperar el siguiente paso. El diagnóstico confirmó botón de chat habilitado y conexión correcta; se ajustó el verificador para medir después de estabilizar la colocación del panel y evitar un desplazamiento innecesario antes de pulsar.
3. Otro intento ya completó los cinco pasos, pero comprobó el estado HTTP antes de llegar la respuesta: el servidor había guardado la preferencia. Ahora se esperan tanto el estado persistido como la respuesta 200.

En todos esos intentos se restauró la preferencia original. No fue necesario modificar la interfaz del producto para completar la pasada final.

Evidencia local: `outputs/dashboard-tour-connected-2026-12-06/` contiene `connected-tour-proof.json`, `connected-tour-provenance.json`, `tour-readiness-proof.json`, `tour-mobile-es.png`, `tour-desktop-de.png` y los cuatro archivos `attempt-*.json`. La procedencia incluye las huellas de los ejecutores y el informe final.

## Alcance pendiente

La persistencia entre sesiones de navegador queda comprobada en TEST. Este ensayo no sustituye la revisión en iPhone y Android físicos, ni valida de nuevo Google OAuth. Los otros cuatro idiomas y el paso Facturas habilitado conservan su cobertura local anterior; no se declaran recorridos conectados nuevos de esos casos.

Siguen vigentes los pendientes de rendimiento, Payrexx TEST, WhatsApp y configuración de Firestore descritos en las revisiones anteriores. Las notas globales no se elevan automáticamente por este ensayo.
