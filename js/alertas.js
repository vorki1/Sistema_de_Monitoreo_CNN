let ALERTAS_FILTRADAS_SISTEMA = []
let FILTRO_TIPO_ALERTA = ''
let FILTRO_NIVEL_ALERTA = ''

function renderInstrumentosSeleccionados(area, subarea) {
  const paneles = document.getElementById('tabla-alertas-sistema')
  if (!paneles) return
  const sistemas = [...SISTEMAS_SELECCIONADOS]
  guardarVistaActual({ tipo: 'sistemas', area, subarea, sistemas })
  if (!sistemas.length) {
    paneles.innerHTML = '<p class="sin-datos">Selecciona uno o más sistemas para visualizar sus alertas e instrumentos.</p>'
    return
  }
  paneles.innerHTML = `
    <section class="alertas-panel" aria-labelledby="titulo-alertas-sistemas">
      <h2 id="titulo-alertas-sistemas" class="titulo-panel-sistemas">Alertas críticas y de emergencia activas</h2>
      <div id="alertas-sistemas-activas"></div>
    </section>
    <section id="panel-instrumentos-sistemas" class="alertas-panel" aria-labelledby="titulo-instrumentos-sistemas">
      <div class="cabecera-instrumentos">
        <h2 id="titulo-instrumentos-sistemas" class="titulo-panel-sistemas">Instrumentos</h2>
        <div id="busqueda-instrumentos"></div>
      </div>
      <div id="listado-instrumentos-sistemas"></div>
    </section>`
  cargarAlertasSistemas(area, subarea)
  return cargarListadoInstrumentos(area, subarea, sistemas, paneles.querySelector('#panel-instrumentos-sistemas'))
}

async function cargarListadoInstrumentos(area, subarea, sistemas, panel) {
  const contenedor = panel.querySelector('#listado-instrumentos-sistemas')
  contenedor.innerHTML = '<p class="sin-datos" role="status">Cargando instrumentos…</p>'
  try {
    const grupos = await Promise.all(sistemas.map(sistema => cargarInstrumentosDeSistema(area, subarea, sistema)))
    if (!contenedor.isConnected) return
    const instrumentos = [...new Map(grupos.flat().map(item => [String(item.Identificador), item])).values()]
    panel.querySelector('#titulo-instrumentos-sistemas').textContent = `Instrumentos (${instrumentos.length})`
    panel.querySelector('#busqueda-instrumentos').innerHTML = `
      <label for="buscar-instrumento">Buscar instrumento</label>
      ${renderCampoBusqueda('buscar-instrumento', 'ID, TAG, descripción o sistema')}`
    contenedor.innerHTML = `
      <div class="tabla-wrapper"><table class="tabla-instrumentos">
        <thead><tr><th>ID</th><th>TAG</th><th>Sistema</th><th>Unidad</th><th>Descripción</th></tr></thead>
        <tbody id="filas-instrumentos"></tbody>
      </table></div><p id="instrumentos-vacios" class="sin-datos" role="status" hidden></p>
      <div id="paginacion-instrumentos"></div>`
    const buscar = panel.querySelector('#buscar-instrumento')
    const filas = contenedor.querySelector('#filas-instrumentos')
    const tabla = contenedor.querySelector('.tabla-wrapper')
    const vacio = contenedor.querySelector('#instrumentos-vacios')
    const navegacion = contenedor.querySelector('#paginacion-instrumentos')
    const pintar = (page = 1) => {
      const texto = normalizarFiltro(buscar.value)
      const filtrados = instrumentos.filter(item => normalizarFiltro(
        `${item.Identificador} ${item.Nombre_TAG} ${item.Descripcion} ${item.Sistema}`
      ).includes(texto))
      const pagina = paginarResultados(filtrados, page)
      filas.innerHTML = pagina.data.map(item => `
        <tr class="fila-clickable" tabindex="0" data-id="${textoHTML(item.Identificador)}">
          <td>${textoHTML(item.Identificador)}</td>
          <td>${textoHTML(item.Nombre_TAG)}</td>
          <td>${textoHTML(item.Sistema)}</td>
          <td>${textoHTML(item.Unidad_de_Ingenieria ?? '—')}</td>
          <td>${textoHTML(item.Descripcion)}</td>
        </tr>`).join('')
      tabla.scrollTop = 0
      vacio.hidden = filtrados.length > 0
      vacio.textContent = texto ? 'No se encontraron instrumentos con esa búsqueda.' : 'No hay instrumentos para esta selección.'
      navegacion.innerHTML = pagina.total_pages > 1
        ? renderPaginacionAlertas(pagina, { unidad: 'instrumentos', etiqueta: 'Páginas de instrumentos' })
        : ''
    }
    buscar.oninput = () => pintar()
    filas.onclick = event => {
      const fila = event.target.closest('tr[data-id]')
      if (fila) renderDetalleInstrumento(fila.dataset.id, { tipo: 'sistemas', area, subarea, sistemas })
    }
    conectarPaginacionAlertas(navegacion, pintar)
    pintar()
  } catch (error) {
    if (!contenedor.isConnected) return
    contenedor.innerHTML = `<div role="alert"><p>${textoHTML(error.message)}</p><button class="btn-accion">Reintentar</button></div>`
    contenedor.querySelector('button').onclick = () => cargarListadoInstrumentos(area, subarea, sistemas, panel)
  }
}

