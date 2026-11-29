# Revisión visual local de facturas

Estos cuatro HTML reproducen `InvoicePanel` en modo `account` con datos ficticios largos. No importan `App.tsx`, Firebase ni un cliente HTTP. No hay servidor nuevo, roles por URL, pagos, correos ni descargas operativas. El aviso de revisión local permanece visible.

- `open-es.html`: factura pendiente, español.
- `open-fr.html`: factura pendiente, francés y texto largo.
- `paid-es.html`: pago verificado con datos ficticios de presentación; sin fecha ni método inventados.
- `cash-fr.html`: Caja, tabla y tarjetas móviles.

Abrir cualquiera de los archivos localmente o servirlo como HTML estático desde el servidor de revisión existente. Todo el estilo y el logo están embebidos; no se solicitan recursos externos. Las fuentes locales se embeben si están disponibles.

Regenerar con `node --import tsx reference/invoices-live-review/generate.tsx` después de cambiar la vista. No enlazar estos archivos desde la aplicación publicada.

Comprobar anchos de 375 y 1280 px: ausencia de desplazamiento horizontal, descripción y dirección completas, acciones de 44 px y estados de pago. Los botones HTML están deliberadamente sin eventos.
