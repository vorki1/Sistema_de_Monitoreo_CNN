let RETORNO_DETALLE = null
let GRAFICO_HISTORICO = null
let OBSERVADOR_HISTORICO = null
let PETICION_HISTORICO = null
let CONSULTA_HISTORICO = 0
let TEMPORIZADOR_HISTORICO = null
let RELOJ_HISTORICO = null
let PETICION_HISTORIAL_ALERTAS = null
let CONSULTA_HISTORIAL_ALERTAS = 0

function limpiarHistorialAlertas() {
  CONSULTA_HISTORIAL_ALERTAS++
  PETICION_HISTORIAL_ALERTAS?.abort()
  PETICION_HISTORIAL_ALERTAS = null
}

function limpiarGraficoHistorico() {
  if (typeof ESTADISTICAS_INSTRUMENTO !== 'undefined') ESTADISTICAS_INSTRUMENTO.limpiar()
  clearInterval(RELOJ_HISTORICO)
  RELOJ_HISTORICO = null
  clearTimeout(TEMPORIZADOR_HISTORICO)
  TEMPORIZADOR_HISTORICO = null
  CONSULTA_HISTORICO++
  PETICION_HISTORICO?.abort()
  PETICION_HISTORICO = null
  OBSERVADOR_HISTORICO?.disconnect()
  OBSERVADOR_HISTORICO = null
  GRAFICO_HISTORICO?.dispose()
  GRAFICO_HISTORICO = null
}

