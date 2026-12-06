# Contacto — integración vigente

Actualizado el 6 de diciembre de 2026. Este documento reemplaza la descripción histórica del paquete de noviembre. Las evidencias de conexión y publicación se guardan aparte del código; no se declara una activación real a partir de respuestas simuladas.

`components/KontaktPage.tsx` utiliza la página existente `/kontakt`, con rutas localizadas y alias conservados. Mantiene la identidad navy/mint, Manrope, el logo original, cabecera, pie, formulario, contacto directo, preguntas frecuentes y acceso a la calculadora. El horario procede de la configuración compartida: lunes a domingo, 09:00–19:00, Europe/Zurich. Visitas con cita.

El mapa vigente es `ContactCoverageMap`: el SVG regional aprobado, con enlaces accesibles a Zürich, Winterthur y Schaffhausen. No monta el antiguo controlador D3, ejemplos animados ni galería de oficina. Esas fuentes históricas siguen en el repositorio, pero no forman parte de la página actual.

El planificador de rutas es opcional, se abre bajo el mismo mapa y se carga bajo demanda. Permite consultar una dirección, localidad o código postal suizo, seleccionar un resultado de swisstopo y calcular por separado Kraken → destino o destino → Kraken con openrouteservice. No altera el formulario ni los servicios de reservas o pagos. No confirma disponibilidad comercial ni ofrece seguimiento GPS o tráfico en directo.

La interfaz y sus estados están traducidos a alemán, inglés, español, portugués, italiano y francés. Se usan controles nativos de teclado, foco visible, estados de carga/error, cancelación de peticiones y limpieza al cerrar. Se respeta el recorte del mapa móvil sin cambiar la geografía; si el recorrido no cabe, se indica y se ofrece abrirlo en Google Maps de forma explícita.

La clave de rutas permanece únicamente en servidor. Consulte [CONTACT_ROUTING.md](./CONTACT_ROUTING.md) para contrato de API, límites, privacidad, activación y pruebas. La configuración del formulario, Turnstile y envío se documenta por separado en [CONTACT_INTAKE.md](./CONTACT_INTAKE.md).

Los datos públicos continúan siendo Seewadelstrasse 3, 8203 Schaffhausen; +41 77 450 57 05; kai@krakenpfm.ch. No se modifican Home, Servicios, About, chatbot, precios ni calculadora en este cambio.
