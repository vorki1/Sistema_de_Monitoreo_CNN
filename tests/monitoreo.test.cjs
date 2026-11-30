const { test } = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')

const ok = datos => ({ ok: true, json: async () => datos })
const ciclo = { ultimo_ciclo_exitoso: {
  inicio: '2026-11-05T17:00:00Z', fin: '2026-11-05T17:00:25Z',
  duracion_segundos: 25, instrumentos_evaluados: 1100
}, espera_entre_ciclos_segundos: 300 }
const episodio = { id: 123, identificador: 8942, tipo_alerta: 'SENAL_CONGELADA',
  nivel_alerta: 'CRITICO', activa: false, fecha_inicio: '2026-11-04T12:00:00Z',
  fecha_ultima_actualizacion: '2026-11-04T13:00:00Z', fecha_fin: '2026-11-04T13:00:00Z',
  ciclos: 10, nombre_tag: null, descripcion: null }
const pagina = (data = [], extra = {}) => ({ identificador: 8942, estado: 'cerradas',
  total: data.length, page: 1, limit: 50, total_pages: data.length ? 1 : 0, data, ...extra })

test('el inicio recupera la vista de la pestaña y usa Dashboard si el estado es inválido', async () => {
  const app = { dataset: { menuConfigurado: 'true' } }
  const visitas = []
  let guardada = null
  const contexto = vm.createContext({
    document: { getElementById: () => app, addEventListener() {} },
    sessionStorage: { getItem: () => guardada },
    cargarDatosBase: async () => ({}),
    obtenerArea: area => area === '3200',
    renderDashboard: () => visitas.push('dashboard'),
    renderSistemas: (...args) => visitas.push(args),
    renderDetalleInstrumento: (id, retorno) => visitas.push([id, retorno.tipo])
  })
  vm.runInContext(readFileSync(join(__dirname, '../js/app.js'), 'utf8'), contexto)
  const iniciar = () => vm.runInContext('iniciarApp()', contexto)
  await iniciar()
  guardada = JSON.stringify({ tipo: 'sistemas', area: '3200', subarea: 'Chancado', sistemas: ['PP_02'] })
  await iniciar()
  guardada = JSON.stringify({ tipo: 'detalle', identificador: '8942', retorno: { tipo: 'treemap' } })
  await iniciar()
  guardada = 'estado ilegible'
  await iniciar()
  assert.deepEqual(JSON.parse(JSON.stringify(visitas)), [
    'dashboard', ['3200', 'Chancado', ['PP_02']], [8942, 'treemap'], 'dashboard'
  ])
})

// DOM mínimo para ejercitar los controladores reales y sus eventos sin dependencias.
function entorno(responder = () => ok(ciclo)) {
  const nodos = {}
  const llamadas = []
  const contexto = vm.createContext({ AbortController, setTimeout, clearTimeout, TypeError,
    ASISTENTE: { actualizarEtiqueta() {} },
    location: { hostname: 'localhost' },
    document: { addEventListener() {}, getElementById: id => nodos[id] || null },
    fetch: (url, opciones) => {
      llamadas.push({ url, opciones })
      return responder(new URL(url), opciones)
    }
  })
  for (const archivo of ['api', 'dashboard', 'detalle', 'todas-alertas']) {
    vm.runInContext(readFileSync(join(__dirname, `../js/${archivo}.js`), 'utf8'), contexto)
  }
  vm.runInContext(`let VERSION_VISTA = 0; let DATOS_APP = {};
    function actualizarNavbar() { VERSION_VISTA++; limpiarHistorialAlertas() }
    function claseNivelAlerta() { return 'badge-critico' }`, contexto)
  const ejecutar = codigo => vm.runInContext(codigo, contexto)
  const nodo = (id, extra = {}) => (nodos[id] = { innerHTML: '', isConnected: true, dataset: {}, ...extra })
  const ficha = (id = 8942) => {
    nodo('historial-alertas-instrumento', { dataset: { instrumento: String(id) } })
    nodo('estado-historial-alertas', { value: 'cerradas' })
    nodo('contenido-historial-alertas')
  }
  return { contexto, nodos, llamadas, ejecutar, nodo, ficha }
}