async function renderDetalleInstrumento(identificador, retorno = null) {
  const vista = ['dashboard', 'treemap', 'alertas'].includes(retorno?.tipo) ? retorno.tipo : 'areas'
  const soloOperativas = vista !== 'alertas'
  actualizarNavbar(vista, identificador, { tipo: 'detalle', identificador: Number(identificador), retorno })
  RETORNO_DETALLE = retorno
  const version = VERSION_VISTA
  const app = document.getElementById('app')
  app.innerHTML = '<p class="sin-datos" role="status">Cargando información del instrumento…</p>'
  let info
  let errorInformacion = null
  try {
    info = await cargarInformacionInstrumento(identificador)
  } catch (error) {
    // Un instrumento retirado del catálogo puede conservar episodios de alertas.
    errorInformacion = error
  }
  if (version !== VERSION_VISTA) return
  ASISTENTE.actualizarEtiqueta?.(Number(identificador), info?.Nombre_TAG)
  const campos = [['TAG', 'Nombre_TAG'], ['Descripción', 'Descripcion'],
    ['Área', 'Area'], ['Subárea', 'Subarea'], ['Sistema', 'Sistema'], ['Unidad', 'Unidad_de_Ingenieria']]
  app.innerHTML = `
    <section class="detalle-view">
      <div class="detalle-navegacion">
        <button class="btn-volver" type="button" data-accion="volverDesdeDetalle">
          Volver
        </button>
      </div>
      <div class="detalle-resumen">
        <section class="detalle-panel" aria-labelledby="titulo-info-instrumento">
          <h2 id="titulo-info-instrumento">Información del instrumento</h2>
          <div class="detalle-card detalle-ficha-instrumento">
            ${errorInformacion ? `<p role="alert">${textoHTML(errorInformacion.message)}</p>
              <p>Puedes consultar las alertas guardadas de este instrumento.</p>
              <button id="reintentar-info-instrumento" class="btn-accion">Reintentar información</button>`
              : `<table class="tabla-detalle"><tbody>${campos.map(([titulo, campo]) =>
                `<tr><th>${titulo}</th><td>${textoHTML(info[campo] ?? '—')}</td></tr>`).join('')}</tbody></table>`}
          </div>
        </section>
        <section class="detalle-panel" aria-labelledby="titulo-alertas-activas">
          <div class="detalle-alertas-titulo">
            <h2 id="titulo-alertas-activas">Alertas activas del instrumento</h2>
            <span id="conteo-alertas-activas" class="detalle-alertas-conteo" hidden></span>
          </div>
          <div class="detalle-alertas-contenido" role="region" aria-labelledby="titulo-alertas-activas" tabindex="0">
            <div id="alertas-detalle-instrumento" role="status">Cargando alertas activas…</div>
          </div>
        </section>
      </div>
      <article class="detalle-card historico-card">
        <div class="historico-encabezado">
          <div><h2>Histórico del instrumento</h2><p class="historico-fuente">Datos extraídos de Metris</p></div>
          <form id="formulario-historico" class="controles-historico">
            <div class="historico-periodos" role="group" aria-label="Período del gráfico">
              ${[[15,'15 min'],[60,'1 hora'],[360,'6 horas'],[720,'12 horas']].map(([valor,texto]) =>
                `<button class="historico-periodo" type="button" data-periodo-historico="${valor}" aria-pressed="${valor === 60}">${texto}</button>`).join('')}
              <button id="ver-deteccion-alerta" class="historico-periodo" type="button" data-periodo-historico="deteccion" aria-pressed="false" disabled title="Consultando alertas del instrumento">Detección de la alerta</button>
            </div>
            <input id="minutos-historico" type="hidden" value="60">
          </form>
        </div>
        <div id="estado-historico" role="status" aria-live="polite"></div>
        <div id="grafico-historico" class="grafico-historico" role="img" aria-label="Histórico del instrumento" hidden></div>
      </article>
      <article class="detalle-card historial-alertas-card" id="historial-alertas-instrumento"
        data-instrumento="${textoHTML(identificador)}" data-solo-operativas="${soloOperativas}">
        <h2>Historial de alertas</h2>
        <p>Cada registro es un episodio guardado, distinto de las muestras del gráfico. Las fechas se muestran en hora de Chile.</p>
        ${soloOperativas ? '<p>Este historial muestra episodios de nivel crítico o de emergencia.</p>' : ''}
        <label for="estado-historial-alertas">Estado de las alertas</label>
        <select id="estado-historial-alertas">
          <option value="cerradas" selected>Desactivadas</option>
          <option value="activas">Activas</option>
          <option value="todas">Todas</option>
        </select>
        <div id="contenido-historial-alertas" aria-live="polite"></div>
      </article>
    </section>`
  if (!errorInformacion && typeof iniciarEditorInstrumento === 'function') {
    iniciarEditorInstrumento(identificador, info, actual => {
      Object.assign(info, actual)
      GRAFICO_HISTORICO?.setOption({ yAxis: { name: actual.Unidad_de_Ingenieria || '' },
        tooltip: { valueFormatter: valor => `${valor ?? 'Sin dato'} ${actual.Unidad_de_Ingenieria || ''}` } })
      // El análisis de navegación también cambia al mover un instrumento.
      cargarDatosBase().then(base => { DATOS_APP = base }).catch(() => {
        const aviso = document.querySelector('.instrumento-pie [role="status"]')
        if (aviso) aviso.textContent = 'Cambios guardados. Recarga la página para actualizar la navegación.'
      })
    })
  }
  iniciarControlesHistorico(identificador, info)
  const reintentarInfo = document.getElementById('reintentar-info-instrumento')
  if (reintentarInfo) reintentarInfo.onclick = () => renderDetalleInstrumento(identificador, retorno)
  actualizarHistoricoInstrumento(identificador, info?.Unidad_de_Ingenieria)
  cargarAlertasDetalleInstrumento(identificador)
  iniciarHistorialAlertasInstrumento(identificador)
  if (typeof DETECCION_ALERTA !== 'undefined') DETECCION_ALERTA.preparar(identificador)
}

function iniciarControlesHistorico(id, info) {
  const form = document.getElementById('formulario-historico')
  const input = document.getElementById('minutos-historico')
  if (!form || !input) return
  form.onclick = event => {
    const boton = event.target.closest('[data-periodo-historico]')
    if (!boton || boton.disabled) return
    const periodo = boton.dataset.periodoHistorico
    if (periodo !== 'deteccion' && ![15,60,360,720].includes(Number(periodo))) return
    form.querySelectorAll('[data-periodo-historico]').forEach(b => b.setAttribute('aria-pressed',String(b === boton)))
    if (periodo === 'deteccion') return DETECCION_ALERTA.mostrar(id, info?.Unidad_de_Ingenieria)
    input.value = periodo
    return actualizarHistoricoInstrumento(id, info?.Unidad_de_Ingenieria)
  }
  form.onsubmit = event => event.preventDefault()
}

function iniciarHistorialAlertasInstrumento(id) {
  const selector = document.getElementById('estado-historial-alertas')
  selector.value = 'cerradas'
  selector.onchange = () => cargarHistorialAlertasFicha(id, selector.value, 1)
  return cargarHistorialAlertasFicha(id, 'cerradas', 1)
}

