let FILTRO_NIVEL_DASHBOARD = ''
let FILTRO_SUBAREA_DASHBOARD = null

let PAGINA_ALERTAS_DASHBOARD = null
let ESTADO_ULTIMO_CICLO = { estado: 'cargando' }
let CONSULTA_ULTIMO_CICLO = 0

function renderPanelUltimoCiclo() {
  const { estado, datos, error } = ESTADO_ULTIMO_CICLO
  let contenido = '<p role="status">Consultando actualización…</p>'
  if (estado === 'error') {
    contenido = `<p role="alert">${textoHTML(error)}</p>
      <button class="btn-accion" data-accion="actualizarUltimoCicloDashboard">Reintentar</button>`
  } else if (estado === 'listo') {
    const ciclo = datos.ultimo_ciclo_exitoso
    contenido = ciclo === null ? '<p>Aún no hay una actualización registrada</p>' : `
      <time class="dashboard-actualizacion-fecha" datetime="${textoHTML(ciclo.fin)}">${textoHTML(formatearFechaAlerta(ciclo.fin))}</time>
      <p>Instrumentos evaluados: ${textoHTML(ciclo.instrumentos_evaluados)}</p>`
  }
  return `<h3 id="dashboard-actualizacion-titulo">Última actualización</h3>${contenido}`
}

async function actualizarUltimoCicloDashboard() {
  const consulta = ++CONSULTA_ULTIMO_CICLO
  ESTADO_ULTIMO_CICLO = { estado: 'cargando' }
  const pintar = () => {
    const panel = document.getElementById('ultimo-ciclo-dashboard')
    if (panel) panel.innerHTML = renderPanelUltimoCiclo()
  }
  pintar()
  try {
    const datos = await cargarUltimoCicloExitoso()
    if (consulta !== CONSULTA_ULTIMO_CICLO) return
    ESTADO_ULTIMO_CICLO = { estado: 'listo', datos }
  } catch (error) {
    if (consulta !== CONSULTA_ULTIMO_CICLO) return
    ESTADO_ULTIMO_CICLO = { estado: 'error', error: error.message }
  }
  pintar()
}

async function renderDashboard() {
  actualizarNavbar('dashboard')
  const version = VERSION_VISTA
  document.getElementById('app').innerHTML = '<p class="sin-datos" role="status">Cargando alertas y estadísticas…</p>'
  actualizarUltimoCicloDashboard()
  try {
    const { datos, pagina } = await cargarDatosDashboard()
    if (version !== VERSION_VISTA) return
    DATOS_APP.datosInstrumentos = datos
    PAGINA_ALERTAS_DASHBOARD = pagina
    FILTRO_NIVEL_DASHBOARD = ''
    FILTRO_SUBAREA_DASHBOARD = null
    renderDashboardAlertas()
  } catch (error) {
    if (version === VERSION_VISTA) mostrarErrorVista(error, renderDashboard)
  }
}

async function cambiarPaginaAlertasDashboard(page) {
  const version = VERSION_VISTA
  const panel = document.getElementById('listado-alertas-dashboard')
  if (!panel) return
  panel.innerHTML = '<p role="status">Cargando página de alertas…</p>'
  try {
    const pagina = await cargarPaginaAlertas({ page, soloOperativas: true })
    if (version !== VERSION_VISTA || !panel.isConnected) return
    PAGINA_ALERTAS_DASHBOARD = pagina
    renderDashboardAlertas()
  } catch (error) {
    if (version !== VERSION_VISTA || !panel.isConnected) return
    panel.innerHTML = `<p role="alert">${textoHTML(error.message)}</p><button id="reintentar-pagina" class="btn-accion">Reintentar</button>`
    document.getElementById('reintentar-pagina').onclick = () => cambiarPaginaAlertasDashboard(page)
  }
}

