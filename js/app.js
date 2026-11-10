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
