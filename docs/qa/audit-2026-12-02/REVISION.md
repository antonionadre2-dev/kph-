# Auditoría del 2 de diciembre de 2026

## Publicación

El arreglo A de la primera pulsación se publicó por separado en el commit `8ed2e7e` y el PR #37. El formulario usaba `onInputCapture` para borrar el error antes de que el control almacenara el nuevo valor; el evento `onChange` del formulario ahora se ejecuta después del control. La prueba reproduce la pérdida de la W con la implementación anterior y comprueba 89 campos y 470 pulsaciones en 13 escenarios, alemán/español y móvil/escritorio.

Esta rama prepara B–I. **No autoriza desplegarlos a producción:** el documento del usuario exige aprobar sus capturas primero.

## Cambios preparados

- Calculadora: localidad sin separador inicial, nota visible solo cuando existe, selección relevante abierta, referencia nueva sin símbolos ni caracteres ambiguos, primer código postal visible, contraste y selector traducido.
- Pagos: catálogo compartido de medios verificados, texto de siguientes pasos y acciones nuevas de Payrexx LIVE condicionadas a medios realmente activos. Se conservan transferencias/QR, recibos anteriores y todas las comprobaciones del servidor.
- Cookies y acceso: aviso de almacenamiento necesario, cabecera compacta y menú de invitado sin duplicados, pie mínimo de acceso/registro y Kai apartado de controles.
- Rendimiento: corrección de hidratación del enlace de cuenta, derivados estacionales de 119.990 bytes combinados, imagen prioritaria de Servicios de 16.254 bytes en móvil y mapa diferido hasta ser visible.
- SEO: hub y guía en seis idiomas, 162 URLs, redirección del alias de Zúrich y fechas editoriales independientes del build. Véase `SEO-LOCAL-REVISION.md`.
- Kai: respuestas deterministas para contacto, materiales, duración, pago y acceso/recuperación; enlaces permitidos por lista. Se mantiene la respuesta de seguro.
- Confianza: estructura vacía que no se representa hasta recibir reseñas, fotos y seguro reales.

## Límites comprobados

El panel autenticado de Payrexx mostraba el proveedor configurado Payrexx Pay/Pay Plus y «Account Details Incomplete». Los logos disponibles no se han confundido con medios activos. El catálogo verificado queda vacío; las credenciales técnicas del servidor no prueban que el comerciante pueda procesar pagos o recibir liquidaciones.

La lectura de los 13 documentos visibles de encargos no encontró correos ni teléfonos ausentes o con formato inválido. Siete tienen marcadores de prueba y seis no. Un formato válido no permite saber si se perdió la primera letra: hace falta contrastar el dato original o confirmarlo con el cliente. No se modificó ningún registro.

Las seis pruebas de reglas Firestore requieren el emulador y están omitidas en este entorno. El recorrido de solicitud, confirmación y pago entregado utiliza `/quote-demo`, datos TEST y simulación local sin llamadas API. **No es un pago Payrexx TEST real**. No se dispone de Firebase/Payrexx separados para completar esa comprobación sin tocar producción.

No se han cambiado precios, motor de cálculo, AGB, banco, documentos fiscales ni procesamiento financiero del servidor. Las demás páginas regionales conservan su contenido; la propuesta de diferenciación está en la nota SEO.

## Evidencia

La entrega local `informe-revision.html` reúne la matriz de 100 capturas, las 14 preguntas y respuestas de Kai, métricas antes/después y registros de las comprobaciones. Las mediciones son del navegador mediante CDP con caché desactivada, 150 ms de latencia, 1,6 Mbps y CPU ×4; no son datos de campo ni un informe Lighthouse.

Los documentos privados y las capturas del panel del comerciante se excluyen del paquete descargable.