function renderPaginacionAlertas({ page = 1, total_pages = 0, total = 0 } = {},
  { unidad = 'alertas activas', etiqueta = 'Páginas de alertas' } = {}) {
  return `<nav class="paginacion-alertas" aria-label="${etiqueta}">
    <button class="btn-accion" type="button" data-pagina="${page - 1}" ${page <= 1 ? 'disabled' : ''}>Anterior</button>
    <span>Página ${total_pages ? page : 0} de ${total_pages} · ${total} ${unidad}</span>
    <button class="btn-accion" type="button" data-pagina="${page + 1}" ${page >= total_pages ? 'disabled' : ''}>Siguiente</button>
    ${total_pages > 1 ? `<form class="paginacion-salto">
      <label>Ir a la página
        <input name="pagina" type="number" inputmode="numeric" min="1" max="${total_pages}" step="1" value="${page}" required>
      </label>
      <button class="btn-accion" type="submit">Ir</button>
    </form>` : ''}
  </nav>`
}

function conectarPaginacionAlertas(contenedor, cambiarPagina) {
  if (!contenedor) return
  contenedor.onclick = event => {
    const boton = event.target.closest('button[data-pagina]')
    if (boton && !boton.disabled) return cambiarPagina(Number(boton.dataset.pagina))
  }
  contenedor.onsubmit = event => {
    if (!event.target.matches('.paginacion-salto')) return
    event.preventDefault()
    const campo = event.target.elements.pagina
    const pagina = campo.valueAsNumber
    if (!campo.reportValidity() || pagina === Number(campo.defaultValue)) return
    return cambiarPagina(pagina)
  }
}

function paginarResultados(datos, page = 1) {
  const limite = 50
  const desde = (page - 1) * limite
  return { page, total_pages: Math.ceil(datos.length / limite), total: datos.length, data: datos.slice(desde, desde + limite) }
}