test('último ciclo null muestra ausencia de registros sin inferir fecha', async () => {
  const e = entorno(() => ok({ ultimo_ciclo_exitoso: null, espera_entre_ciclos_segundos: 300 }))
  e.nodo('ultimo-ciclo-dashboard')
  await e.ejecutar('actualizarUltimoCicloDashboard()')
  assert.ok(e.llamadas[0].url.endsWith('/matriz/ultimo-ciclo-exitoso'))
  assert.match(e.nodos['ultimo-ciclo-dashboard'].innerHTML, /Aún no hay una actualización registrada/)
  assert.doesNotMatch(e.nodos['ultimo-ciclo-dashboard'].innerHTML, /Duración|2026/)
})

test('un ciclo exitoso sin alertas usa fin en Chile y conserva los KPI del dashboard', async () => {
  const e = entorno()
  e.nodo('app')
  e.nodo('ultimo-ciclo-dashboard')
  e.ejecutar(`cargarDatosDashboard = async () => ({ datos: {alertas: [], estadisticas: {
    sensores: {total:1197, con_fallas:0, porcentaje_con_fallas:0},
    cantidad_alertas:{preventivas:0,criticas:0,emergencias:0},
    sistema_mas_alertas:{sistema:null,cantidad_alertas:0}
  }}, pagina:{data:[],page:1,total_pages:0,total:0} })`)
  await e.ejecutar('renderDashboard()')
  // El panel responde por separado: no se espera a él para mostrar los KPI.
  await new Promise(setImmediate)
  const html = e.nodos.app.innerHTML + e.nodos['ultimo-ciclo-dashboard'].innerHTML
  assert.match(html, /id="acceso-todas-alertas-titulo">Todas las alertas/)
  assert.match(html, /Ver todas las alertas/)
  assert.match(html, /Alertas en crítico/)
  assert.doesNotMatch(html, /Alertas en preventivo/)
  assert.match(e.nodos.app.innerHTML, /class="dashboard-controles"[\s\S]*class="dashboard-actualizacion"[\s\S]*id="ultimo-ciclo-dashboard"[\s\S]*Actualizar datos/)
  assert.match(html, /Última actualización/)
  assert.match(html, /Instrumentos evaluados: 1100/)
  assert.ok(html.includes(e.ejecutar(`formatearFechaAlerta('${ciclo.ultimo_ciclo_exitoso.fin}')`)))
  assert.doesNotMatch(html, /Aún no hay una actualización registrada|Último ciclo exitoso|Duración:|hora de Chile|25 segundos/)
  await e.ejecutar('renderDashboard()')
  await new Promise(setImmediate)
  assert.equal(e.llamadas.length, 2, 'cada apertura/actualización consulta el ciclo mediante GET')
})

test('error y reintento del ciclo son independientes del dashboard', async () => {
  let fallar = true
  const e = entorno(() => fallar ? { ok: false, status: 500, json: async () => ({ detail: 'Ciclo no disponible' }) } : ok(ciclo))
  e.nodo('app', { innerHTML: 'KPI existentes' })
  e.nodo('ultimo-ciclo-dashboard')
  const solicitud = e.ejecutar('actualizarUltimoCicloDashboard()')
  assert.match(e.nodos['ultimo-ciclo-dashboard'].innerHTML, /Consultando actualización/)
  await solicitud
  assert.match(e.nodos['ultimo-ciclo-dashboard'].innerHTML, /Ciclo no disponible/)
  assert.match(e.nodos['ultimo-ciclo-dashboard'].innerHTML, /Reintentar/)
  assert.equal(e.nodos.app.innerHTML, 'KPI existentes')
  fallar = false
  await e.ejecutar('actualizarUltimoCicloDashboard()')
  assert.match(e.nodos['ultimo-ciclo-dashboard'].innerHTML, /1100/)
  assert.equal(e.nodos.app.innerHTML, 'KPI existentes')
})