function renderTablaHistorialAlertas(pagina) {
  const filas = pagina.data.map(episodio => `<tr data-episodio="${textoHTML(episodio.id)}">
    <td>${textoHTML(episodio.id)}</td>
    <td>${renderTipoAlerta(episodio.Tipo_Alerta)}</td>
    <td><span class="chip-alerta ${claseNivelAlerta(episodio.Nivel_Alerta)}">${textoHTML(episodio.Nivel_Alerta ?? '—')}</span></td>
    <td>${episodio.Alarma_Activa ? 'Activa' : 'Desactivada'}</td>
    <td>${textoHTML(formatearFechaAlerta(episodio.Fecha_Inicio_Alarma))}</td>
    <td>${textoHTML(formatearFechaAlerta(episodio.Fecha_Ultima_Actualizacion))}</td>
    <td>${episodio.Fecha_Fin === null && episodio.Alarma_Activa ? 'En curso' : textoHTML(formatearFechaAlerta(episodio.Fecha_Fin))}</td>
    <td>${textoHTML(episodio.Ciclos_Alarma ?? '—')}</td>
  </tr>`).join('')
  const tabla = filas ? `<div class="tabla-wrapper"><table class="tabla-instrumentos tabla-historial-alertas">
    <thead><tr><th>Episodio</th><th>Tipo</th><th>Nivel registrado</th><th>Estado</th><th>Inicio</th><th>Última actualización</th><th>Fin</th><th>Ciclos</th></tr></thead>
    <tbody>${filas}</tbody></table></div>` : '<p class="sin-datos-detalle">No hay registros de alertas para el filtro seleccionado.</p>'
  return tabla + renderPaginacionAlertas(pagina, { unidad: 'registros', etiqueta: 'Páginas del historial de alertas' })
}

async function cargarHistorialAlertasFicha(id, estado = 'cerradas', page = 1) {
  limpiarHistorialAlertas()
  const consulta = CONSULTA_HISTORIAL_ALERTAS
  const ficha = document.getElementById('historial-alertas-instrumento')
  const contenido = document.getElementById('contenido-historial-alertas')
  if (!ficha || !contenido) return
  const selector = document.getElementById('estado-historial-alertas')
  selector.value = estado
  contenido.innerHTML = '<p role="status">Cargando historial de alertas…</p>'
  contenido.onclick = null
  contenido.onsubmit = null
  const controller = new AbortController()
  PETICION_HISTORIAL_ALERTAS = controller
  const vigente = () => consulta === CONSULTA_HISTORIAL_ALERTAS && ficha.isConnected && String(ficha.dataset.instrumento) === String(id)
  try {
    const soloOperativas = ficha.dataset.soloOperativas === 'true'
    const pagina = await cargarHistorialAlertasInstrumento(id, { estado, page, limit: 50, soloOperativas }, { signal: controller.signal })
    if (!vigente()) return
    contenido.innerHTML = renderTablaHistorialAlertas(pagina)
    conectarPaginacionAlertas(contenido, siguiente => {
      if (vigente()) return cargarHistorialAlertasFicha(id, estado, siguiente)
    })
  } catch (error) {
    if (!vigente() || controller.signal.aborted) return
    contenido.innerHTML = `<p role="alert">No se pudo cargar el historial: ${textoHTML(error.message)}</p>
      <button class="btn-accion" data-reintentar>Reintentar historial</button>`
    contenido.onclick = event => {
      if (event.target.closest('button[data-reintentar]') && vigente()) return cargarHistorialAlertasFicha(id, estado, page)
    }
  } finally {
    if (consulta === CONSULTA_HISTORIAL_ALERTAS) PETICION_HISTORIAL_ALERTAS = null
  }
}

async function cargarAlertasDetalleInstrumento(id) {
  const contenedor = document.getElementById('alertas-detalle-instrumento')
  if (!contenedor) return
  contenedor.textContent = 'Cargando alertas activas…'
  try {
    const alertas = await cargarTablaAlertas({ soloOperativas:false })
    if (!contenedor.isConnected) return
    const activas = alertas.filter(alerta =>
      alerta.Alarma_Activa && String(alerta.Identificador) === String(id)
    )
    contenedor.innerHTML = renderAlertasInstrumento(activas)
    if (typeof ESTADISTICAS_INSTRUMENTO !== 'undefined') ESTADISTICAS_INSTRUMENTO.pintar()
    const conteo = document.getElementById('conteo-alertas-activas')
    conteo.textContent = `${activas.length} alertas`
    conteo.hidden = activas.length <= 1
  } catch (error) {
    if (!contenedor.isConnected) return
    contenedor.innerHTML = `<p role="alert">${textoHTML(error.message)}</p><button class="btn-accion">Reintentar alertas</button>`
    contenedor.querySelector('button').onclick = () => cargarAlertasDetalleInstrumento(id)
  }
}