function renderDashboardAlertas(paginaFiltrada = 1) {
  actualizarNavbar('dashboard')

  const app = document.getElementById('app')

  const datos = DATOS_APP.datosInstrumentos || {}
  const estadisticas = datos.estadisticas || {}
  const alertas = (datos.alertas || []).filter(
    alerta => alerta.Alarma_Activa === true && esAlertaOperativa(alerta)
  )

  const gruposSubarea = agruparAlertasPorSubareaDashboard(alertas)
  const subareaSeleccionada = gruposSubarea.get(FILTRO_SUBAREA_DASHBOARD)
  const resumenSubarea = subareaSeleccionada
    ? resumirAlertasSubareaDashboard(subareaSeleccionada, DATOS_APP.analisis?.instrumentos_por_subarea)
    : null
  const sensores = resumenSubarea?.sensores ?? estadisticas.sensores
  const sistemaMasAlertas = resumenSubarea?.sistemaMasAlertas ?? estadisticas.sistema_mas_alertas
  const conteosPlanta = {
    critico: estadisticas.cantidad_alertas.criticas,
    emergencia: estadisticas.cantidad_alertas.emergencias
  }
  const alertasPorSubarea = subareaSeleccionada?.alertas ?? alertas
  const hayFiltros = Boolean(FILTRO_NIVEL_DASHBOARD || subareaSeleccionada)
  const alertasFiltradas = hayFiltros
    ? generarAlertasTablaDashboard(alertasPorSubarea.filter(alerta =>
        normalizarTexto(alerta.Nivel_Alerta).includes(FILTRO_NIVEL_DASHBOARD)
      ))
    : generarAlertasTablaDashboard((PAGINA_ALERTAS_DASHBOARD?.data || []).filter(esAlertaOperativa), false)
  const paginacion = hayFiltros
    ? paginarResultados(alertasFiltradas, paginaFiltrada)
    : PAGINA_ALERTAS_DASHBOARD ?? undefined

  app.innerHTML = `
    <section class="dashboard-view">

      <div class="dashboard-top-row">
        <span class="estado-linea">
          ● API conectada
        </span>
      </div>

      <div class="dashboard-header">
        <div class="dashboard-intro">
          <div class="dashboard-title-row">
            <h2>Estado Operacional de Planta</h2>
            <button
              class="info-button-dashboard"
              ${accionHTML('mostrarInfoAlerta', 'GENERAL')}
              aria-label="Información general sobre las alertas"
            >
              ?
            </button>
          </div>
          <p>Alertas críticas y de emergencia activas.</p>
        </div>

        <div class="dashboard-controles">
          <article class="dashboard-actualizacion" aria-labelledby="dashboard-actualizacion-titulo">
            <span class="dashboard-actualizacion-icono">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3 2" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </span>
            <div id="ultimo-ciclo-dashboard" aria-live="polite">${renderPanelUltimoCiclo()}</div>
          </article>
          <button class="btn-accion" data-accion="renderDashboard">Actualizar datos</button>
        </div>
      </div>

      <div class="dashboard-top-cards">

        ${renderKpiCard(
          'CRITICO',
          'Alertas en crítico',
          conteosPlanta.critico,
          'critico-card'
        )}

        ${renderKpiCard(
          'EMERGENCIA',
          'Alertas en emergencia',
          conteosPlanta.emergencia,
          'emergencia-card'
        )}

        <aside class="dashboard-card acceso-todas-alertas" aria-labelledby="acceso-todas-alertas-titulo">
          <div>
            <h3 id="acceso-todas-alertas-titulo">Todas las alertas</h3>
            <p>Activas y desactivadas de todos los niveles.</p>
          </div>
          <button type="button" class="btn-accion" ${accionHTML('mostrarVista', 'alertas')}>Ver todas las alertas</button>
        </aside>

      </div>

      <div class="dashboard-main-grid">

        <article class="dashboard-card panel-card-dashboard">

          <div class="panel-title-dashboard">

            <h3>
              Alertas de la planta
            </h3>

            <button
              class="info-button-dashboard info-button-panel"
              ${accionHTML('mostrarInfoAlerta', 'TIPOS_ALERTA')}
              aria-label="Información sobre los tipos de alerta"
            >
              ?
            </button>

            ${
              FILTRO_NIVEL_DASHBOARD
                ? `
                  <button
                    class="chip-filtro-dashboard"
                    ${accionHTML('limpiarFiltroDashboard', 'nivel')}
                  >
                    Filtro: ${FILTRO_NIVEL_DASHBOARD} ×
                  </button>
                `
                : ''
            }

            ${subareaSeleccionada ? `
              <button class="chip-filtro-dashboard" ${accionHTML('limpiarFiltroDashboard', 'subarea')}
                aria-label="Quitar filtro de subárea: ${textoHTML(subareaSeleccionada.etiqueta)}">
                Subárea: ${textoHTML(subareaSeleccionada.etiqueta)} ×
              </button>` : ''}

          </div>

          <div id="listado-alertas-dashboard">
            ${renderTablaDashboard(hayFiltros ? paginacion.data : alertasFiltradas)}
            ${renderPaginacionAlertas(paginacion)}
          </div>

        </article>

        <article class="dashboard-card panel-card-dashboard">

          <h3>
            Fallas por subárea
          </h3>

          <p class="ayuda-subareas-dashboard">Selecciona una subárea para filtrar las alertas.</p>
          ${renderFallasPorSubareaDashboard(gruposSubarea)}

        </article>

      </div>

      <div class="dashboard-bottom-grid">

        ${subareaSeleccionada ? `
          <p class="dashboard-resumen-subarea">
            <strong>Resumen de subárea</strong> · ${textoHTML(subareaSeleccionada.etiqueta)}
          </p>` : ''}

        <article
          class="dashboard-card estadistica-card-dashboard sensores-card"
        >

          <h3>
            Instrumentos con alertas críticas o de emergencia
          </h3>

          ${renderIndicadorSensores(sensores)}

        </article>

        <article
          class="dashboard-card estadistica-card-dashboard sistema-destacado"
        >

          <h3>
            Sistema con más alertas
          </h3>

          <div class="sistema-alerta-box">

            <div class="icono-sistema">
              !
            </div>

            <div>

              <strong>
                ${textoHTML(sistemaMasAlertas.sistema || 'Sin alertas')}
              </strong>

              <p>${sistemaMasAlertas.cantidad_alertas ?? 0} ${sistemaMasAlertas.cantidad_alertas === 1 ? 'alerta activa' : 'alertas activas'}</p>

            </div>

          </div>

          <span class="etiqueta-sistema">
            Mayor concentración de eventos
          </span>

        </article>

        <article
          class="dashboard-card estadistica-card-dashboard"
        >

          <h3>
            Distribución de alertas
          </h3>

          ${renderGraficoAlertas(resumenSubarea?.conteos ?? conteosPlanta)}

        </article>

      </div>

    </section>
  `
  conectarPaginacionAlertas(document.getElementById('listado-alertas-dashboard'),
    hayFiltros ? renderDashboardAlertas : cambiarPaginaAlertasDashboard)
}