test('el filtro de subárea distingue áreas homónimas y se combina con el nivel', () => {
  const e = entorno()
  e.nodo('app')
  const lista = { scrollTop: 36 }
  const foco = []
  const boton = e.nodo('filtro-subarea-dashboard-0', {
    id: 'filtro-subarea-dashboard-0',
    dataset: { subarea: JSON.stringify(['4100', 'Bombeo']) },
    closest: () => lista,
    focus: opciones => foco.push(opciones.preventScroll)
  })
  e.contexto.botonSubarea = boton
  e.ejecutar(`
    const baseAlerta = { Alarma_Activa: true, Subarea: 'Bombeo', Area: '4100', Identificador: 123,
      id: 987, Fecha_Inicio_Alarma: '2026-11-04T12:00:00Z', Tipo_Alerta: 'SENAL_CONGELADA', Sistema: 'Equipo A' }
    const critica = { ...baseAlerta, Nombre_TAG: 'TAG-CRITICO', Nivel_Alerta: 'CRITICO' }
    const emergencia = { ...baseAlerta, Nombre_TAG: 'TAG-EMERGENCIA', Nivel_Alerta: 'EMERGENCIA' }
    const otraArea = { ...critica, Area: '4200', Nombre_TAG: 'TAG-OTRA-AREA', Sistema: 'Equipo B' }
    DATOS_APP.analisis = { instrumentos_por_subarea: [
      { Area: '4200', Subarea: 'Bombeo', cantidad_instrumentos: 40 },
      { Area: 4100, Subarea: 'Bombeo', cantidad_instrumentos: 8 }
    ] }
    DATOS_APP.datosInstrumentos = {
      alertas: [critica, emergencia, otraArea, { ...critica, Alarma_Activa: false, Nombre_TAG: 'TAG-CERRADO' },
        { ...baseAlerta, Nombre_TAG: 'TAG-PREVENTIVO', Nivel_Alerta: 'PREVENTIVO' }],
      estadisticas: {
        sensores: { total: 10, con_fallas: 3, porcentaje_con_fallas: 30 },
        cantidad_alertas: { preventivas: 0, criticas: 2, emergencias: 1 },
        sistema_mas_alertas: { cantidad_alertas: 0 }
      }
    }
    PAGINA_ALERTAS_DASHBOARD = { page: 2, total_pages: 3, total: 150, data: [otraArea] }
    filtrarDashboardPorSubarea(botonSubarea)
  `)
  const html = () => e.nodos.app.innerHTML
  const resumen = () => html().split('<div class="dashboard-bottom-grid">')[1]
  assert.match(html(), /Bombeo · Área 4100/)
  assert.match(html(), /Bombeo · Área 4200/)
  assert.match(html(), /id="filtro-subarea-dashboard-0"[\s\S]*?aria-pressed="true"/)
  assert.match(html(), /TAG-CRITICO/)
  assert.match(html(), /TAG-EMERGENCIA/)
  assert.doesNotMatch(html(), /TAG-OTRA-AREA|TAG-CERRADO|TAG-PREVENTIVO/)
  assert.deepEqual([...html().matchAll(/<th scope="col">([^<]+)<\/th>/g)].map(match => match[1]),
    ['Fecha y hora', 'Sensor', 'Nivel', 'Tipo de alerta', 'Equipo'])
  assert.match(html(), /<td>[^<]*04-11-2026[^<]*<\/td>[\s\S]*?TAG-CRITICO/)
  assert.doesNotMatch(html(), /<td>987<\/td>/)
  assert.match(html(), /Página 1 de 1 · 2 alertas activas/)
  assert.match(html(), /<button class="btn-accion"[^>]* disabled[^>]*>Anterior<\/button>/)
  assert.match(html(), /<button class="btn-accion"[^>]* disabled[^>]*>Siguiente<\/button>/)
  assert.doesNotMatch(html(), /Ir a la página/)
  assert.match(resumen(), /Resumen de subárea<\/strong> · Bombeo · Área 4100/)
  assert.match(resumen(), /ratio-sensores"><strong>1<\/strong><span>\/ 8<\/span>/)
  assert.match(resumen(), /12.5%/)
  assert.match(resumen(), /Equipo A[\s\S]*?2 alertas activas/)
  assert.match(resumen(), /Críticas\s*<strong>\s*1[\s\S]*?Emergencias\s*<strong>\s*1/)
  assert.match(html(), /Alertas en crítico<\/p>\s*<h2 class="">\s*2/)

  e.ejecutar("filtrarDashboardPorNivel('CRITICO')")
  assert.match(html(), /TAG-CRITICO/)
  assert.doesNotMatch(html(), /TAG-EMERGENCIA|TAG-PREVENTIVO|TAG-OTRA-AREA/)
  assert.match(resumen(), /Emergencias\s*<strong>\s*1/)
  e.ejecutar('filtrarDashboardPorSubarea(botonSubarea)')
  assert.match(html(), /TAG-OTRA-AREA/)
  assert.doesNotMatch(html(), /Subárea: Bombeo|TAG-EMERGENCIA|TAG-PREVENTIVO/)
  assert.match(html(), /Página 1 de 1 · 2 alertas activas/)
  assert.doesNotMatch(resumen(), /Resumen de subárea/)
  assert.match(resumen(), /ratio-sensores"><strong>3<\/strong><span>\/ 10<\/span>/)

  e.ejecutar("limpiarFiltroDashboard('nivel')")
  assert.match(html(), /Página 2 de 3/)
  assert.doesNotMatch(html(), /TAG-CRITICO|TAG-PREVENTIVO/)
  assert.deepEqual(foco, [true, true])
  assert.equal(lista.scrollTop, 36)
  assert.equal(e.llamadas.length, 0)
})

test('el cliente del ciclo rechaza contratos incompletos y no usa otros endpoints', async () => {
  const e = entorno(() => ok({ ultimo_ciclo_exitoso: { fin: 'ayer' }, espera_entre_ciclos_segundos: 300 }))
  await assert.rejects(e.ejecutar('cargarUltimoCicloExitoso()'), /formato inesperado/)
  assert.equal(e.llamadas.length, 1)
})

test('Todas las alertas conserva preventivas y combina filtros al cambiar de página', async () => {
  const preventiva = { ...episodio, tipo_alerta: 'MEDIA_CONGELADA', nivel_alerta: 'PREVENTIVO', nombre_tag: 'TAG-PREVENTIVO' }
  const criticaActiva = { ...episodio, activa: true, fecha_fin: null, nombre_tag: 'TAG-CRITICO' }
  const e = entorno(url => {
    if (url.pathname === '/alertas/tipos') return ok(['MEDIA_CONGELADA', 'SENAL_CONGELADA'])
    const page = Number(url.searchParams.get('page'))
    const filtrada = url.searchParams.get('estado') === 'cerradas'
    return ok({ page, limit: 50, total_pages: filtrada ? 1 : 2, total: filtrada ? 1 : 51,
      data: filtrada ? [preventiva] : [preventiva, criticaActiva] })
  })
  e.nodo('app')
  const listado = e.nodo('listado-todas-alertas')
  const estado = e.nodo('estado-todas-alertas')
  const nivel = e.nodo('nivel-todas-alertas')
  const tipo = e.nodo('tipo-todas-alertas', { disabled: true })
  const fecha = e.nodo('fecha-todas-alertas')
  const comparacion = e.nodo('comparacion-fecha-todas-alertas')
  e.nodo('reintentar-tipos-alerta')
  await e.ejecutar('renderTodasLasAlertas()')
  assert.match(tipo.innerHTML, /value="MEDIA_CONGELADA">Media congelada/)
  assert.match(listado.innerHTML, /TAG-PREVENTIVO/)
  assert.match(listado.innerHTML, /<td>Activa<\/td>/)
  assert.match(listado.innerHTML, /<td>Desactivada<\/td>/)
  assert.match(listado.innerHTML, /tipo-alerta-congelada">Media congelada/)
  assert.match(listado.innerHTML, /tipo-alerta-congelada">Señal congelada/)
  assert.match(e.nodos.app.innerHTML, /<option value="cerradas">Desactivadas<\/option>/)
  assert.match(listado.innerHTML, /Página 1 de 2/)
  assert.match(listado.innerHTML, /\{&quot;tipo&quot;:&quot;alertas&quot;\}/)
  await listado.onsubmit({
    preventDefault() {},
    target: { matches: () => true, elements: { pagina: { valueAsNumber: 2, defaultValue: '1', reportValidity: () => true } } }
  })
  assert.match(listado.innerHTML, /Página 2 de 2/)

  estado.value = 'cerradas'
  nivel.value = 'PREVENTIVO'
  tipo.value = 'MEDIA_CONGELADA'
  fecha.value = '2026-11-05'
  comparacion.value = 'posterior'
  await fecha.onchange()
  const filtro = new URL(e.llamadas.at(-1).url).searchParams
  assert.equal(filtro.get('page'), '1')
  assert.equal(filtro.get('estado'), 'cerradas')
  assert.equal(filtro.get('nivel'), 'PREVENTIVO')
  assert.equal(filtro.get('tipo'), 'MEDIA_CONGELADA')
  assert.equal(filtro.get('fecha'), '2026-11-05')
  assert.equal(filtro.get('comparacion_fecha'), 'posterior')
  assert.equal(filtro.has('solo_operativas'), false)
  assert.doesNotMatch(listado.innerHTML, /TAG-CRITICO/)
  assert.match(listado.innerHTML, /Página 1 de 1/)
  fecha.value = ''
  await fecha.onchange()
  const sinFecha = new URL(e.llamadas.at(-1).url).searchParams
  assert.equal(sinFecha.has('fecha'), false)
  assert.equal(sinFecha.has('comparacion_fecha'), false)
  assert.equal(sinFecha.get('tipo'), 'MEDIA_CONGELADA')
})

test('el historial operativo filtra en el servidor antes de mostrar la página', async () => {
  const e = entorno(() => ok(pagina([episodio])))
  e.ficha()
  e.nodos['historial-alertas-instrumento'].dataset.soloOperativas = 'true'
  await e.ejecutar('iniciarHistorialAlertasInstrumento(8942)')
  assert.equal(new URL(e.llamadas[0].url).searchParams.get('solo_operativas'), 'true')
})

test('el historial inicia en desactivadas, acepta vacío y deshabilita ambos botones', async () => {
  const e = entorno(() => ok(pagina()))
  e.ficha()
  await e.ejecutar('iniciarHistorialAlertasInstrumento(8942)')
  assert.ok(e.llamadas[0].url.endsWith('/alertas/instrumento/8942/historial?estado=cerradas&page=1&limit=50'))
  const html = e.nodos['contenido-historial-alertas'].innerHTML
  assert.match(html, /No hay registros/)
  assert.match(html, /Página 0 de 0 · 0 registros/)
  assert.equal((html.match(/ disabled/g) || []).length, 2)
  assert.doesNotMatch(html, /Ir a la página/)
})

test('conserva episodios repetidos, el orden del servidor y escapa los textos', async () => {
  const e = entorno(() => ok(pagina([
    { ...episodio, id: 124, tipo_alerta: '<img src=x onerror=alert(1)>' },
    episodio, { ...episodio, id: 122 }
  ])))
  e.ficha()
  await e.ejecutar('iniciarHistorialAlertasInstrumento(8942)')
  const html = e.nodos['contenido-historial-alertas'].innerHTML
  assert.deepEqual([...html.matchAll(/data-episodio="(\d+)"/g)].map(m => Number(m[1])), [124, 123, 122])
  assert.match(html, /&lt;img/)
  assert.doesNotMatch(html, /<img/)
  assert.match(html, /<td>Desactivada<\/td>/)
  assert.ok(html.includes(e.ejecutar(`formatearFechaAlerta('${episodio.fecha_fin}')`)))
})

test('paginación conserva estado y cambiar filtro vuelve a página 1', async () => {
  const e = entorno(url => ok(pagina([episodio], {
    estado: url.searchParams.get('estado'), page: Number(url.searchParams.get('page')), total: 1000, total_pages: 20
  })))
  e.ficha()
  await e.ejecutar('iniciarHistorialAlertasInstrumento(8942)')
  await e.nodos['contenido-historial-alertas'].onclick({ target: { closest: () => ({ dataset: { pagina: '2' }, disabled: false }) } })
  assert.ok(e.llamadas[1].url.includes('estado=cerradas&page=2'))
  const contenido = e.nodos['contenido-historial-alertas']
  assert.match(contenido.innerHTML, /min="1" max="20" step="1" value="2"/)
  const saltar = (valor, valido) => contenido.onsubmit({
    preventDefault() {},
    target: { matches: () => true, elements: { pagina: { valueAsNumber: valor, defaultValue: '2', reportValidity: () => valido } } }
  })
  await saltar(21, false)
  await saltar(2, true)
  assert.equal(e.llamadas.length, 2)
  await saltar(20, true)
  assert.ok(e.llamadas[2].url.includes('estado=cerradas&page=20'))
  const selector = e.nodos['estado-historial-alertas']
  selector.value = 'activas'
  await selector.onchange()
  assert.ok(e.llamadas[3].url.includes('estado=activas&page=1'))
  selector.value = 'todas'
  await selector.onchange()
  assert.ok(e.llamadas[4].url.includes('estado=todas&page=1'))
})

test('fin null en activa muestra En curso y los ciclos cero se conservan', async () => {
  const e = entorno(() => ok(pagina([{ ...episodio, activa: true, fecha_fin: null, ciclos: 0 }], { estado: 'activas' })))
  const datos = await e.ejecutar('cargarHistorialAlertasInstrumento(8942, {estado:"activas"})')
  e.contexto.datosPrueba = datos
  const html = e.ejecutar('renderTablaHistorialAlertas(datosPrueba)')
  assert.match(html, /Activa/)
  assert.match(html, /En curso/)
  assert.match(html, /<td>0<\/td>/)
  assert.equal(datos.data[0].id, 123)
})

test('validación local, 404 detail y 422 de FastAPI dan mensajes claros', async () => {
  const e = entorno(() => ({ ok: false, status: 404, json: async () => ({ detail: 'No existe el instrumento ni su historial.' }) }))
  for (const args of ['0', '-1', '1.5', '8942,{estado:"otro"}', '8942,{page:0}', '8942,{limit:501}']) {
    await assert.rejects(e.ejecutar(`cargarHistorialAlertasInstrumento(${args})`), /Parámetros inválidos/)
  }
  assert.equal(e.llamadas.length, 0)
  await assert.rejects(e.ejecutar('cargarHistorialAlertasInstrumento(8942)'), /No existe el instrumento ni su historial/)
  const invalido = entorno(() => ({ ok: false, status: 422, json: async () => ({ detail: [{ msg: 'El ID debe ser positivo' }] }) }))
  await assert.rejects(invalido.ejecutar('cargarHistorialAlertasInstrumento(8942)'), /Parámetros inválidos: El ID debe ser positivo/)
})

test('error del historial permite reintentar sin alterar muestras ni activas', async () => {
  let fallar = true
  const e = entorno(() => fallar ? { ok: false, status: 500, json: async () => ({ detail: 'Historial no disponible' }) } : ok(pagina()))
  e.ficha()
  e.nodo('grafico-historico', { innerHTML: 'Muestras actuales' })
  e.nodo('alertas-detalle-instrumento', { innerHTML: 'Alertas actuales' })
  await e.ejecutar('iniciarHistorialAlertasInstrumento(8942)')
  assert.match(e.nodos['contenido-historial-alertas'].innerHTML, /Historial no disponible/)
  fallar = false
  await e.nodos['contenido-historial-alertas'].onclick({ target: { closest: () => ({}) } })
  assert.match(e.nodos['contenido-historial-alertas'].innerHTML, /No hay registros/)
  assert.equal(e.nodos['grafico-historico'].innerHTML, 'Muestras actuales')
  assert.equal(e.nodos['alertas-detalle-instrumento'].innerHTML, 'Alertas actuales')
})

test('cambiar filtro cancela y descarta la respuesta anterior aunque el transporte no la cancele', async () => {
  let resolver
  const e = entorno(url => url.searchParams.get('estado') === 'cerradas'
    ? new Promise(resolve => { resolver = resolve }) : ok(pagina([], { estado: 'activas' })))
  e.ficha()
  const anterior = e.ejecutar('iniciarHistorialAlertasInstrumento(8942)')
  await e.ejecutar('cargarHistorialAlertasFicha(8942,"activas",1)')
  assert.equal(e.llamadas[0].opciones.signal.aborted, true)
  const html = e.nodos['contenido-historial-alertas'].innerHTML
  resolver(ok(pagina([episodio])))
  await anterior
  assert.equal(e.nodos['contenido-historial-alertas'].innerHTML, html)
})

test('una respuesta de otra ficha no reemplaza el historial actual', async () => {
  let resolver
  const e = entorno(url => url.pathname.includes('/8942/') ? new Promise(resolve => { resolver = resolve })
    : ok(pagina([], { identificador: 1234 })))
  e.ficha()
  const anterior = e.ejecutar('iniciarHistorialAlertasInstrumento(8942)')
  e.nodos['historial-alertas-instrumento'].isConnected = false
  e.ficha(1234)
  await e.ejecutar('iniciarHistorialAlertasInstrumento(1234)')
  const html = e.nodos['contenido-historial-alertas'].innerHTML
  resolver(ok(pagina([episodio])))
  await anterior
  assert.equal(e.nodos['contenido-historial-alertas'].innerHTML, html)
})

test('instrumento retirado sigue mostrando historial, muestras y activas', async () => {
  const e = entorno()
  e.nodo('app')
  e.nodo('formulario-historico')
  e.nodo('reintentar-info-instrumento')
  e.ficha()
  e.ejecutar(`
    cargarInformacionInstrumento = async () => { throw new Error('Instrumento retirado del catálogo') }
    let llamadasFicha = []
    actualizarHistoricoInstrumento = () => llamadasFicha.push('muestras')
    cargarAlertasDetalleInstrumento = () => llamadasFicha.push('activas')
    iniciarHistorialAlertasInstrumento = () => llamadasFicha.push('historial')
  `)
  await e.ejecutar('renderDetalleInstrumento(8942)')
  assert.match(e.nodos.app.innerHTML, /Instrumento retirado del catálogo/)
  assert.match(e.nodos.app.innerHTML, /Historial de alertas/)
  assert.deepEqual(Array.from(e.ejecutar('llamadasFicha')), ['muestras', 'activas', 'historial'])
})


test('Todas las alertas incluye descripcion tras Sensor, escapa texto y conserva ID de navegacion', () => {
  const e = entorno(() => ok())
  const html = e.ejecutar(`renderTablaDashboard(generarAlertasTablaDashboard([
    { Identificador: 6425, Nombre_TAG: 'CNN-FIT34627.PV', Descripcion: '<img src=x> Flujo', Nivel_Alerta: 'CRITICO', Alarma_Activa: true }
  ]), { vista: 'alertas' })`)
  const columnas = [...html.matchAll(/<th scope="col">([^<]+)<\/th>/g)].map(m => m[1])
  assert.deepEqual(columnas, ['Fecha de inicio', 'Sensor', 'Descripción', 'Nivel', 'Tipo de alerta', 'Equipo', 'Estado'])
  assert.match(html, /CNN-FIT34627.PV<\/td>\s*<td class="alerta-descripcion">&lt;img src=x&gt; Flujo/)
  assert.doesNotMatch(html, /<td>6425<\/td>|<img src=x>/)
  assert.match(html, /6425/)
  const sinDescripcion = e.ejecutar(`renderTablaDashboard(generarAlertasTablaDashboard([{ Identificador: 1, Nombre_TAG: 'TAG' }]), { vista: 'alertas' })`)
  assert.match(sinDescripcion, /Sin descripción disponible/)
})