function renderCampoBusqueda(id, placeholder) {
  return `<div class="campo-busqueda">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="6" />
      <path d="m15.25 15.25 4 4" />
    </svg>
    <input id="${id}" type="search" placeholder="${placeholder}">
  </div>`
}

async function cargarAlertasSistemas(area, subarea) {
  const contenedor = document.getElementById('alertas-sistemas-activas')
  if (!contenedor) return
  contenedor.innerHTML = '<p role="status">Cargando alertas activas…</p>'
  try {
    const alertas = await cargarTablaAlertas({ soloOperativas: true })
    if (!contenedor.isConnected) return
    renderAlertasSeleccionadas(area, subarea, alertas)
  } catch (error) {
    if (!contenedor.isConnected) return
    contenedor.innerHTML = `<p role="alert">${textoHTML(error.message)}</p><button class="btn-accion">Reintentar alertas</button>`
    contenedor.querySelector('button').onclick = () => cargarAlertasSistemas(area, subarea)
  }
}

function renderAlertasSeleccionadas(area, subarea, alertas) {
  const contenedor = document.getElementById('alertas-sistemas-activas')
  if (!contenedor) return

  ALERTAS_FILTRADAS_SISTEMA = obtenerAlertasSeleccionadas(area, subarea, alertas)
  FILTRO_TIPO_ALERTA = ''
  FILTRO_NIVEL_ALERTA = ''

  contenedor.innerHTML = `
    <div>
      <div class="filtros-alertas filtros-alertas-dropdown">
        <fieldset class="filtro-busqueda">
          <legend><label for="filtro-sensor">Búsqueda general</label></legend>
          ${renderCampoBusqueda('filtro-sensor', 'Sensor, descripción, equipo o alerta')}
        </fieldset>

        <fieldset class="dropdown-filtro">
          <legend>Tipo alarma</legend>

          <button class="dropdown-filtro-btn" onclick="toggleDropdownFiltro('tipo')">
            <span id="texto-filtro-tipo">Todos</span>
            <span class="flecha-dropdown">▾</span>
          </button>

          <div class="dropdown-filtro-menu" id="dropdown-tipo">
            ${renderOpcionesDropdown('tipo', obtenerOpcionesUnicas(ALERTAS_FILTRADAS_SISTEMA, 'Tipo_Alerta'))}
          </div>
        </fieldset>

        <fieldset class="dropdown-filtro">
          <legend>Nivel</legend>

          <button class="dropdown-filtro-btn" onclick="toggleDropdownFiltro('nivel')">
            <span id="texto-filtro-nivel">Todos</span>
            <span class="flecha-dropdown">▾</span>
          </button>

          <div class="dropdown-filtro-menu" id="dropdown-nivel">
            ${renderOpcionesDropdownNivel(
              obtenerOpcionesUnicas(ALERTAS_FILTRADAS_SISTEMA, 'Nivel_Alerta')
            )}
          </div>
        </fieldset>
      </div>

      <div id="tabla-alertas-contenido"></div>
    </div>
  `
  contenedor.querySelector('#filtro-sensor').oninput = aplicarFiltrosAlertas
  aplicarFiltrosAlertas()
}

