# Auditoría de seguridad del frontend CNN

## Resultado y alcance

La revisión cubrió el frontend, las rutas que consume y la puerta de entrada propuesta para CMP. Las pruebas activas usaron el contenedor Nginx local con certificados efímeros y una API sintética. Las pruebas del backend se ejecutaron aparte con dependencias simuladas. La homologación requiere el host, la PKI, el firewall y los servicios internos de CMP.

| Prioridad | Hallazgo | Control o acción de cierre |
| --- | --- | --- |
| Crítica | El historial de Git del backend contiene una credencial de Metris. | Rotar la credencial, revocar los tokens asociados y revisar accesos, clones y artefactos. Eliminar el archivo del árbol vigente conserva las versiones históricas. |
| Alta | El servidor estático de desarrollo podía entregar JSON de instrumentos y alertas. Git conserva esos archivos en revisiones anteriores. | La imagen publica los recursos del frontend y el gateway devuelve `404` para datos, archivos de trabajo, secretos y metadatos Git. Restringir acceso a repositorios y artefactos anteriores según su clasificación. |
| Alta | La API de desarrollo sirve información operativa sin exigir identidad. | El perfil CMP deja un único puerto HTTPS de entrada y exige un certificado de cliente válido de la CA autorizada, con revocación. El proxy permite exclusivamente las rutas y métodos del frontend. |
| Alta | Algunos nombres de áreas y subáreas podían llegar sin escape a `innerHTML`. | Se escapan texto y atributos. La CSP restringe scripts y conexiones al propio origen, bloquea código en línea y evita que terceros enmarquen el sitio. Los atributos de estilo en línea se permiten para tamaños dinámicos. |
| Media | Una página de otro origen podía intentar consumir consultas con las credenciales del navegador. | Las peticiones del navegador iniciadas desde otro sitio se bloquean en la API. El asistente exige `Origin` HTTPS exacto para `POST`. Se limita el cuerpo a 4 KiB y se aplican cuotas de concurrencia y frecuencia. |
| Media | Dependencia del CDN y retención de respuestas sensibles en cachés HTTP. | ECharts 6.1.0 se sirve localmente desde una dependencia fijada. La API y el cliente aplican `no-store`. La navegación de la pestaña conserva IDs y selección de vista durante la sesión, y las respuestas del asistente viven en memoria. |

Los certificados aceptados tienen el mismo alcance. Si distintas personas deben ver áreas o instrumentos distintos, CMP debe definir esos permisos y aplicarlos en la API antes de abrir el acceso. Debe probarse con identidades separadas, modificando IDs y filtros en detalle, histórico, listados y asistente. Los filtros del navegador solo organizan la vista. [OWASP API Security Top 10](https://owasp.org/API-Security/editions/2023/en/0x00-header/).

## Evidencia reproducible

```powershell
npm ci --ignore-scripts
npm test
npm audit --omit=dev
docker build -f Dockerfile.cmp -t cnn-security-audit:local .
python tests/perimetro_cmp.py cnn-security-audit:local
```

El último comando requiere Docker, Python y OpenSSL. Si OpenSSL está fuera de `PATH`, indicar su ejecutable con `CNN_OPENSSL`. La prueba levanta contenedores temporales en una red aislada, publica el gateway en un puerto de loopback elegido por Docker y limpia los recursos al terminar.

- **37 pruebas frontend aprobadas.** Incluyen inyección HTML en nombres del catálogo y comprobación de origen, caché y redirecciones del cliente.
- **34 comprobaciones del perímetro aprobadas.** Incluyen certificados ausentes, de otra CA y revocados, acceso a archivos sensibles, rutas no permitidas, traversal con URL codificada, métodos, origen, cuerpo excesivo y respuesta `429`.
- **26 pruebas backend aprobadas** con servicios simulados. Las auditorías de dependencias npm y Python sobre las versiones declaradas no devolvieron avisos conocidos en la revisión. El escaneo de las imágenes finales y del host corresponde a la homologación.
- **Prueba en Chromium aprobada.** Con el certificado de prueba, el navegador recorrió áreas y subáreas, mostró el nombre malicioso como texto y dibujó un histórico sintético bajo la CSP. Las solicitudes observadas se quedaron en el origen local.

## Antes de habilitar CMP

1. Aplicar el [perfil de producción](../Servidor-Capstone/compose.cmp.yml) siguiendo la [guía de despliegue del backend](../Servidor-Capstone/SEGURIDAD_CMP.md). Verificar desde segmentos autorizados y no autorizados que solo sea accesible HTTPS por la IP privada y que los puertos de FastAPI, PostgreSQL y Ollama queden aislados.
2. Provisionar DNS privado, certificado de servidor, CA dedicada y CRL vigente. Probar alta, revocación y renovación desde estaciones administradas. Rotar la credencial de Metris antes de habilitar el perfil.
3. Validar con datos de homologación el histórico real, un ciclo de Metris, el asistente local, la latencia y los límites bajo carga. Revisar acceso y retención de logs, cifrado y restauración de respaldos, filtrado de egreso a Metris y escaneo de imágenes y host.

Referencias de implementación. [Cabeceras HTTP de OWASP](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html) · [TLS y revocación en Nginx](https://nginx.org/en/docs/http/ngx_http_ssl_module.html) · [Avisos y versiones de Apache ECharts](https://github.com/apache/echarts/releases).