function normalizarHistorico(muestras) {
  return muestras.map(punto => {
    const fecha = Date.parse(punto.x)
    const valor = punto.y
    return [fecha, valor === null || valor === undefined || valor === '' ? null : Number(valor)]
  }).filter(([fecha, valor]) => Number.isFinite(fecha) && (valor === null || Number.isFinite(valor)))
    .sort((a, b) => a[0] - b[0])
}

function actualizarTemaGraficoHistorico() {
  if (!GRAFICO_HISTORICO) return

  const estilos = getComputedStyle(document.documentElement)
  const color = variable => estilos.getPropertyValue(variable).trim()
  const texto = color('--texto')
  const borde = color('--gris-borde')
  const serie = color('--azul-principal')

  GRAFICO_HISTORICO.setOption({
    textStyle: { color: texto, fontFamily: color('--fuente-datos') },
    tooltip: {
      backgroundColor: color('--superficie'),
      borderColor: borde,
      textStyle: { color: texto },
      axisPointer: { label: { backgroundColor: color('--azul-solido'), color: color('--texto-inverso') } }
    },
    xAxis: { axisLabel: { color: texto }, axisLine: { lineStyle: { color: color('--borde-control') } } },
    yAxis: {
      axisLabel: { color: texto },
      nameTextStyle: { color: texto },
      splitLine: { lineStyle: { color: borde } }
    },
    dataZoom: [
      {},
      {
        backgroundColor: color('--gris-fondo'),
        borderColor: borde,
        fillerColor: color('--grafico-seleccion'),
        textStyle: { color: texto },
        handleStyle: { color: color('--superficie'), borderColor: serie },
        moveHandleStyle: { color: serie },
        dataBackground: { lineStyle: { color: borde }, areaStyle: { color: borde } },
        selectedDataBackground: { lineStyle: { color: serie }, areaStyle: { color: serie } }
      }
    ],
    series: [{ lineStyle: { color: serie }, itemStyle: { color: serie } }]
  })
}

function iniciarRelojHistorico(minutos, consulta, contenedor, id) {
  clearInterval(RELOJ_HISTORICO)
  const avanzar = () => {
    if (consulta !== CONSULTA_HISTORICO || !contenedor.isConnected) {
      clearInterval(RELOJ_HISTORICO)
      RELOJ_HISTORICO = null
      return
    }
    if (!GRAFICO_HISTORICO || contenedor.hidden) return
    const ahora = Date.now()
    // Mover solo la vista: los puntos recibidos conservan fecha y valor.
    GRAFICO_HISTORICO.setOption({xAxis:{min:ahora-minutos*60000,max:ahora},
      series:[{markLine:typeof DETECCION_ALERTA !== 'undefined' ? DETECCION_ALERTA.marca(id,ahora-minutos*60000,ahora) : {data:[]}}]})
  }
  avanzar()
  RELOJ_HISTORICO = setInterval(avanzar,1000)
}