function renderKpiCard(nivel, label, valor, clase) {
  const activa =
    FILTRO_NIVEL_DASHBOARD === nivel
      ? 'activa'
      : ''

  return `
    <article
      class="dashboard-card kpi-card-dashboard ${clase} ${activa}"
      ${accionHTML('filtrarDashboardPorNivel', nivel)}
    >

      <p>${label}</p>
      <h2 class="${valor === 0 ? 'cero' : ''}">
        ${valor}
      </h2>
      <button
        class="info-button-dashboard"
        ${accionHTML('mostrarInfoAlerta', nivel)}
        aria-label="Información sobre ${label}"
      >
        ?
      </button>

    </article>
  `
}


/* =========================================================
   TIPOS DE ALERTA
   ========================================================= */

function renderTiposAlertaInfo() {
  return `
    <div class="info-tipos-alerta">

      <div class="info-alerta-subtitulo">

        <h4>
          ¿Qué son los tipos de alerta?
        </h4>

        <p>
          Los tipos de alerta identifican el comportamiento anómalo
          detectado durante el análisis de la señal.
        </p>

      </div>

      <div class="info-tipos-lista">

        <div class="info-tipo-item">

          <strong>
            Señal congelada
          </strong>

          <span>
            La señal, que normalmente varía, dejó de moverse: en los últimos 20
            minutos queda prácticamente fija en un mismo valor, aunque en la
            referencia histórica de 4 días sí presentaba variaciones. Si se
            mantiene así durante 10 ciclos (unos 100 minutos), la alerta pasa a
            nivel crítico.
          </span>

        </div>

        <div class="info-tipo-item">

          <strong>
            Media congelada
          </strong>

          <span>
            La señal permanece fija en un mismo valor distinto de cero, sin
            ninguna variación, tanto en la referencia histórica de 4 días como en
            los últimos 20 minutos. Es la misma situación que «Todos cero», pero
            aquí el valor congelado es un número distinto de cero.
          </span>

        </div>

        <div class="info-tipo-item">

          <strong>
            Todos cero
          </strong>

          <span>
            La señal permanece fija en valor cero, sin ninguna variación, tanto en
            la referencia histórica de 4 días como en los últimos 20 minutos, por
            lo que no aporta información sobre el comportamiento del instrumento.
            Es la misma situación que «Media congelada», pero aquí el valor
            congelado es cero.
          </span>

        </div>

        <div class="info-tipo-item">

          <strong>
            Cambio brusco
          </strong>

          <span>
            Se detecta una variación repentina y significativa en el valor de
            la señal respecto de su comportamiento reciente.
          </span>

        </div>

        <div class="info-tipo-item">

          <strong>
            Oscilación
          </strong>

          <span>
            La señal presenta variaciones repetitivas o inestables durante el
            período analizado.
          </span>

        </div>

        <div class="info-tipo-item">

          <strong>
            Recuperada
          </strong>

          <span>
            La señal vuelve a presentar variaciones después de haber estado fija
            (en cero o en un valor constante) durante la referencia histórica. Es
            un aviso informativo de recuperación.
          </span>

        </div>

      </div>

    </div>
  `
}


/* =========================================================
   INFORMACIÓN DE ALERTAS
   ========================================================= */

