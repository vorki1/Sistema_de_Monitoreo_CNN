let FILTROS_TODAS_ALERTAS = { estado: 'todas', nivel: '', tipo: '', comparacionFecha: 'igual', fecha: '', page: 1 }
let CONSULTA_TODAS_ALERTAS = null

function limpiarConsultaTodasAlertas() {
  CONSULTA_TODAS_ALERTAS?.abort()
  CONSULTA_TODAS_ALERTAS = null
}

function renderTodasLasAlertas() {
  actualizarNavbar('alertas')
  document.getElementById('app').innerHTML = `
    <section class="dashboard-view vista-todas-alertas">
      <header class="dashboard-header">
        <div class="dashboard-intro">
          <h2>Todas las alertas</h2>
          <p>Consulta los episodios registrados, incluidas las alertas preventivas, críticas y de emergencia.</p>
        </div>
      </header>
      <article class="dashboard-card panel-card-dashboard">
        <div class="controles-todas-alertas">
          <div>
            <label for="estado-todas-alertas">Estado</label>
            <select id="estado-todas-alertas">
              <option value="todas">Activas y desactivadas</option>
              <option value="activas">Activas</option>
              <option value="cerradas">Desactivadas</option>
            </select>
          </div>
          <div>
            <label for="nivel-todas-alertas">Nivel</label>
            <select id="nivel-todas-alertas">
              <option value="">Todos los niveles</option>
              <option value="PREVENTIVO">Preventivo</option>
              <option value="CRITICO">Crítico</option>
              <option value="EMERGENCIA">Emergencia</option>
            </select>
          </div>
          <div class="filtro-tipo-todas-alertas">
            <label for="tipo-todas-alertas">Tipo de alerta</label>
            <select id="tipo-todas-alertas" disabled><option value="">Cargando tipos…</option></select>
            <button id="reintentar-tipos-alerta" class="btn-accion" type="button" hidden>Reintentar tipos</button>
          </div>
          <div>
            <label for="comparacion-fecha-todas-alertas">Comparación</label>
            <select id="comparacion-fecha-todas-alertas">
              <option value="igual">Igual a</option>
              <option value="posterior">Posterior a</option>
              <option value="anterior">Anterior a</option>
            </select>
          </div>
          <div>
            <label for="fecha-todas-alertas">Fecha de inicio (Chile)</label>
            <input id="fecha-todas-alertas" type="date" max="9999-12-30" />
          </div>
        </div>
        <div id="listado-todas-alertas" aria-live="polite"></div>
      </article>
    </section>`
  const controles = {
    estado: document.getElementById('estado-todas-alertas'),
    nivel: document.getElementById('nivel-todas-alertas'),
    tipo: document.getElementById('tipo-todas-alertas'),
    comparacionFecha: document.getElementById('comparacion-fecha-todas-alertas'),
    fecha: document.getElementById('fecha-todas-alertas')
  }
  const aplicarFiltros = () => {
    for (const [filtro, control] of Object.entries(controles)) {
      if (!control.disabled) FILTROS_TODAS_ALERTAS[filtro] = control.value
    }
    return cambiarPaginaTodasAlertas(1)
  }
  for (const [filtro, control] of Object.entries(controles)) {
    if (filtro !== 'tipo') control.value = FILTROS_TODAS_ALERTAS[filtro]
    control.onchange = aplicarFiltros
  }
  const reintentar = document.getElementById('reintentar-tipos-alerta')
  reintentar.onclick = () => cargarOpcionesTipoAlerta(controles.tipo, reintentar)
  cargarOpcionesTipoAlerta(controles.tipo, reintentar)
  return cambiarPaginaTodasAlertas(FILTROS_TODAS_ALERTAS.page)
}

async function cargarOpcionesTipoAlerta(selector, reintentar) {
  selector.innerHTML = '<option value="">Cargando tipos…</option>'
  reintentar.hidden = true
  try {
    const tipos = await cargarTiposAlerta()
    if (!selector.isConnected) return
    const seleccionado = FILTROS_TODAS_ALERTAS.tipo
    if (seleccionado && !tipos.includes(seleccionado)) tipos.push(seleccionado)
    selector.innerHTML = '<option value="">Todos los tipos</option>' + tipos.map(tipo =>
      `<option value="${textoHTML(tipo)}">${textoHTML(etiquetaAlertaCongelada(tipo) || formatearTexto(tipo))}</option>`
    ).join('')
    selector.value = seleccionado
    selector.disabled = false
  } catch {
    if (!selector.isConnected) return
    selector.innerHTML = '<option value="">Tipos no disponibles</option>'
    reintentar.hidden = false
  }
}

async function cambiarPaginaTodasAlertas(page) {
  const contenedor = document.getElementById('listado-todas-alertas')
  if (!contenedor) return
  limpiarConsultaTodasAlertas()
  const controller = new AbortController()
  CONSULTA_TODAS_ALERTAS = controller
  const { signal } = controller
  const { estado, nivel, tipo, fecha, comparacionFecha } = FILTROS_TODAS_ALERTAS
  const vigente = () => !signal.aborted && contenedor.isConnected
  contenedor.innerHTML = '<p role="status">Cargando alertas…</p>'
  try {
    const pagina = await cargarPaginaAlertas({
      soloActivas: false, estado, nivel, tipo, fecha, comparacionFecha: fecha ? comparacionFecha : undefined, page
    }, { signal })
    if (!vigente()) return
    if (pagina.page > Math.max(1, pagina.total_pages)) {
      return cambiarPaginaTodasAlertas(Math.max(1, pagina.total_pages))
    }
    FILTROS_TODAS_ALERTAS.page = pagina.page
    const filas = generarAlertasTablaDashboard(pagina.data, false)
    contenedor.innerHTML = renderTablaDashboard(filas, { vista: 'alertas' }) +
      renderPaginacionAlertas(pagina, { unidad: 'alertas' })
    conectarPaginacionAlertas(contenedor, cambiarPaginaTodasAlertas)
  } catch (error) {
    if (!vigente()) return
    contenedor.innerHTML = `<p role="alert">No se pudieron cargar las alertas. ${textoHTML(error.message)}</p>
      <button class="btn-accion" type="button" ${accionHTML('cambiarPaginaTodasAlertas', page)}>Reintentar</button>`
  } finally {
    if (CONSULTA_TODAS_ALERTAS === controller) CONSULTA_TODAS_ALERTAS = null
  }
}
