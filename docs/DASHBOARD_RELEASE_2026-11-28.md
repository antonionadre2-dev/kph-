# Publicación del dashboard · 28 de noviembre de 2026

El propietario autorizó «publicalo y dame una preview» después de la entrega local. Esta autorización permite publicar la integración preparada y sustituye la restricción de publicación de aquella entrega.

## Versión activa

- Sitio: [krakenpfm.ch](https://krakenpfm.ch).
- Preview del área privada: [dashboard en español](https://krakenpfm.ch/es/dashboard). Sin sesión muestra el acceso; no hay datos ficticios ni selector de roles en producción.
- Administración: [/es/admin](https://krakenpfm.ch/es/admin), con la política de personal verificado existente.
- Proyecto existente: `kpfm`, `prj_vkZiyfkHn6SLHf1ViysGRbPy0WXz`.
- Código de aplicación publicado: `a40cdd6366d8bbf50fa25f10cfd40c96053ff129`, que incluye `f61e51c` y la corrección de clasificación de errores de sesión.
- Despliegue activo: `dpl_7KxJGUMKNqWjZA6jB1k1TZAChp3V`, Production, READY, promovido al dominio.
- Versión anterior conservada como referencia de restauración: `dpl_F3zW9ewCtSzsot4LfK9HDkWHMwtm` (`783cf35`).
- `www.krakenpfm.ch/es/dashboard` devuelve 308 hacia el dominio canónico conservando la ruta.

Se publicó un artefacto Production prebuilt con Express/Node 24, sin cambiar el hosting, precios, condiciones, modo LIVE de Payrexx ni secretos de proveedores. Se verificó antes de promover y se repitió la comprobación sobre el dominio público.

## Ajuste de compatibilidad necesario

Firebase Admin 14.5.1 incorpora `jwks-rsa` con una dependencia ESM de `jose`. El runtime de Vercel desactiva por defecto la carga de ESM desde `require`; en la versión preparada provocaba `ERR_REQUIRE_ESM` al inicializar Firebase Auth. Se reprodujo sin red ni credenciales reales y se aplicó la opción oficial:

```text
NODE_OPTIONS=--experimental-require-module
```

Se verificó que no existiera una configuración previa que sobrescribir. La opción está aplicada al despliegue activo y guardada como configuración de Production para próximas publicaciones. No se cambió ninguna dependencia ni lockfile, ni se relajaron comprobaciones de token, revocación, UID, roles, Origin o CSRF. Véase [el requisito del runtime y su reproducción](dashboard/NODE_RUNTIME_ES.md), con la [documentación oficial de Vercel](https://vercel.com/docs/functions/runtimes/node-js/advanced-node-configuration#experimental-nodejs-require-of-es-module).

La API distingue credenciales inválidas de fallos de infraestructura: las primeras devuelven 401; los segundos conservan 503 y un diagnóstico que solo registra fase y código permitido, sin cuerpos, tokens, UID o correos.

## Comprobaciones del despliegue activo

Las comprobaciones remotas fueron GET de solo lectura, sin crear cuentas, solicitudes, mensajes, pagos, devoluciones ni envíos.

| Comprobación | Resultado |
| --- | --- |
| Artefacto local | 515 recursos estáticos, 199 HTML de ejecución y 63 dependencias frontend verificados por hash. |
| Dependencias de servidor empaquetadas | Ocho SDK cargados; archivos dentro de la función, sin enlaces a dependencias del equipo local. |
| Despliegue previo a promoción | 558 comprobaciones, sin fallos: 33 páginas, 30 accesos privados en seis idiomas, 515 recursos por hash/MIME, seis comprobaciones API y cuatro rutas no publicables/ausentes. |
| Dominio público tras promover | Las mismas 558 comprobaciones, sin fallos. |
| API privada sin sesión o con token sintético inválido | 401 `SESSION_REQUIRED`; sin datos privados. |
| Origen extranjero | 403; controles conservados. |
| HTML privado | `private, no-store`, noindex y no-referrer. |
| Configuración de reservas | Disponible; condiciones `kraken-agb-2026-11-28-v3`; pago, correo y recordatorios configurados; modo LIVE conservado. |
| Acceso por enlace de correo | `enabled:false`, coherente con la configuración existente y el aviso de la interfaz. |
| Preview de navegador | Dashboard público abierto en Codex, pantalla de acceso visible, logo y Kai cargados, sin desbordamiento horizontal en el ancho observado de 1150 px. |
| Revisión de código | TypeScript y build Production aprobados; suite final: 898 pruebas, 892 aprobadas, 0 fallos y seis omitidas que requieren emulador Firestore. |

Evidencia local de esta publicación: `outputs/dashboard-release-2026-11-28/`, con `deployment-compatible.json`, `promotion.json`, `prebuilt-verified.json`, `runtime-verified.json`, `http-staged-compatible.json`, `http-production.json`, registros de pruebas y `preview-publicada.jpg`. Los informes HTTP no contienen cuerpos, cookies ni secretos. Los despliegues de diagnóstico no se promovieron al dominio.

## Pendientes que no se presentan como completados

- Falta la prueba de extremo a extremo con cuentas Firebase reales y el pago Payrexx TEST. La presencia de configuración de pago/correo no acredita un cobro ni entrega real.
- El acceso por enlace de correo conserva su bandera desactivada. Contraseña y Google utilizan los flujos existentes.
- Se conservan los límites de compatibilidad histórica y paginación de [la entrega del dashboard](DASHBOARD_DELIVERY_2026-11-28.md).
- La eliminación de los tres encargos TEST antiguos y los datos pendientes de seguro siguen separados de esta publicación.

La rama local conserva el código y la documentación. La publicación se hizo con Vercel CLI al proyecto existente; no se afirma una fusión o envío a GitHub que no se haya realizado.