async function actualizarHistoricoInstrumento(id, unidad, automatico = false, minutosActivos = null) {
  const input = document.getElementById('minutos-historico')
  if (!input || (!automatico && !input.reportValidity())) return
  const minutos = automatico ? minutosActivos : Number(input.value)
  if (!automatico) limpiarGraficoHistorico()
  clearTimeout(TEMPORIZADOR_HISTORICO)
  TEMPORIZADOR_HISTORICO = null
  const consulta = CONSULTA_HISTORICO
  const estado = document.getElementById('estado-historico')
  const contenedor = document.getElementById('grafico-historico')
  if (!automatico) {
    contenedor.hidden = true
    estado.hidden = false
    estado.textContent = 'Cargando histórico…'
  }
  const controller = new AbortController()
  PETICION_HISTORICO = controller
  try {
    const muestras = await cargarHistoricoInstrumento(id, minutos, { signal: controller.signal })
    if (consulta !== CONSULTA_HISTORICO || !contenedor.isConnected) return
    const puntos = normalizarHistorico(muestras)
    if (muestras.length && !puntos.length) throw new Error('El histórico recibido no contiene muestras con el formato esperado (x, y).')
    if (typeof ESTADISTICAS_INSTRUMENTO !== 'undefined') ESTADISTICAS_INSTRUMENTO.actualizar(id,puntos,unidad,puntos[0]?.[0],puntos.at(-1)?.[0])
    if (!window.echarts) throw new Error('No se pudo cargar la biblioteca del gráfico. Comprueba tu conexión y vuelve a consultar.')
    contenedor.hidden = false
    const ultimo = puntos.findLast(([, valor]) => valor !== null)
    const marcador = {silent:true,symbol:'circle',symbolSize:6,label:{show:false},data:ultimo ? [{coord:ultimo}] : []}
    const marcaDeteccion = typeof DETECCION_ALERTA !== 'undefined' ? DETECCION_ALERTA.marca(id,Date.now()-minutos*60000,Date.now()) : {data:[]}
    const nuevo = !GRAFICO_HISTORICO
    if (nuevo) GRAFICO_HISTORICO = echarts.init(contenedor)
    const formatoFecha = valor => new Date(valor).toLocaleString('es-CL', { timeZone: 'America/Santiago' })
    if (nuevo) GRAFICO_HISTORICO.setOption({
      animation: false,
      tooltip: { trigger: 'axis', renderMode: 'richText', axisPointer: { type: 'cross' }, valueFormatter: valor => `${valor ?? 'Sin dato'} ${unidad || ''}` },
      grid: { left: 65, right: 30, top: 50, bottom: 85, containLabel: true },
      xAxis: { type: 'time', splitNumber: 4, axisLabel: { hideOverlap: true, fontSize: 11, formatter: valor => new Date(valor).toLocaleTimeString('es-CL', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hour12: false }) } },
      yAxis: { type: 'value', scale: true, name: unidad || '' },
      graphic:{id:'sin-datos',type:'text',left:'center',top:'middle',silent:true,invisible:Boolean(ultimo),style:{text:'Sin datos disponibles',fill:'#9aabbc',font:'14px sans-serif'}},
      dataZoom: [{ type: 'inside' }, { type: 'slider', bottom: 10, labelFormatter: formatoFecha }],
      series: [{ name: 'Valor', type: 'line', showSymbol: puntos.length === 1, connectNulls: false, data: puntos, markPoint: marcador, markLine: marcaDeteccion }]
    })
    else GRAFICO_HISTORICO.setOption({graphic:{id:'sin-datos',invisible:Boolean(ultimo)},series:[{data:puntos,showSymbol:puntos.length===1,markPoint:marcador,markLine:marcaDeteccion}]})
    if (nuevo) {
      actualizarTemaGraficoHistorico()
      OBSERVADOR_HISTORICO = new ResizeObserver(() => GRAFICO_HISTORICO?.resize())
      OBSERVADOR_HISTORICO.observe(contenedor)
      iniciarRelojHistorico(minutos, consulta, contenedor, id)
    }
    estado.textContent = ''
    estado.hidden = true
  } catch (error) {
    if (consulta !== CONSULTA_HISTORICO || controller.signal.aborted) return
    if (typeof ESTADISTICAS_INSTRUMENTO !== 'undefined') ESTADISTICAS_INSTRUMENTO.error(id)
    if (!GRAFICO_HISTORICO) contenedor.hidden = true
    estado.hidden = false
    estado.textContent = `No se pudo actualizar el histórico: ${error.message}${GRAFICO_HISTORICO ? ' Se conserva la última lectura recibida.' : ''} Se reintentará automáticamente.`
  } finally {
    if (consulta === CONSULTA_HISTORICO && contenedor.isConnected && !controller.signal.aborted) {
      PETICION_HISTORICO = null
      TEMPORIZADOR_HISTORICO = setTimeout(() => {
        if (consulta === CONSULTA_HISTORICO && contenedor.isConnected) return actualizarHistoricoInstrumento(id, unidad, true, minutos)
      }, 1000)
    }
  }
}

function volverDesdeDetalle() {
  return abrirVista(RETORNO_DETALLE ?? { tipo: 'areas' })
}

function obtenerInstrumentoPorId(identificador) {
  const data = DATOS_APP.instrumentos.instrumentos || DATOS_APP.instrumentos || []

  return data.find(inst => String(inst.Identificador) === String(identificador))
}

function obtenerAlertasPorInstrumento(identificador) {
  const alertas = DATOS_APP.datosInstrumentos.alertas || []

  return alertas.filter(alerta => String(alerta.Identificador) === String(identificador))
}