function mostrarInfoAlerta(event, nivel) {
  if (event) {
    event.stopPropagation()
  }

  const informacion = {

    GENERAL: {
      titulo: 'Guía de alertas',

      contenido: `

        <div class="info-alerta-subtitulo">

          <h4>
            Niveles de alerta
          </h4>

          <p class="info-alerta-introduccion">
            Los niveles de alerta representan la
            <strong>
              severidad operacional de las anomalías detectadas
            </strong>
            y permiten establecer la prioridad con la que deben ser revisadas.
          </p>

        </div>

        <div class="info-niveles-resumen">

          <div class="info-nivel-item preventivo">

            <strong>
              Preventivo
            </strong>

            <span>
              Consultar en Todas las alertas. Las reglas de escalamiento están en desarrollo.
            </span>

          </div>

          <div class="info-nivel-item critico">

            <strong>
              Crítico
            </strong>

            <span>
              Realizar una revisión prioritaria.
            </span>

          </div>

          <div class="info-nivel-item emergencia">

            <strong>
              Emergencia
            </strong>

            <span>
              Evaluar inmediatamente la condición detectada.
            </span>

          </div>

        </div>

        <div class="info-separador"></div>

        ${renderTiposAlertaInfo()}

        <div class="info-alerta-nota">

          <strong>
            Importante:
          </strong>

          El nivel representa la severidad de la anomalía, mientras que el
          tipo de alerta describe el comportamiento detectado en la señal.
          Estos indicadores apoyan el monitoreo y no constituyen por sí solos
          un diagnóstico de falla del activo o instrumento.

        </div>
      `
    },


    TIPOS_ALERTA: {
      titulo: 'Tipos de alerta',

      contenido: `

        ${renderTiposAlertaInfo()}

        <div class="info-alerta-nota">

          <strong>
            Importante:
          </strong>

          El tipo de alerta describe el comportamiento detectado en la señal
          y no constituye por sí solo un diagnóstico de falla del activo o
          instrumento.

        </div>
      `
    },


    PREVENTIVO: {
      titulo: 'Alerta preventiva',

      contenido: `
        <div class="info-alerta-seccion">

          <h4>
            ¿Qué significa?
          </h4>

          <p>
            Se detectó un comportamiento anómalo que requiere
            seguimiento, pero que actualmente no representa una
            amenaza para la operación.
          </p>

        </div>

        <div class="info-alerta-seccion">

          <h4>
            Acción recomendada
          </h4>

          <p>
            Observar la evolución de la señal y realizar una
            revisión preventiva si el comportamiento persiste.
          </p>

        </div>

        <div
          class="
            info-alerta-prioridad
            prioridad-preventivo
          "
        >
          Prioridad: Seguimiento
        </div>
      `
    },


    CRITICO: {
      titulo: 'Alerta crítica',

      contenido: `
        <div class="info-alerta-seccion">

          <h4>
            ¿Qué significa?
          </h4>

          <p>
            Se detectó una anomalía que puede comprometer la
            confiabilidad de la medición o indicar un comportamiento
            potencialmente perjudicial para el instrumento o activo
            asociado.
          </p>

        </div>

        <div class="info-alerta-seccion">

          <h4>
            Acción recomendada
          </h4>

          <p>
            Revisar prioritariamente la condición del instrumento
            y validar el comportamiento de la señal.
          </p>

        </div>

        <div
          class="
            info-alerta-prioridad
            prioridad-critico
          "
        >
          Prioridad: Alta
        </div>
      `
    },


    EMERGENCIA: {
      titulo: 'Alerta de emergencia',

      contenido: `
        <div class="info-alerta-seccion">

          <h4>
            ¿Qué significa?
          </h4>

          <p>
            Se detectó una condición de alta severidad que puede
            estar asociada a una eventual detención del activo o
            a un desgaste significativo.
          </p>

        </div>

        <div class="info-alerta-seccion">

          <h4>
            Acción recomendada
          </h4>

          <p>
            Evaluar inmediatamente la condición del instrumento
            y del activo asociado para determinar si es necesaria
            una intervención.
          </p>

        </div>

        <div
          class="
            info-alerta-prioridad
            prioridad-emergencia
          "
        >
          Prioridad: Inmediata
        </div>
      `
    }

  }

  const info = informacion[nivel]

  if (!info) {
    return
  }

  abrirModalInfoDashboard(
    info.titulo,
    info.contenido
  )
}


