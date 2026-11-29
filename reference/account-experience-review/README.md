# Experiencia de cuenta Kraken · revisión

Implementada sobre la aplicación existente y publicada el 29-11-2026, tras la autorización posterior del propietario para corregir la mano de Kai y publicar. Véase `docs/ACCOUNT_RELEASE_2026-11-29.md`. Las pruebas no ejecutan altas, correos, solicitudes o pagos reales.

## Fuentes

- Instrucciones: `INSTRUCCIONES-CODEX-KRAKEN.txt` adjunto.
- Referencia visual: `kraken-cuenta-demo.html` adjunto.
- Componentes e imágenes: `kraken-cuenta-codex-2026-11-29.zip`, encontrado en Descargas. Su prompt y demo coinciden byte por byte con los adjuntos. SHA-256: `2b267c38f36b536b7ab6be1c8777d828870a706e24b79d1cbb1c71baff3e245c`.
- El ZIP anterior del dashboard se ha tratado como referencia, sin sustituir la aplicación actual.

## Implementación

- `components/account/experience/`: botón desplegable, textos de seis idiomas y estilos adaptados. La cabecera muestra «Mi cuenta», carga o saludo según la sesión real. El estado aún no resuelto es neutro y no inicia Firebase en la portada.
- `components/account/AccountAuthPage.tsx`: presentación nueva para acceso, registro, recuperación y verificación, conservando el controlador y las operaciones existentes. El selector usa el idioma global; una operación tardía navega con el idioma actual. La recuperación permanece dentro de `/login`; `/offerte` permite continuar como visitante.
- `public/account-experience/`: cuatro escenas WebP, 1536 × 1024 y 466.558 bytes en total (más de un 93 % menos que los PNG). La escena de acceso incluye la mano reparada. Kai se muestra completo mediante `object-fit: contain`.
- `components/account/onboarding/`: bienvenida opcional y recorrido de cinco pasos, montado en el área autenticada fuera de sus pestañas. «Ver recorrido» sigue disponible para cuentas existentes. Los pasos preparan vistas; no accionan botones de negocio.
- `AccountDashboard.tsx`, `DashboardShell.tsx` y `CustomerDashboard.tsx`: montaje estable y destinos visibles reales. Un cambio de UID oculta inmediatamente los datos anteriores y descarta respuestas de la sesión anterior, incluso A → B → A.
- `src/dashboard/onboarding.ts`, `types.ts`, `http.ts`: adaptador de preferencias por UID y versión 1. Una lectura fallida rechaza; una escritura fallida avisa y deja utilizar la cuenta.
- `server/dashboard-onboarding.ts`, `dashboard.ts` y `dashboard-service.ts`: preferencias en el documento privado de perfil existente. El `PATCH /api/kraken-dashboard/profile` conserva autenticación, CSRF, límites e idempotencia. No se crean endpoints, colecciones, reglas, roles ni permisos nuevos.

Tras un registro real se solicita la marca de elegibilidad. El servidor comprueba el UID y la fecha de creación de Firebase mediante el permiso de lectura ya existente. Un perfil antiguo o una preferencia ausente no se interpreta como alta nueva. `completed` y `dismissed` se guardan por cuenta y versión; un marcador tardío no reabre un recorrido terminado.

La bienvenida espera una lectura correcta y elegibilidad explícita. No interrumpe otro diálogo abierto. El recorrido usa diálogo modal nativo, fondo inerte, Escape, contención y retorno del foco, desplazamiento instantáneo y movimiento reducido. Si falta un destino o su preparación no termina, continúa con la explicación sin bloquear la navegación.

## Revisión local sin efectos reales

Desde la raíz del repositorio:

```sh
./node_modules/.bin/vite --host 127.0.0.1 --port 4318 --strictPort
```

Abrir `http://127.0.0.1:4318/reference/account-experience-review/index.html?lang=es`.

Esta entrada local utiliza componentes de producción con datos simulados. No monta un proveedor de sesión, no envía credenciales y rechaza las operaciones de servicio. Sus controles, almacenamiento simulado y cuenta ficticia no están importados por la aplicación ni incluidos como entrada del build. Para revisar la cabecera pública sin iniciar Firebase, elegir «Cabecera pública».

## Validación

- TypeScript: `npm run lint`, correcto.
- Suite completa: 1.018 pruebas; 1.012 correctas, 6 omitidas, 0 fallos.
- `npm run build`, correcto; continúa el aviso existente de algunos bundles de más de 500 kB.
- Acceso en los seis idiomas a 375 y 1280 px: sin desbordamiento horizontal, escenas completas.
- Registro en tablet a 768 px; recuperación y verificación en móvil.
- Cabecera real en francés a 375, 768, 1024 y 1280 px: sin desbordamiento; desplegable dentro del viewport e `aria-controls` conectado al panel visible.
- Menú de cuenta en seis idiomas; carga desactivada con `aria-busy`, saludo autenticado, cierre con Escape, retorno del foco y cierre de sesión simulado.
- Recorrido completo de cinco pasos y repetición manual; ninguna apertura de formulario de servicio o pago durante el recorrido.
- Alta nueva explícita frente a cuenta existente; lectura y escritura fallidas; respuesta tardía y cambio de cuenta; destino ausente; preparación bloqueada; otro formulario modal abierto.
- Con `prefers-reduced-motion: reduce`, panel del recorrido con `animation-name: none` y transición `0s`.
- Pruebas de contrato y servidor: propietario, versión, estado corrupto, antigüedad real del alta, CSRF, idempotencia, persistencia y respuestas tardías.

Las capturas incluyen una barra que identifica la revisión simulada. Esa barra no forma parte del producto.

![Acceso en escritorio](captures/login-1280-es.jpg)

![Acceso en móvil](captures/login-375-es.jpg)

![Registro en tablet](captures/register-768-fr.jpg)

![Menú en móvil](captures/header-375-fr.jpg)

![Bienvenida en móvil](captures/welcome-375-es.jpg)

![Recorrido en móvil](captures/tour-375-es.jpg)

## Integraciones pendientes

Esta mejora usa la sesión y el backend actuales, sin claves ni permisos nuevos. Está publicada directamente con Vercel, y la rama queda en GitHub para su integración. La prueba de extremo a extremo con cuentas reales requiere un entorno de pruebas autorizado; no se presenta como realizada en esta revisión.

La activación del envío alternativo de correos de autenticación de la rama base es una tarea separada: continúa desactivada hasta resolver su autorización pendiente. Esta entrega no cambia el proveedor de correo ni confirma envíos nuevos. Tampoco cambia Payrexx, precios, reservas, pagos o reembolsos.
