# Lectura del dashboard · 6 de diciembre de 2026

Se elimina una consulta duplicada del estado de la cuenta al abrir `/api/kraken-dashboard/dashboard`. La comprobación sigue realizándose en `Dashboard.load`, antes de consultar los datos del cliente o propietario. Cada petición conserva la verificación de revocación de Firebase. No se añade caché de identidad, autorización ni estado de borrado.

Los demás endpoints conservan sus comprobaciones actuales. El mismo estado terminal continúa bloqueando la siguiente petición, aunque la anterior hubiera sido válida; un fallo al consultar ese estado devuelve 503 y no deja continuar la lectura de datos.

## Medición real en TEST

Se compararon dos despliegues inmutables del mismo proyecto TEST, con las dos cuentas verificadas, el mismo conjunto de datos y llamadas alternadas. Hay cinco muestras por versión y rol en cada serie. Son tiempos HTTP completos medidos desde este ordenador, no tiempos de pintado del navegador ni una prueba de carga.

| Serie y rol | Mediana anterior | Mediana nueva | Reducción observada |
| --- | ---: | ---: | ---: |
| Primera comparación · cliente | 758 ms | 546 ms | 28,0 % |
| Primera comparación · propietario | 757 ms | 622 ms | 17,8 % |
| Comparación con calentamiento · cliente | 657 ms | 614 ms | 6,5 % |
| Comparación con calentamiento · propietario | 724 ms | 639 ms | 11,7 % |

La segunda serie conserva dos peticiones de calentamiento por versión y rol, separadas de las cinco muestras utilizadas. Se muestran ambas series para no atribuir toda la variación de red o arranque al cambio. La reducción determinista es una lectura menos del estado de cuenta por apertura; los porcentajes son observaciones de muestras pequeñas, no una garantía de latencia.

**La mediana HTTP todavía supera el objetivo de 500 ms.** La primera petición de una pasada inicial del nuevo despliegue tardó 1.926 ms; tampoco se da por resuelto el arranque en frío. No se midieron aquí primera visita visual, CLS ni rendimiento en un dispositivo físico.

Se añade diagnóstico `Server-Timing` del propietario y la fase fija `account`. Los nombres admitidos son `runtime`, `auth`, `account`, `records`, `guest_link`, `history` y `app`, con duraciones numéricas. No contiene nombres, correos, UID ni claves. Antes, la fase `auth` incluía también la primera consulta de cuenta: no debe compararse directamente con la nueva fase `auth` como si se hubiera acelerado Firebase Authentication.

## Validación y publicación

- 96 pruebas de lectura, dominio, vinculación segura, cuentas, borrado y límites de autorización; otras 15 de cuota, acceso y alertas. Las 111 pasaron.
- Tipos de los archivos modificados y sus dependencias: correctos. La configuración temporal de comprobación necesitó indicar la ubicación de los tipos de Node al estar fuera del repositorio; el primer intento sin esa ubicación no se cuenta como aprobado.
- Compilación incremental del backend desde `6cdc5119cd5be134efbcc65ff4bb9e8c79ef1621`, sobre el artefacto TEST verificado de `6cac138fe945b596e2cbc0f4892a07e2da8723fb`. Antes de modificarlo, la salida del compilador de los tres módulos coincidía exactamente con sus archivos publicados anteriores.
- Cinco archivos compilados o mapas cambiaron; los otros 2.742 archivos de la función, sus dependencias y el manifiesto del frontend quedaron idénticos. Se verificó el arranque del servidor y la resolución de dependencias contenida en la función, sin proveedores externos.
- Siete rutas y 89 recursos del frontend comprobados antes y después de actualizar el dominio estable TEST. El dashboard privado devuelve 401 sin sesión. Ambas cuentas realizaron las lecturas comparativas autenticadas con 200 y la identidad esperada.

Preview: `https://kpfm-chat-test-20261203.vercel.app`.

Despliegue: `dpl_9shXYb9yPAe3wTuWf1s6a5e3AZkW`. La versión TEST anterior puede recuperarse reasignando el alias a `dpl_4iv3DqXchwuvu9UqzesniwRokt8W`.

La publicación se limita a TEST. `krakenpfm.ch` conserva la fase móvil publicada anteriormente. El artefacto TEST contiene su configuración pública de Firebase TEST y requiere una compilación separada con la configuración correspondiente para publicar este cambio en producción.

## Pendientes que se mantienen

- Latencia HTTP <500 ms, arranque en frío, primera visita visual y dispositivos físicos.
- Configuración remota de Firestore, pendiente por decisión del usuario: sin cambios de reglas, índices, región, permisos, cuotas o facturación.
- Aprobación bancaria de Payrexx y recorrido completo de pago, webhook, recibo y devolución en una instancia TEST aislada. La última inspección acreditaba un proveedor Live; el modo TEST de la aplicación no acredita el sandbox del proveedor.
- WhatsApp y los otros pendientes de la [validación conectada](dashboard-connected-validation.md). Esta optimización no declara completadas esas conexiones.

## Evidencia local

`outputs/dashboard-next-step-2026-12-06/` contiene `api-paired-proof.json`, `api-paired-warm-proof.json`, `api-server-timing-first-after.json`, `incremental-build-proof.json`, `test-candidate-proof.json`, `test-alias-proof.json` y `release-state.json`.

La medición aislada original se sobrescribió durante la primera repetición y no se usa como evidencia comparativa. La repetición quedó renombrada como `api-server-timing-first-after.json`. Las dos comparaciones conservadas volvieron a medir directamente ambos despliegues inmutables y son las fuentes de la tabla.
