# Mi Kraken, facturas QR e identidad · 30-11-2026

## Cambios

- Sección compartida `components/account-presentation/`: portada después de servicios/precios y versión corta en la confirmación de una solicitud. Seis idiomas, H2, una tarjeta ilustrativa no interactiva y cuatro enlaces reales. Con sesión, una bienvenida y un acceso al panel.
- Nombre único Mein Kraken / My Kraken / Mi Kraken / O meu Kraken / Il mio Kraken / Mon Kraken en accesos públicos, login/registro y metadatos privados. La pestaña de datos personales conserva su nombre.
- Al volver a portada desde una sesión iniciada, un marcador técnico de esta pestaña permite comprobar esa sesión con Firebase y mostrar la bienvenida. No contiene identidad ni credenciales, no concede permisos y caduca a las doce horas. Visitantes nuevos no cargan Firebase por este marcador. Una sesión anterior a esta actualización debe visitar el panel una vez para generar el marcador.
- Privacidad ampliada con cuentas, Firebase Authentication, viviendas, mensajes y documentos privados. El registro mantiene el aviso enlazado.
- Continuación opcional desde confirmación: al pulsar crear cuenta se guarda solo un borrador de contacto/vivienda en sessionStorage durante 30 minutos. Se rellenan nombre/correo, el teléfono solo al registrar esa misma identidad y se abre el editor de vivienda para revisión. No se guarda automáticamente ni se incorporan encargos de invitado por coincidencia de correo. Cerrar/recargar el editor consume esta continuación; no afecta a la solicitud original.
- Invitación localizada al registro exclusivamente en el correo de solicitud. Los sobres de correo ya preparados permanecen intactos.
- Configuración bancaria privada `BOOKING_BANK_DETAILS_JSON`, validación local IBAN/SCOR, separación LIVE/TEST y copia congelada al emitir nuevas facturas. Datos bancarios ausentes en los listados y la configuración pública.
- Endpoint privado por factura para datos de transferencia y SVG QR. El PDF incorpora el talón oficial Swiss QR Bill; no sustituye al flujo Payrexx existente. Los cobros online ya iniciados bloquean una nueva alternativa bancaria.
- Registro administrativo de una transferencia comprobada: requiere cuenta administradora verificada, revisión vigente, importe/referencia exactos, fecha válida y confirmación expresa. Guarda auditoría privada y recibo durable; no inicia transferencias ni inventa verificaciones de Payrexx.
- Logo original, sin deformación, con “Properties & Facilities Management” en documentos nuevos con `brandingVersion:1`. Los documentos históricos sin esta versión conservan su representación y archivo anteriores.

## Contenido deliberadamente prudente

La repetición real requiere revisar vivienda, alcance y fecha. Se utilizan textos sobre recuperar datos y facilitar la próxima solicitud, sin prometer un minuto, dos toques ni registro automático. La cuarta ventaja de facturas está preparada y desactivada por prudencia; no se promociona disponibilidad de medios concretos no comprobados en una transacción.

## Comprobaciones

- Revisión visual del componente real: 36 casos, seis idiomas × tres estados × 375/1280 px. Sin desbordamiento; texto mínimo 14 px, contraste mínimo medido 5,85:1 y enlaces de al menos 44 px. La tarjeta no contiene controles ni elementos enfocables.
- Teclado: CTA → acceso → solicitud sin cuenta → privacidad. Sin pasos por el ejemplo.
- La nueva tarjeta utiliza HTML, CSS e iconos existentes: cero bytes de imágenes nuevos. No había una sección anterior equivalente en la producción inspeccionada, por lo que no se atribuye un ahorro ficticio frente al mockup mencionado.
- QR: comprobación local de esquema, referencias y dimensiones, más lectura independiente del SVG/PDF con zxing-cpp; fixtures públicos y ficticios, TEST con importe QR cero y advertencia. Ocho documentos anteriores sin banco/marca conservan exactamente sus bytes.
- No se ha realizado un cobro real, confirmado un ingreso real ni enviado facturas de prueba a clientes. El checksum no verifica la titularidad de la cuenta. La validación del portal SIX y una prueba bancaria real permanecen pendientes.
- Las pruebas de Firestore que requieren un emulador no se sustituyen por resultados ficticios; la suite informa sus omisiones. La autenticación de correos con marca continúa desactivada; no se amplían permisos Firebase en esta entrega.

Los datos bancarios suministrados por el titular se guardan exclusivamente como secreto de Production en Vercel. No están en este documento, fixtures, capturas ni repositorio.
