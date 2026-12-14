# Frontend de monitoreo CNN

En desarrollo, el frontend consulta `http://localhost:8000`. En CMP, el navegador usa `/api` sobre el mismo origen HTTPS. Consulta la [auditoría y guía de despliegue](SEGURIDAD_CMP.md) para preparar el servidor privado.

Con el backend iniciado, instalar los gráficos y servir esta carpeta desde el origen local permitido por CORS.

```powershell
npm ci --ignore-scripts
npm run vendor
npm ci --ignore-scripts
npm run vendor
python -m http.server 5173 --bind 127.0.0.1
```

Abrir [el frontend local](http://127.0.0.1:5173). Evitar abrir `index.html` mediante `file://`.

Al iniciar la aplicación se consulta `/instrumento/analisis-matriz-a` como contexto del catálogo. La navegación consulta áreas, subáreas y sistemas por nivel; al seleccionar sistemas se cargan sus instrumentos. El detalle consulta `/instrumento/{id}` y el gráfico `/instrumento/{id}/historico?minutos=60`, con un intervalo editable de 1 a 720 minutos. Las fechas del gráfico se muestran en la zona `America/Santiago`.

Los nombres repetidos de sistemas se filtran usando el contexto de área/subárea del análisis; los instrumentos se filtran por sus propios campos de jerarquía. El análisis se obtiene al cargar la aplicación; recargar la página actualiza ese contexto.

Dashboard, Áreas y Treemap muestran alertas críticas y de emergencia. Las consultas operativas envían `solo_operativas=true` a Capstone para filtrar los registros antes de calcular los totales o paginar. Los filtros de nivel y subárea del dashboard usan la colección completa de alertas activas operativas. «Actualizar datos» vuelve a consultar esos registros.

«Todas las alertas» muestra episodios activos y cerrados, incluidas las preventivas. Sus filtros de estado y nivel se aplican antes de paginar. Al abrir la ficha de un instrumento desde esa sección, el historial y el asistente conservan el alcance de todos los niveles. Las reglas de escalamiento de preventivas se definirán por separado.

La ficha del instrumento y la selección de sistemas consultan `/alertas/tabla-alertas-instrumentos`, filtrando las alertas activas por instrumento o por área/subárea/sistema. Los errores de alertas se muestran con reintento sin impedir consultar la información ni el histórico del instrumento. Las fechas de alertas sin offset del backend se interpretan como UTC y se muestran en `America/Santiago`. El dashboard muestra el último ciclo exitoso registrado; no hay actualización automática.

El gráfico carga ECharts desde el mismo origen. La imagen de producción incorpora la versión fijada en `package-lock.json`.

Pruebas de integración de contratos y transformación del histórico, sin dependencias adicionales:

```powershell
node --test tests/api.test.cjs
```

La tarjeta «Última actualización» del dashboard consulta `GET /matriz/ultimo-ciclo-exitoso` al abrirse y mediante «Actualizar datos». Muestra la fecha de fin en `America/Santiago` y los instrumentos evaluados. Su carga, error y reintento son independientes de los KPI.

La ficha incorpora «Historial de alertas» mediante `GET /alertas/instrumento/{id}/historial?estado=cerradas&page=1&limit=50`. El selector permite cerradas, activas o todas y vuelve a página 1 al cambiar. Se conservan el orden del servidor y el `id` de cada episodio, aunque se repita el instrumento o tipo. Se muestran tipo, nivel registrado, estado, inicio, última actualización, fin y ciclos; fin null en una activa figura como «En curso». No se reconstruye la evolución de severidad ni se convierten ciclos a minutos.

El historial vacío es válido. Los errores HTTP 404 y 422 se muestran con detalle y reintento dentro del panel; no impiden consultar las muestras ni las activas. Las peticiones anteriores se cancelan y sus respuestas se descartan al cambiar ficha, filtro o página. Si la información del catálogo falla —por ejemplo, un instrumento retirado— la ficha mantiene accesibles las consultas de alertas guardadas. No se modificaron las consultas jerárquicas ni el backend.

Para ejecutar la validación existente y las pruebas nuevas de clientes y vistas:

```powershell
node --test tests/api.test.cjs tests/monitoreo.test.cjs
```

Validación de esta entrega: 29 pruebas automatizadas aprobadas (16 existentes y 13 nuevas). Con el backend local se comprobaron el ciclo exitoso, las tres opciones de estado del historial, el instrumento 8942 con 11 episodios cerrados y la conservación del gráfico. Los casos null, error independiente, cancelación, episodios repetidos e instrumento retirado se cubren con respuestas controladas exclusivamente en las pruebas.


El asistente usa una sola conversación para todas las vistas y fichas mediante
`POST /asistente/chat`. Admite texto libre y conserva el ID y hasta 30 turnos de
presentación en `sessionStorage` del mismo tab (24 horas desde actividad local).
No guarda resultados completos de herramientas ni series Metris en el navegador.
El contexto de navegación solo se envía al cambiar el instrumento seleccionado;
la sugerencia de evaluación requiere una acción del usuario y comparte el chat.
«Nueva conversación» inicia otro chat explícitamente. Un ID expirado muestra el
error para que el usuario pueda iniciar uno nuevo. El cliente permite hasta 195 s,
para cubrir el presupuesto de 180 s del backend. Los timeouts del modelo siguen
siendo una limitación del backend. Las respuestas y avisos se muestran como texto
escapado; los enlaces a fichas se construyen solo con identificadores validados.


Contrato público del chat (2026-11-30): estado, respuesta, conversacion_id y
avisos; enlaces opcionales contienen únicamente instrumento_id para abrir fichas.
El cliente no exige ni conserva referencias, filtros, solicitudes ni resultados
de herramientas. Descarta esos campos incluso si un servidor antiguo o un modo
de depuración los devuelve. Las sesiones previas se migran a datos de presentación,
conservando conversación, mensajes, contexto original de reintentos y fecha.
Los avisos y estados limitados se muestran; las respuestas se mantienen como texto
escapado. El chat no envía parámetros de depuración. La validación actual incluye
47 pruebas de frontend, con contrato reducido, migración y descarte de trazas.


Formato del chat (2026-11-30): las respuestas del asistente se muestran como Markdown mediante Marked 18.4.0, servido localmente desde vendor. Admite negritas, encabezados, listas anidadas, tablas y bloques de codigo. El renderizador escapa HTML y muestra enlaces e imagenes del modelo solo como texto; la navegacion a instrumentos sigue usando exclusivamente los IDs validados del contrato publico. Mensajes del usuario y avisos permanecen como texto escapado. Si falla la biblioteca, se muestra texto seguro. Se conserva el Markdown original en la sesion, por lo que las respuestas anteriores tambien adquieren formato al recargar. Ejecutar npm ci --ignore-scripts y npm run vendor antes de servir el frontend. Dockerfile.cmp incorpora la biblioteca y su licencia, sin desplegar cambios en CMP. Validacion: 51 pruebas del frontend.


Ventana del chat (2026-11-30): en PC, arrastrar cualquiera de los bordes o esquinas redimensiona la ventana de forma continua, sin botones de tamano. Parte del tamano base al cargar o recargar y no guarda medidas en la sesion. Se conserva el ajuste al cerrar/abrir durante la misma visita. Ancho entre 320 y 760 px, altura acotada por el contenido minimo y el espacio disponible (maximo 800 px), siempre dentro del viewport. En movil se eliminan medidas personalizadas y se conserva pantalla completa. Spinner y tres mensajes de espera con fundido cada 5 segundos; son acompanamiento visual, no etapas reales del backend ni estimacion de progreso. Cerrar no cancela la peticion. Al terminar con el chat cerrado se muestra un indicador 1 y un aviso superior por 7 segundos; pulsar el aviso solo lo descarta, abrir el chat limpia ambos. Los errores tambien notifican con un texto distinto. Sin solicitudes de permisos o notificaciones del sistema. Colores heredados del tema claro/oscuro. Hasta 600 px de ancho, el chat ocupa toda la pantalla con safe areas y altura dinamica; al cerrar devuelve acceso a la vista anterior. La navegacion de fondo queda inactiva solo mientras el dialogo movil esta abierto; Escape y el foco quedan dentro del chat. Respeta movimiento reducido. Validacion: 64 pruebas automatizadas y comprobacion visual real de arrastre, limites y restablecimiento; comprobacion previa en escritorio/movil (390 x 844), con recepcion real de una respuesta de Gemini al cerrar el chat. No cambia API ni pipeline.


Identificacion visible (2026-11-30): TAG como etiqueta en tablas, fichas, contexto y enlaces del chat; los IDs se conservan en la navegacion y las peticiones. Todas las alertas incorpora Descripcion inmediatamente a la derecha de Sensor, con texto escapado y alternativa si falta. Las referencias del chat incluyen instrumento_id y nombre_tag; las sesiones preservan el TAG. Una ficha carga su TAG en el contexto visible y en la sugerencia de evaluacion, enviando el mismo instrumento_id validado. Si falta etiqueta se informa Sin TAG disponible. 61 pruebas de frontend pasan.


Bienvenida local (2026-12-01): el chat vacio muestra un mensaje inicial del asistente generado por el frontend. No se inserta como turno, no crea conversacion ni realiza llamadas al modelo, no consume tokens ni afirma estado operativo. Desaparece al comenzar a conversar y reaparece con Nueva conversacion. Abrir/cerrar no la duplica. 66 pruebas frontend pasan.