function renderAlertasInstrumento(alertas) {
  if (!alertas.length) {
    return '<div class="sin-datos-detalle">No hay alertas activas registradas para este instrumento.</div>'
  }

  return `
    <div class="lista-alertas-detalle">
      ${alertas.map((alerta, index) => {
        const nivel = alerta.Nivel_Alerta || '—'
        const tipo = alerta.Tipo_Alerta || '—'
        const congelada = etiquetaAlertaCongelada(tipo)

        return `
          <article class="alerta-detalle">
            <header class="alerta-detalle-header">
              <p class="alerta-detalle-referencia">Alerta ${index + 1} · ${textoHTML(alerta.Nombre_TAG || '—')}</p>
              <span class="chip-alerta ${claseNivelAlerta(nivel)}">${textoHTML(nivel)}</span>
            </header>
            <h3${congelada ? ' class="titulo-alerta-congelada"' : ''}>${congelada || textoHTML(formatearTexto(tipo))}</h3>
            <p class="alerta-detalle-descripcion">${obtenerDescripcionTipoAlerta(tipo)}</p>
            ${index === 0 ? `<div class="alerta-estadisticas" data-estadisticas-instrumento="${textoHTML(alerta.Identificador)}"><strong class="alerta-estadisticas-titulo">Estadísticas del período consultado</strong><p class="alerta-estadisticas-nota">Consultando la tendencia…</p></div>` : ''}
            <dl class="alerta-detalle-datos">
              <div>
                <dt>Inicio</dt>
                <dd>${formatearFechaDashboard(alerta.Fecha_Inicio_Alarma)}</dd>
              </div>
              <div>
                <dt>Última actualización</dt>
                <dd>${formatearFechaDashboard(alerta.Fecha_Ultima_Actualizacion)}</dd>
              </div>
              <div>
                <dt>Ciclos</dt>
                <dd>${textoHTML(alerta.Ciclos_Alarma ?? '—')}</dd>
              </div>
            </dl>
          </article>
        `
      }).join('')}
    </div>
  `
}

function obtenerDescripcionNivelAlerta(nivel) {

  const nivelNormalizado = normalizarTexto(nivel)

  if (nivelNormalizado.includes('PREVENTIVO')) {
    return 'Se detectó una condición que requiere observación y seguimiento preventivo.'
  }

  if (nivelNormalizado.includes('CRITICO')) {
    return 'Se detectó una condición que requiere una revisión prioritaria del instrumento y de su comportamiento.'
  }

  if (nivelNormalizado.includes('EMERGENCIA')) {
    return 'Se detectó una condición de alta severidad que debe ser evaluada inmediatamente.'
  }

  return 'No existe una descripción disponible para este nivel de alerta.'
}

function obtenerDescripcionTipoAlerta(tipo) {

  const tipoNormalizado = normalizarTexto(tipo)
    .replaceAll(' ', '_')

  if (tipoNormalizado.includes('SENAL_CONGELADA')) {
    return 'La señal, que normalmente varía, dejó de moverse: en los últimos 20 minutos queda prácticamente fija en un mismo valor, aunque en la referencia histórica de 4 días sí presentaba variaciones. Si se mantiene así durante 10 ciclos (unos 100 minutos), la alerta pasa a nivel crítico.'
  }

  if (tipoNormalizado.includes('MEDIA_CONGELADA')) {
    return 'La señal permanece fija en un mismo valor distinto de cero, sin ninguna variación, tanto en la referencia histórica de 4 días como en los últimos 20 minutos. Es la misma situación que «Todos cero», pero aquí el valor congelado es un número distinto de cero.'
  }

  if (tipoNormalizado.includes('TODOS_CERO')) {
    return 'La señal permanece fija en valor cero, sin ninguna variación, tanto en la referencia histórica de 4 días como en los últimos 20 minutos, por lo que no aporta información sobre el comportamiento del instrumento. Es la misma situación que «Media congelada», pero aquí el valor congelado es cero.'
  }

  if (tipoNormalizado.includes('CAMBIO_BRUSCO')) {
    return 'Se detecta una variación repentina y significativa en el valor de la señal respecto de su comportamiento reciente.'
  }

  if (tipoNormalizado.includes('OSCILACION')) {
    return 'La señal presenta variaciones repetitivas o inestables durante el período analizado.'
  }

  if (tipoNormalizado.includes('RECUPERADA')) {
    return 'La señal vuelve a presentar variaciones después de haber estado fija (en cero o en un valor constante) durante la referencia histórica. Es un aviso informativo de recuperación.'
  }

  return 'No existe una descripción disponible para este tipo de alerta.'
}
