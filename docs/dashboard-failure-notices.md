# Avisos de fallo del área — Fase 1 TEST

El registro compartido reúne tres fallos de lectura en cinco minutos y limita las solicitudes de aviso a una por hora de forma persistente. Si ese registro falla, solo se pueden reunir los fallos vistos por el mismo proceso del servidor: el umbral distribuido es entonces una comprobación de mejor esfuerzo.

Todos los procesos y ambas rutas utilizan una única clave de idempotencia por origen y modo, con contenido idéntico sin fechas variables. La ventana de idempotencia de 24 horas del proveedor hace el envío más conservador que el máximo pedido: **como máximo un correo nuevo aceptado cada 24 horas**, incluso al cambiar de hora, reiniciar procesos o recuperar el registro compartido. El límite de una hora del registro no significa que se vaya a enviar un correo nuevo cada hora.

La prueba local usa un proveedor simulado con esa ventana: dos procesos sin registro a las 11:59 y 12:01, seguidos de la recuperación del registro, presentan tres solicitudes idénticas y solo un correo nuevo aceptado. No se han enviado correos reales con esta prueba. La aceptación del proveedor no demuestra entrega al buzón.
