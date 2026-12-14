const accionesVista = {
  abrirPanelSistemas: (event, boton, ...args) => abrirPanelSistemas(...args),
  actualizarUltimoCicloDashboard: (event, boton, ...args) => actualizarUltimoCicloDashboard(...args),
  cambiarPaginaTodasAlertas: (event, boton, ...args) => cambiarPaginaTodasAlertas(...args),
  cerrarModalInfoAreas: (event, boton, ...args) => cerrarModalInfoAreas(...args),
  cerrarModalInfoDashboard: (event, boton, ...args) => cerrarModalInfoDashboard(...args),
  cerrarModalInfoSistemas: (event, boton, ...args) => cerrarModalInfoSistemas(...args),
  cerrarModalInfoSubareas: (event, boton, ...args) => cerrarModalInfoSubareas(...args),
  cerrarPanelSistemas: (event, boton, ...args) => cerrarPanelSistemas(...args),
  clickTreemap: (event, boton, ...args) => clickTreemap(...args),
  detalleDesdeSistemas: (event, boton, id, retorno) => renderDetalleInstrumento(id, { ...retorno, sistemas: [...SISTEMAS_SELECCIONADOS] }),
  filtrarDashboardPorNivel: (event, boton, ...args) => filtrarDashboardPorNivel(...args),
  filtrarDashboardPorSubarea: (event, boton) => filtrarDashboardPorSubarea(boton),
  limpiarFiltroDashboard: (event, boton, ...args) => limpiarFiltroDashboard(...args),
  limpiarSeleccion: (event, boton, ...args) => limpiarSeleccion(...args),
  mostrarInfoAlerta: (event, boton, tipo) => mostrarInfoAlerta(event, tipo),
  mostrarInfoAreas: (event) => mostrarInfoAreas(event),
  mostrarInfoSistemas: (event) => mostrarInfoSistemas(event),
  mostrarInfoSubareas: (event) => mostrarInfoSubareas(event),
  mostrarVista: (event, boton, ...args) => mostrarVista(...args),
  renderAreas: (event, boton, ...args) => renderAreas(...args),
  renderDashboard: (event, boton, ...args) => renderDashboard(...args),
  renderDetalleInstrumento: (event, boton, ...args) => renderDetalleInstrumento(...args),
  renderSistemas: (event, boton, ...args) => renderSistemas(...args),
  renderSubareas: (event, boton, ...args) => renderSubareas(...args),
  seleccionarDropdownFiltro: (event, boton, ...args) => seleccionarDropdownFiltro(...args),
  seleccionarTodo: (event, boton, ...args) => seleccionarTodo(...args),
  toggleDropdownFiltro: (event, boton, ...args) => toggleDropdownFiltro(...args),
  toggleSistema: (event, boton, area, subarea, sistema) => toggleSistema(area, subarea, sistema, boton),
  volverDesdeDetalle: (event, boton, ...args) => volverDesdeDetalle(...args),
  volverTreemapSistemas: (event, boton, ...args) => volverTreemapSistemas(...args),
  volverTreemapSubareas: (event, boton, ...args) => volverTreemapSubareas(...args),
}

document.addEventListener('click', event => {
  const boton = event.target.closest?.('[data-accion]')
  if (!boton || !Object.hasOwn(accionesVista, boton.dataset.accion)) return

  const argumentos = JSON.parse(boton.dataset.argumentos ?? '[]')
  accionesVista[boton.dataset.accion](event, boton, ...argumentos)
})

let DATOS_APP = null
let VERSION_VISTA = 0
const CLAVE_VISTA_ACTUAL = 'cnn-vista-actual'

function guardarVistaActual(ubicacion) {
  try {
    sessionStorage.setItem(CLAVE_VISTA_ACTUAL, JSON.stringify(ubicacion))
  } catch {
    // La navegación también funciona si el almacenamiento está deshabilitado.
  }
}

function leerVistaActual() {
  try {
    return JSON.parse(sessionStorage.getItem(CLAVE_VISTA_ACTUAL))
  } catch {
    return null
  }
}

async function iniciarApp() {
  const app = document.getElementById('app')
  app.innerHTML = '<p class="sin-datos" role="status">Cargando catálogo desde el servidor…</p>'

  try {
    DATOS_APP = await cargarDatosBase()

    if (!app.dataset.menuConfigurado) {
      configurarEventosMenu()
      app.dataset.menuConfigurado = 'true'
    }

    return abrirVista(leerVistaActual())

  } catch (error) {
    console.error(error)

    mostrarErrorVista(error, iniciarApp)
  }
}

function configurarEventosMenu() {
  document.querySelectorAll('[data-view]').forEach((boton) => {
    boton.addEventListener('click', () => {
      mostrarVista(boton.dataset.view)
    })
  })
}

function actualizarNavbar(vista, instrumento = null, ubicacion = { tipo: vista }) {
  VERSION_VISTA++
  guardarVistaActual(ubicacion)
  limpiarGraficoHistorico()
  if (typeof DETECCION_ALERTA !== 'undefined') DETECCION_ALERTA.limpiar()
  limpiarHistorialAlertas()
  limpiarConsultaTodasAlertas()
  ASISTENTE.cambiarVista(vista, instrumento)
  document.querySelectorAll('.nav button').forEach((boton) => {
    boton.classList.remove('activo')

    if (boton.dataset.view === vista) {
      boton.classList.add('activo')
      boton.setAttribute('aria-current', 'page')
    } else {
      boton.removeAttribute('aria-current')
    }
  })
}

function mostrarVista(vista) {
  window.scrollTo(0, 0)
  return abrirVista({ tipo: vista })
}

function abrirVista(ubicacion) {
  if (!DATOS_APP) return
  const { tipo, area, subarea, sistemas, identificador, retorno } = ubicacion ?? {}
  switch (tipo) {
    case 'areas':
      return renderAreas()
    case 'subareas':
      return obtenerArea(area) ? renderSubareas(area) : renderAreas()
    case 'sistemas':
      return obtenerArea(area) && typeof subarea === 'string'
        ? renderSistemas(area, subarea, Array.isArray(sistemas) ? sistemas : [])
        : renderAreas()
    case 'treemap':
      return renderTreemap(ubicacion)
    case 'alertas':
      return renderTodasLasAlertas()
    case 'detalle': {
      const id = Number(identificador)
      if (['string', 'number'].includes(typeof identificador) && Number.isSafeInteger(id) && id > 0) {
        return renderDetalleInstrumento(id, retorno)
      }
      break
    }
  }
  return renderDashboard()
}

document.addEventListener('DOMContentLoaded', () => {
  const barra = document.querySelector('.topbar')
  const actualizarAltura = () => {
    document.documentElement.style.setProperty('--topbar-altura', `${barra.offsetHeight}px`)
  }
  actualizarAltura()
  new ResizeObserver(actualizarAltura).observe(barra)
  iniciarApp()
})
