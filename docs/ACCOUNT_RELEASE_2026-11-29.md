# Publicación de la experiencia de cuenta · 29-11-2026

El propietario pidió corregir la mano ausente de Kai en «Su hogar. Todo a mano.» y publicar después. Esa autorización sustituye la restricción de publicación de la revisión anterior.

## Versión publicada

- Sitio: https://krakenpfm.ch/es/login
- Proyecto: `kpfm`, `prj_vkZiyfkHn6SLHf1ViysGRbPy0WXz`.
- Código publicado: `2709fba`, incluyendo la experiencia de cuenta de `4198456` y la reparación de la imagen.
- Despliegue: `dpl_2iqLcD9MCsQVCMkx8jjEGn36Z6Ez`, Production, READY, promovido al dominio.
- URL: https://kpfm-6mdd3oq5e-antonionadre2-5701s-projects.vercel.app
- Versión anterior conservada: `dpl_2uBvLAbJRMM4hJmri3WuTszyHvEH`.
- Rama: `codex/account-experience-2026-11-29`; revisión https://github.com/antonionadre2-dev/kph-/pull/30 sobre la PR #29. La publicación directa no implica una fusión de ramas en GitHub.

## Imagen

Se completó la mano del brazo delantero que terminaba antes de la mano, manteniendo el personaje completo, los logos y la escena de entrada. Se utilizó la herramienta integrada de edición de imágenes y después Sharp para convertir el resultado a WebP sin recortar.

- Recurso: `public/account-experience/kai-login.webp`.
- Medidas: 1536 × 1024; tamaño: 128306 bytes.
- SHA-256: `e9d9b8625d0cac7475c317244ba9544fe52f52e28798e089365b3e3dbf01afc7`.
- Se conserva `object-fit: contain`.

También se publica el menú «Mi cuenta», las escenas de autenticación y el recorrido opcional conectado al perfil privado existente. La bienvenida usa el permiso ya existente `firebaseauth.users.get`; no se añadió IAM.

## Verificación

- Suite completa previa de esta experiencia: 1012 pruebas correctas, seis omitidas y cero fallos. Tras reparar la imagen pasan las seis pruebas específicas de interfaz.
- Revisión local a 375 y 1280 px: imagen completa y sin desbordamiento; sin errores de consola observados.
- Build Production con Express y Node 24; 524 recursos estáticos, 199 HTML, 68 dependencias frontend y 1332 archivos de dependencias de servidor verificados antes de subir.
- Candidato previo a promoción: 576 comprobaciones correctas.
- Dominio público después de promover: las mismas 576 comprobaciones correctas, incluyendo los 524 recursos estáticos por hash, rutas en seis idiomas y API pertinentes. El HTML publicado referencia la misma entrada JS del build.
- Reservas: disponibilidad, pago y correo configurados; modo LIVE, pago previo completo y condiciones `kraken-agb-2026-11-28-v3` conservados.
- API privada sin sesión: 401 `SESSION_REQUIRED`. La entrada de revisión simulada no se publica (410).
- `/api/account/auth-email/config` devuelve `enabled:false`. No se añadieron secretos ni permisos ni se modificó Payrexx.

El verificador inicial señaló dos falsos fallos: un nombre de archivo con signos `%` literales y un HTML público existente. Se corrigieron la codificación de URL y la aceptación de HTML por hash exacto, y ambos pasaron la repetición dirigida. No requirieron cambios del sitio. Producción se verificó con el comprobador corregido.

La captura posterior a la promoción quedó limitada por tiempos de espera del navegador integrado, que también afectaron a la pestaña local. Las capturas adjuntas corresponden a la revisión local previa; el contenido del recurso y el código publicados están comprobados por HTTP. No se afirma una nueva prueba visual remota ni un registro, correo o pago real.

## Evidencias y pendientes

La carpeta de entrega `outputs/services-prices-match-home-2026-11-29/kai-login-hand-fix-2026-11-29/` contiene el PNG editado, prompt y datos del recurso en `IMAGE-EDIT.md`, capturas locales, registros de build y promoción y verificaciones HTTP. Los informes no contienen claves ni cuerpos privados.

La activación del envío alternativo de autenticación y la concesión de `firebaseauth.users.sendEmail` siguen separadas y pendientes de autorización. Se conserva el proveedor actual.