function abrirModalInfoDashboard(titulo, contenido) {
  cerrarModalInfoDashboard()

  const modal = document.createElement('div')

  modal.id = 'modal-info-dashboard'
  modal.className = 'modal-info-dashboard'

  modal.innerHTML = `
    <div
      class="modal-info-dashboard-overlay"
      data-accion="cerrarModalInfoDashboard"
    ></div>

    <div
      class="modal-info-dashboard-content"
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-modal-info-dashboard"
    >

      <div class="modal-info-dashboard-header">

        <h3 id="titulo-modal-info-dashboard">
          ${titulo}
        </h3>

        <button
          class="modal-info-dashboard-close"
          data-accion="cerrarModalInfoDashboard"
          aria-label="Cerrar ventana de información"
        >
          ×
        </button>

      </div>

      <div class="modal-info-dashboard-body">
        ${contenido}
      </div>

    </div>
  `

  document.body.appendChild(modal)

  document.body.style.overflow = 'hidden'
}


function cerrarModalInfoDashboard() {
  const modal =
    document.getElementById(
      'modal-info-dashboard'
    )

  if (modal) {
    modal.remove()
  }

  document.body.style.overflow = ''
}


function filtrarDashboardPorNivel(nivel) {
  FILTRO_NIVEL_DASHBOARD =
    FILTRO_NIVEL_DASHBOARD === nivel
      ? ''
      : nivel

  renderDashboardAlertas()
}


function filtrarDashboardPorSubarea(boton) {
  const clave = boton.dataset.subarea
  const desplazamiento = boton.closest('.lista-subareas-dashboard').scrollTop
  FILTRO_SUBAREA_DASHBOARD = FILTRO_SUBAREA_DASHBOARD === clave ? null : clave
  renderDashboardAlertas()
  const actualizado = document.getElementById(boton.id)
  actualizado.closest('.lista-subareas-dashboard').scrollTop = desplazamiento
  actualizado.focus({ preventScroll: true })
}


function limpiarFiltroDashboard(filtro) {
  if (filtro === 'subarea') FILTRO_SUBAREA_DASHBOARD = null
  else FILTRO_NIVEL_DASHBOARD = ''

  renderDashboardAlertas()
}


function resumirAlertasSubareaDashboard(grupo, catalogo) {
  const registro = Array.isArray(catalogo)
    ? catalogo.find(item => claveSubareaDashboard(item.Area, item.Subarea) === grupo.clave)
    : null
  const cantidad = registro?.cantidad_instrumentos
  const total = Number.isInteger(cantidad) && cantidad >= 0 ? cantidad : null
  const instrumentos = new Set()
  const porSistema = new Map()
  const conteos = { critico: 0, emergencia: 0 }

  for (const alerta of grupo.alertas) {
    const identificador = String(alerta.Identificador ?? '').trim()
    if (identificador) instrumentos.add(identificador)
    if (normalizarTexto(alerta.Nivel_Alerta) === 'CRITICO') conteos.critico++
    else conteos.emergencia++
    const sistema = String(alerta.Sistema ?? '').trim()
    if (sistema) porSistema.set(sistema, (porSistema.get(sistema) ?? 0) + 1)
  }
  const [sistema, cantidadAlertas = 0] = [...porSistema].sort(([nombreA, a], [nombreB, b]) =>
    b - a || nombreA.localeCompare(nombreB, 'es')
  )[0] ?? []
  return {
    sensores: {
      total,
      con_fallas: instrumentos.size,
      porcentaje_con_fallas: total > 0 && instrumentos.size <= total
        ? Math.round(instrumentos.size * 10000 / total) / 100
        : null
    },
    sistemaMasAlertas: { sistema: sistema ?? 'Sin sistema registrado', cantidad_alertas: cantidadAlertas },
    conteos
  }
}


function generarAlertasTablaDashboard(alertas, ordenar = true) {
  const filas = alertas.map(alerta => ({
    id: alerta.Identificador,
    sensor: alerta.Nombre_TAG || 'Sin TAG disponible',
    descripcion: alerta.Descripcion || 'Sin descripción disponible',
    equipo: alerta.Sistema || 'Sin equipo',
    tipo: formatearTexto(alerta.Tipo_Alerta),
    nivel: formatearTexto(alerta.Nivel_Alerta),
    fecha: alerta.Fecha_Inicio_Alarma,
    activa: alerta.Alarma_Activa
  }))
  // La tabla paginada conserva el orden del backend; los filtros globales se ordenan por inicio.
  return ordenar ? filas.sort((a, b) => fechaAlerta(b.fecha) - fechaAlerta(a.fecha)) : filas
}


