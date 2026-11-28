# Requisito de Node para Firebase Auth en Vercel

Con el artefacto actual y Node 24, Firebase Admin 14.5.1 carga `jwks-rsa` 4.1.0, cuyo `src/utils.js` hace `require('jose')`. La versión instalada, `jose` 6.2.18, es ESM. Vercel desactiva por defecto este soporte de Node; la configuración oficial para habilitarlo es:

```text
NODE_OPTIONS=--experimental-require-module
```

Es una opción del runtime del servidor. Debe aplicarse a los despliegues que ejecuten este artefacto, incluido Production, después de comprobar que no sobrescribe otras opciones existentes. Cambiarla requiere un nuevo despliegue; no basta con reconstruir el frontend. No cambia tokens, permisos, validación de revocación, Origin, CSRF ni dependencias.

Fuentes primarias: [Vercel: Experimental Node.js require() of ES Module](https://vercel.com/docs/functions/runtimes/node-js/advanced-node-configuration#experimental-nodejs-require-of-es-module) y [Node: cargar ESM mediante require](https://nodejs.org/api/modules.html#loading-ecmascript-modules-using-require).

## Evidencia y reproducción sin red

El despliegue de diagnóstico devolvió `503` con `{phase:'auth',errorCode:'ERR_REQUIRE_ESM'}`. Los hashes de los archivos subidos coincidían con el artefacto local. No era una versión antigua de los guardas ni un token válido rechazado.

Ejecutar desde `.vercel/output/functions/index.func`, con el SDK empaquetado. Repetir el mismo comando sustituyendo `--no-experimental-require-module` por `--experimental-require-module`:

```sh
node --no-experimental-require-module --input-type=module <<'JS'
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
let networkAttempts = 0;
const blocked = () => { networkAttempts++; throw Error('NETWORK_FORBIDDEN'); };
http.request = https.request = blocked;
globalThis.fetch = async () => blocked();
try {
  const { initializeApp, cert, deleteApp } = await import('firebase-admin/app');
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const projectId = 'synthetic-dashboard-proof';
  const app = initializeApp({ projectId, credential: cert({
    projectId, privateKey,
    clientEmail: `synthetic@${projectId}.iam.gserviceaccount.com`,
  }) }, 'isolated-auth-proof');
  const { getAuth } = await import('firebase-admin/auth');
  try {
    await getAuth(app).verifyIdToken('synthetic.invalid.token', true);
    console.log({ result: 'UNEXPECTED_ACCEPT', networkAttempts });
  } catch (error) {
    console.log({ result: 'rejected', code: error.code, networkAttempts });
  }
  await deleteApp(app);
} catch (error) {
  console.log({ result: 'initialization_failed', code: error.code, networkAttempts });
}
JS
```

Resultado local comprobado con Node 24.12.0 y clave RSA generada solo en memoria:

| Opción | Resultado | Red |
| --- | --- | --- |
| `--no-experimental-require-module` | Importación de Auth falla: `ERR_REQUIRE_ESM`, pareja `jwks-rsa/src/utils.js` → `jose/dist/webapi/index.js` | 0 intentos |
| `--experimental-require-module` | `getAuth(app)` funciona; token malformado rechazado con `auth/argument-error` | 0 intentos |

La comprobación remota de aceptación consiste en `GET /api/kraken-dashboard/dashboard` con un Bearer sintético malformado: debe devolver `401 SESSION_REQUIRED`; sin Bearer también `401`. No usa cuentas, tokens reales, reservas, correos ni pagos. Un fallo de infraestructura debe seguir siendo `503` con diagnóstico de fase/código limitado, nunca convertirse artificialmente en `401`.
