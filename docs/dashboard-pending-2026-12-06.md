# Pendientes del dashboard · 6 de diciembre de 2026

El usuario pidió continuar con el siguiente punto y dejar pendientes los datos del seguro, la garantía, la conexión bancaria y el pago de prueba. Esta lista conserva esa decisión; no programa recordatorios ni autoriza operaciones sobre encargos reales.

| Punto | Estado | Qué falta |
| --- | --- | --- |
| Seguro y garantía de entrega | Pendiente por decisión del usuario | Aportar aseguradora, suma asegurada, justificante vigente y condiciones confirmadas. No inventar coberturas ni publicar afirmaciones sin respaldo. |
| QR de Revolut | Pendiente | Validar las instrucciones del banco y su QR antes de activar el nuevo perfil. El modelo v2 está preparado en TEST; no se han cambiado las facturas originales ni la configuración bancaria real. |
| Pago completo Payrexx TEST | Pendiente | El propietario creará una cuenta/instancia aislada. Después se comprobarán pago, webhook auténtico y justificante sin cambiar el modo LIVE de `krakenpfm`. |
| Firestore remoto | Pendiente por decisión del usuario | No cambiar reglas, índices, región, cuotas, permisos ni facturación. Las pruebas locales y los datos sintéticos TEST no acreditan esa configuración. |
| Contraste del cliente y propietario | Publicado tras aprobación | Solo seis CSS, desde base de producción aislada. Once rutas y 89 recursos verificados en krakenpfm.ch; 280 escenas DE/ES comparadas y 377 → 0 detecciones automáticas directas en la revisión previa. Los casos de pintura no concluyentes y la comprobación física permanecen pendientes; ver `dashboard-contrast-review-2026-12-06.md`. |
| Avisos de fallo por hora | Publicados en producción | Actualizado el monitor y el control de supresiones, conservando destinatario Gmail y conexión existentes. Entrega real y 34 pruebas verificadas previamente en TEST; catorce pruebas del protocolo, tipos y build pasan en la fuente de producción aislada. Once rutas y 89 recursos verificados en krakenpfm.ch. Versión anterior protegida y conservada para rollback; comprobación final tras su timeout. El aviso requiere que el registro compartido esté disponible. Ver `dashboard-failure-notices.md`. |

El resto de límites —rendimiento real, dispositivos físicos y conexiones— permanece en `dashboard-connected-validation.md` y sus revisiones posteriores. Ningún punto se da por terminado solo por haber compilado o publicado código.
