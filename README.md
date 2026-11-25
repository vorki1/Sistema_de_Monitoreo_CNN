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