function renderTablaDashboard(alertas, { vista = 'dashboard' } = {}) {
  const mostrarEstado = vista === 'alertas'
  if (!alertas.length) {
    return `
      <div class="sin-datos">
        No hay alertas para el filtro seleccionado.
      </div>
    `
  }

  const filas = alertas
    .map(alerta => `
      <tr
        class="fila-clickable"
        tabindex="0"
        ${accionHTML('renderDetalleInstrumento', String(alerta.id), { tipo: String(vista) })}
      >

        <td>${formatearFechaDashboard(alerta.fecha)}</td>
        <td>${textoHTML(alerta.sensor)}</td>
        ${mostrarEstado ? `<td class="alerta-descripcion">${textoHTML(alerta.descripcion)}</td>` : ''}

        <td>
          <span
            class="
              chip-alerta
              ${claseNivelAlerta(alerta.nivel)}
            "
          >
            ${textoHTML(alerta.nivel)}
          </span>
        </td>

        <td>
          ${renderTipoAlerta(alerta.tipo)}
        </td>

        <td>
          ${textoHTML(alerta.equipo)}
        </td>
        ${mostrarEstado ? `<td>${alerta.activa ? 'Activa' : 'Desactivada'}</td>` : ''}

      </tr>
    `)
    .join('')

  return `
    <div class="dashboard-tabla-wrapper" role="region" aria-label="Tabla de alertas de la planta" tabindex="0">

      <table class="dashboard-tabla${mostrarEstado ? ' dashboard-tabla-con-estado' : ''}">

        <thead>

          <tr>

            <th scope="col">${mostrarEstado ? 'Fecha de inicio' : 'Fecha y hora'}</th>
            <th scope="col">Sensor</th>
            ${mostrarEstado ? '<th scope="col">Descripción</th>' : ''}
            <th scope="col">Nivel</th>
            <th scope="col">Tipo de alerta</th>
            <th scope="col">Equipo</th>
            ${mostrarEstado ? '<th scope="col">Estado</th>' : ''}

          </tr>

        </thead>

        <tbody>
          ${filas}
        </tbody>

      </table>

    </div>
  `
}


function claveSubareaDashboard(area, subarea) {
  return JSON.stringify([String(area ?? '').trim(), String(subarea ?? '').trim()])
}

function agruparAlertasPorSubareaDashboard(alertas) {
  const grupos = new Map()
  const nombres = new Map()
  for (const alerta of alertas) {
    const area = String(alerta.Area ?? '').trim()
    const subarea = String(alerta.Subarea ?? '').trim()
    const clave = claveSubareaDashboard(area, subarea)
    if (!grupos.has(clave)) {
      const nombre = subarea || 'Sin subárea'
      grupos.set(clave, { clave, nombre, area, alertas: [] })
      nombres.set(nombre, (nombres.get(nombre) ?? 0) + 1)
    }
    grupos.get(clave).alertas.push(alerta)
  }
  for (const grupo of grupos.values()) {
    grupo.etiqueta = nombres.get(grupo.nombre) > 1
      ? `${grupo.nombre} · ${grupo.area ? `Área ${grupo.area}` : 'Sin área'}`
      : grupo.nombre
  }
  return grupos
}