function renderOpcionesDropdown(tipoFiltro, opciones) {
  return `
    <button onclick="seleccionarDropdownFiltro('${tipoFiltro}', '')">
      Todos
    </button>

    ${opciones.map(valor => `
      <button onclick="seleccionarDropdownFiltro(${argumentoHTML(tipoFiltro)}, ${argumentoHTML(valor)})">
        ${textoHTML(formatearTextoFiltro(valor))}
      </button>
    `).join('')}
  `
}
function renderOpcionesDropdownNivel(opciones) {

  const ordenNiveles = [
    'CRITICO',
    'EMERGENCIA'
  ]

  const opcionesOrdenadas = ordenNiveles.filter(nivel =>
    opciones.some(opcion =>
      normalizarNivel(opcion) === nivel
    )
  )

  return `
    <button onclick="seleccionarDropdownFiltro('nivel', '')">
      Todos
    </button>

    ${opcionesOrdenadas.map(valor => `
      <button
        class="opcion-nivel-dropdown"
        onclick="seleccionarDropdownFiltro('nivel', '${valor}')"
      >
        <span class="circulo-nivel ${claseCirculoNivel(valor)}"></span>
        ${textoHTML(formatearTextoFiltro(valor))}
      </button>
    `).join('')}
  `
}
function normalizarNivel(nivel) {
  return String(nivel || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

function claseCirculoNivel(nivel) {

  const nivelNormalizado = normalizarNivel(nivel)

  if (nivelNormalizado.includes('PREVENTIVO')) {
    return 'circulo-preventivo'
  }

  if (nivelNormalizado.includes('CRITICO')) {
    return 'circulo-critico'
  }

  if (nivelNormalizado.includes('EMERGENCIA')) {
    return 'circulo-emergencia'
  }

  return ''
}
function toggleDropdownFiltro(tipoFiltro) {
  const menu = document.getElementById(`dropdown-${tipoFiltro}`)
  if (!menu) return

  document.querySelectorAll('.dropdown-filtro-menu').forEach(item => {
    if (item !== menu) item.classList.remove('abierto')
  })

  menu.classList.toggle('abierto')
}

function seleccionarDropdownFiltro(tipoFiltro, valor) {
  if (tipoFiltro === 'tipo') {
    FILTRO_TIPO_ALERTA = valor
    document.getElementById('texto-filtro-tipo').textContent =
      valor ? formatearTextoFiltro(valor) : 'Todos'
  }

  if (tipoFiltro === 'nivel') {
    FILTRO_NIVEL_ALERTA = valor
    document.getElementById('texto-filtro-nivel').textContent =
      valor ? formatearTextoFiltro(valor) : 'Todos'
  }

  document.getElementById(`dropdown-${tipoFiltro}`)?.classList.remove('abierto')
  aplicarFiltrosAlertas()
}

function obtenerAlertasSeleccionadas(area, subarea, alertas = DATOS_APP.datosInstrumentos.alertas) {

  return alertas.filter(alerta =>
    String(alerta.Area) === String(area) &&
    alerta.Subarea === subarea &&
    alerta.Alarma_Activa === true &&
    esAlertaOperativa(alerta) &&
    SISTEMAS_SELECCIONADOS.includes(alerta.Sistema)
  )
}

function aplicarFiltrosAlertas() {
  const texto = normalizarFiltro(document.getElementById('filtro-sensor').value)

  const alertasFiltradas = ALERTAS_FILTRADAS_SISTEMA.filter(alerta => {
    const textoBusqueda = normalizarFiltro(`
      ${alerta.Nombre_TAG || ''}
      ${alerta.Descripcion || ''}
      ${alerta.Sistema || ''}
      ${alerta.Tipo_Alerta || ''}
      ${formatearTexto(alerta.Tipo_Alerta)}
      ${alerta.Nivel_Alerta || ''}
    `)

    const textoOK = !texto || textoBusqueda.includes(texto)
    const tipoOK = !FILTRO_TIPO_ALERTA || alerta.Tipo_Alerta === FILTRO_TIPO_ALERTA
    const nivelOK = !FILTRO_NIVEL_ALERTA || alerta.Nivel_Alerta === FILTRO_NIVEL_ALERTA

    return textoOK && tipoOK && nivelOK
  })

  const contenedor = document.getElementById('tabla-alertas-contenido')
  const pintar = (page = 1) => {
    const pagina = paginarResultados(alertasFiltradas, page)
    contenedor.innerHTML = renderTablaAlertasSistema(pagina.data) + (pagina.total_pages > 1
      ? renderPaginacionAlertas(pagina, { etiqueta: 'Páginas de alertas de sistemas' })
      : '')
  }
  conectarPaginacionAlertas(contenedor, pintar)
  pintar()
}

function normalizarFiltro(valor) {
  return String(valor || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

function obtenerOpcionesUnicas(lista, campo) {
  return [...new Set(lista.map(item => item[campo]).filter(Boolean))]
}

function formatearTextoFiltro(valor) {
  return String(valor || '')
    .replaceAll('_', ' ')
}

function renderTablaAlertasSistema(alertas) {
  if (!SISTEMAS_SELECCIONADOS.length) {
    return `
      <div class="sin-datos">
        Selecciona uno o más sistemas para visualizar sus alertas.
      </div>
    `
  }

  if (!alertas.length) {
    return `
      <div class="sin-datos">
        No hay sensores con alertas para los filtros seleccionados.
      </div>
    `
  }

  const filas = alertas.map(alerta => `
    <tr class="fila-clickable" tabindex="0" onclick="renderDetalleInstrumento(${argumentoHTML(alerta.Identificador)}, { tipo: 'sistemas', area: ${argumentoHTML(alerta.Area)}, subarea: ${argumentoHTML(alerta.Subarea)}, sistemas: [...SISTEMAS_SELECCIONADOS] })">
      <td>${textoHTML(alerta.Nombre_TAG || '-')}</td>
      <td>
        <span class="chip-alerta ${claseNivelAlerta(alerta.Nivel_Alerta)}">
          ${textoHTML(alerta.Nivel_Alerta || '-')}
        </span>
      </td>
      <td>${renderTipoAlerta(alerta.Tipo_Alerta)}</td>
      <td class="col-desktop">${textoHTML(alerta.Descripcion || '-')}</td>
      <td class="col-desktop">${textoHTML(alerta.Sistema || '-')}</td>
      <td class="col-desktop">${formatearFechaDashboard(alerta.Fecha_Inicio_Alarma)}</td>
    </tr>
  `).join('')

  return `
    <div class="tabla-wrapper">
      <table class="tabla-instrumentos tabla-mobile-prioritaria">
        <thead>
          <tr>
            <th>Sensor</th>
            <th>Nivel</th>
            <th>Tipo alerta</th>
            <th class="col-desktop">Descripción</th>
            <th class="col-desktop">Equipo</th>
            <th class="col-desktop">Hora</th>
          </tr>
        </thead>
        <tbody>${filas}</tbody>
      </table>
    </div>
  `
}

function claseNivelAlerta(nivel) {
  const nivelNormalizado = String(nivel || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

  if (nivelNormalizado.includes('EMERGENCIA')) return 'badge-emergencia'
  if (nivelNormalizado.includes('CRITICO')) return 'badge-critico'
  if (nivelNormalizado.includes('PREVENTIVO')) return 'badge-preventivo'

  return 'badge-normal'
}

function formatearFechaDashboard(fecha) {
  return formatearFechaAlerta(fecha)
}