function renderFallasPorSubareaDashboard(grupos) {
  const entradas = [...grupos].sort((a, b) => b[1].alertas.length - a[1].alertas.length)

  if (!entradas.length) {
    return `
      <div class="sin-datos">
        No hay fallas por subárea.
      </div>
    `
  }

  const mayor = entradas[0][1].alertas.length

  return `
    <div class="lista-subareas-dashboard">

      ${
        entradas
          .map(
            ([clave, grupo], index) => {
              const cantidad = grupo.alertas.length
              const porcentaje =
                Math.round(
                  (cantidad / mayor) * 100
                )

              return `
                <button type="button" class="fila-subarea-dashboard" id="filtro-subarea-dashboard-${index}"
                  data-subarea="${textoHTML(clave)}" aria-pressed="${FILTRO_SUBAREA_DASHBOARD === clave}"
                  aria-controls="listado-alertas-dashboard" data-accion="filtrarDashboardPorSubarea">

                  <span>
                    ${textoHTML(grupo.etiqueta)}
                  </span>

                  <span class="barra-track-dashboard" aria-hidden="true">

                    <span
                      class="
                        barra-fill-dashboard
                        barra-${index % 5}
                      "
                      style="width:${porcentaje}%"
                    ></span>

                  </span>

                  <strong>
                    ${cantidad}
                  </strong>

                </button>
              `
            }
          )
          .join('')
      }

    </div>
  `
}


function normalizarTexto(valor) {
  return String(valor || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(
      /[\u0300-\u036f]/g,
      ''
    )
}


function formatearTexto(valor) {
  return String(valor || '')
    .trim()
    .replaceAll('_', ' ')
}

function etiquetaAlertaCongelada(tipo) {
  const normalizado = normalizarTexto(formatearTexto(tipo))
  if (normalizado === 'MEDIA CONGELADA') return 'Media congelada'
  if (normalizado === 'SENAL CONGELADA') return 'Señal congelada'
  return ''
}

function renderTipoAlerta(tipo) {
  const congelada = etiquetaAlertaCongelada(tipo)
  return congelada
    ? `<span class="chip-alerta tipo-alerta-congelada">${congelada}</span>`
    : textoHTML(formatearTexto(tipo) || '—')
}


function formatearFechaDashboard(fecha) {
  return formatearFechaAlerta(fecha)
}


function claseNivelAlerta(nivel) {
  const nivelNormalizado =
    normalizarTexto(nivel)

  if (
    nivelNormalizado.includes(
      'EMERGENCIA'
    )
  ) {
    return 'badge-emergencia'
  }

  if (
    nivelNormalizado.includes(
      'CRITICO'
    )
  ) {
    return 'badge-critico'
  }

  if (
    nivelNormalizado.includes(
      'PREVENTIVO'
    )
  ) {
    return 'badge-preventivo'
  }

  return 'badge-normal'
}


function renderGraficoAlertas(conteos) {
  const total = conteos.critico + conteos.emergencia

  if (total === 0) {
    return `
      <div class="sin-datos">
        Sin alertas críticas ni de emergencia activas
      </div>
    `
  }

  const pCritico = (conteos.critico / total) * 100

  return `
    <div class="grafico-alertas-box">

      <div
        class="grafico-torta"
        style="--porcion-critica: ${pCritico}%"
      >

        <div class="grafico-centro">
          ${total}
        </div>

      </div>

      <div class="leyenda-alertas">

        <div>

          <span
            class="color critico"
          ></span>

          Críticas

          <strong>
            ${conteos.critico}
          </strong>

        </div>

        <div>

          <span
            class="color emergencia"
          ></span>

          Emergencias

          <strong>
            ${conteos.emergencia}
          </strong>

        </div>

      </div>

    </div>
  `
}


function renderIndicadorSensores(sensores) {
  return `<div class="sensores-box sensores-box-compacto">
    <div><div class="ratio-sensores"><strong>${sensores.con_fallas}</strong><span>/ ${sensores.total ?? '—'}</span></div>
      <p>Instrumentos con alertas activas</p>
      ${sensores.total === null ? '<p>Total de la subárea no disponible en el catálogo.</p>' : ''}</div>
    ${sensores.porcentaje_con_fallas === null ? '' :
      `<div class="porcentaje-principal porcentaje-compacto">${sensores.porcentaje_con_fallas}%<span>del total</span></div>`}
  </div>`
}


document.addEventListener(
  'keydown',
  event => {
    if (event.target.matches?.('tr.fila-clickable') && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault()
      event.target.click()
    }
    if (event.key === 'Escape') {
      cerrarModalInfoDashboard()
    }
  }
)
