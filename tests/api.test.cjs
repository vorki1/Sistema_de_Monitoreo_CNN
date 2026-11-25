const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const vm = require('node:vm')

function cliente(responder) {
  const llamadas = []
  const contexto = vm.createContext({
    AbortController, setTimeout, clearTimeout, TypeError,
    location: { hostname: 'localhost' },
    fetch: async (url, opciones) => {
      llamadas.push(url)
      return responder(new URL(url), opciones)
    }
  })
  vm.runInContext(readFileSync(join(__dirname, '../js/api.js'), 'utf8'), contexto)
  return { contexto, llamadas, ejecutar: codigo => vm.runInContext(codigo, contexto) }
}

const respuesta = datos => ({ ok: true, json: async () => datos })

const estadisticasAlertas = {
  sensores: { total: 1197, con_fallas: 557, porcentaje_con_fallas: 46.53 },
  cantidad_alertas: { preventivas: 483, criticas: 76, emergencias: 0 },
  sistema_mas_alertas: { sistema: 'MM_02', cantidad_alertas: 32 }
}
const alertaBD = {
  id: 6142, identificador: 17689, nombre_tag: 'CNN-4110-TI20104.PV', activa: true,
  nivel_alerta: 'CRITICO', tipo_alerta: 'SENAL_CONGELADA', area: '4100',
  subarea: '4110', sistema: 'Estación de Bombeo', ciclos: 0, fecha_fin: null
}

test('el listado paginado normaliza los campos y conserva el ID del instrumento', async () => {
  const api = cliente(() => respuesta({ total: 559, page: 2, limit: 50, total_pages: 12, data: [alertaBD] }))
  const pagina = await api.ejecutar('cargarPaginaAlertas({ page: 2 })')
  assert.ok(api.llamadas[0].endsWith('/alertas/?solo_activas=true&page=2&limit=50'))
  assert.equal(pagina.data[0].Identificador, 17689)
  assert.equal(pagina.data[0].Alarma_Activa, true)
  assert.equal(pagina.data[0].Ciclos_Alarma, 0)
  assert.equal(pagina.data[0].Fecha_Fin, null)
  assert.equal(pagina.total_pages, 12)
})

test('el listado admite históricas y rechaza parámetros inválidos sin consultar', async () => {
  const api = cliente(() => respuesta({ total: 1, page: 1, limit: 1, total_pages: 1, data: [{ ...alertaBD, activa: false }] }))
  const pagina = await api.ejecutar('cargarPaginaAlertas({soloActivas: false, limit: 1})')
  assert.equal(pagina.data[0].Alarma_Activa, false)
  assert.ok(api.llamadas[0].includes('solo_activas=false'))
  for (const parametros of ['{page:0}', '{page:1.5}', '{limit:501}', '{soloActivas:"true"}']) {
    await assert.rejects(api.ejecutar(`cargarPaginaAlertas(${parametros})`), /paginación/)
  }
  assert.equal(api.llamadas.length, 1)
})

test('un listado vacío conserva total_pages cero y no se interpreta como error', async () => {
  const api = cliente(() => respuesta({ total: 0, page: 1, limit: 50, total_pages: 0, data: [] }))
  const pagina = await api.ejecutar('cargarPaginaAlertas()')
  assert.equal(pagina.data.length, 0)
  assert.equal(pagina.total_pages, 0)
})

test('el dashboard pide alcance operativo para la página, el listado y las estadísticas', async () => {
  const api = cliente(url => {
    assert.equal(url.searchParams.get('solo_operativas'), 'true')
    if (url.pathname === '/alertas/estadisticas') return respuesta({
      ...estadisticasAlertas, cantidad_alertas: { preventivas: 0, criticas: 76, emergencias: 0 }
    })
    if (url.pathname === '/alertas/datos_alertas') return respuesta({
      estadisticas: { ...estadisticasAlertas, cantidad_alertas: { preventivas: 1, criticas: 1, emergencias: 1 } }, alertas: [alertaBD]
    })
    return respuesta({ total: 559, page: 1, limit: 50, total_pages: 12, data: [alertaBD] })
  })
  const dashboard = await api.ejecutar('cargarDatosDashboard()')
  assert.equal(dashboard.datos.estadisticas.cantidad_alertas.preventivas, 0)
  assert.equal(dashboard.datos.estadisticas.cantidad_alertas.criticas, 76)
  assert.equal(dashboard.datos.estadisticas.sensores.con_fallas, 557)
  assert.equal(dashboard.datos.alertas[0].Identificador, 17689)
  assert.equal(api.llamadas.length, 3)
})

test('las alertas de la tabla conservan el contrato que consumen detalle y sistemas', async () => {
  const api = cliente(() => respuesta([{ Identificador: 8942, Alarma_Activa: true, Nivel_Alerta: 'PREVENTIVO' }]))
  const alertas = await api.ejecutar('cargarTablaAlertas()')
  assert.equal(alertas[0].Identificador, 8942)
  assert.equal(alertas[0].Nivel_Alerta, 'PREVENTIVO')
  assert.ok(api.llamadas[0].endsWith('/alertas/tabla-alertas-instrumentos'))
})

test('una falla de estadísticas no se convierte en conteos cero', async () => {
  const api = cliente(() => ({ ok: false, status: 500, json: async () => ({ detail: 'No se pudieron obtener las estadísticas.' }) }))
  await assert.rejects(api.ejecutar('cargarDatosDashboard()'), /estadísticas/)
  const malformada = cliente(() => respuesta({ sensores: { total: 1197 } }))
  await assert.rejects(malformada.ejecutar('cargarEstadisticasAlertas()'), /formato inesperado/)
})

test('las fechas UTC sin offset y con offset representan el mismo instante', () => {
  const api = cliente(() => respuesta([]))
  assert.equal(api.ejecutar('fechaAlerta("2026-08-06T00:45:41.926199").toISOString()'), '2026-08-06T00:45:41.926Z')
  assert.equal(api.ejecutar('fechaAlerta("2026-08-05T20:45:41.926199-04:00").toISOString()'), '2026-08-06T00:45:41.926Z')
})

test('el treemap separa subáreas con el mismo nombre en áreas diferentes', () => {
  const api = cliente(() => respuesta([]))
  vm.runInContext(readFileSync(join(__dirname, '../js/treemap.js'), 'utf8'), api.contexto)
  const grupos = api.ejecutar(`obtenerDatosTreemap([
    {Area: '3700', Subarea:'Espesador de Relaves', Nivel_Alerta:'CRITICO'},
    {Area: '3800', Subarea:'Espesador de Relaves', Nivel_Alerta:'EMERGENCIA'}
  ])`)
  assert.equal(grupos.length, 2)
  assert.deepEqual(Array.from(grupos, item => item.area), ['3700', '3800'])
  assert.deepEqual(Array.from(grupos, item => item.valor), [1, 1])
})

test('el dashboard conserva el orden paginado y no reemplaza una vista al terminar una petición anterior', async () => {
  const api = cliente(() => respuesta([]))
  api.contexto.document = { addEventListener() {}, getElementById: () => api.contexto.panel }
  api.contexto.panel = { innerHTML: '' }
  vm.runInContext(readFileSync(join(__dirname, '../js/dashboard.js'), 'utf8'), api.contexto)
  api.ejecutar(`
    let VERSION_VISTA = 0
    function actualizarNavbar() { VERSION_VISTA++ }
    let resolverDashboard
    cargarDatosDashboard = () => new Promise(resolve => { resolverDashboard = resolve })
  `)
  const peticion = api.ejecutar('renderDashboard()')
  api.contexto.panel.innerHTML = 'Otra vista'
  api.ejecutar('VERSION_VISTA++; resolverDashboard({datos:{alertas:[]}, pagina:{data:[]}})')
  await peticion
  assert.equal(api.contexto.panel.innerHTML, 'Otra vista')
  const filas = api.ejecutar(`generarAlertasTablaDashboard([
    {Identificador: 1, Fecha_Inicio_Alarma:'2026-07-01T00:00:00'},
    {Identificador: 2, Fecha_Inicio_Alarma:'2026-08-01T00:00:00'}
  ], false)`)
  assert.deepEqual(Array.from(filas, fila => fila.id), [1, 2])
})

test('el inicio consulta análisis y áreas directamente en el puerto 8000', async () => {
  const api = cliente(url => respuesta(url.pathname.endsWith('/areas')
    ? { areas: [3200] } : { resumen_general: { total_instrumentos_validos: 2 } }))
  const datos = await api.ejecutar('cargarDatosBase()')
  assert.equal(datos.jerarquia.jerarquia[0].area, 3200)
  assert.equal(datos.datosInstrumentos.alertasDisponibles, false)
  assert.equal(api.llamadas.length, 2)
  assert.ok(api.llamadas.every(url => url.startsWith('http://localhost:8000/instrumento/')))
})

test('los sistemas repetidos conservan el contexto del área', async () => {
  const api = cliente(() => respuesta(['PP_01', 'MM_01']))
  api.ejecutar(`
    const nodo = { sistemas: [] }
    const DATOS_APP = { analisis: { sistemas_por_subarea: [
      { area: '3300', subarea: 'Molienda Clasificada', sistemas: ['PP_01'] }
    ] } }
    function obtenerSubarea() { return nodo }
  `)
  const nodo = await api.ejecutar('cargarSistemas(3300, "Molienda Clasificada")')
  assert.deepEqual(Array.from(nodo.sistemas), ['PP_01'])
  assert.ok(api.llamadas[0].includes('Molienda%20Clasificada'))
})

test('los instrumentos de un sistema repetido se filtran por área y subárea', async () => {
  const api = cliente(() => respuesta([
    { Identificador: 1, Area: 3200, Subarea: 'A', Sistema: 'PP_01' },
    { Identificador: 2, Area: 3300, Subarea: 'A', Sistema: 'PP_01' },
    { Identificador: 3, Area: 3200, Subarea: 'B', Sistema: 'PP_01' }
  ]))
  const instrumentos = await api.ejecutar('cargarInstrumentosDeSistema(3200, "A", "PP_01")')
  assert.deepEqual(Array.from(instrumentos, item => item.Identificador), [1])
})

test('el detalle usa informacion_general y detecta un instrumento inexistente', async () => {
  const api = cliente(url => respuesta({ informacion_general: url.pathname.endsWith('/8942')
    ? [{ Identificador: 8942, Unidad_de_Ingenieria: 'Amp' }] : [] }))
  assert.equal((await api.ejecutar('cargarInformacionInstrumento(8942)')).Unidad_de_Ingenieria, 'Amp')
  await assert.rejects(api.ejecutar('cargarInformacionInstrumento(999)'), /No se encontró/)
})

test('histórico vacío es válido y los intervalos inválidos no envían peticiones', async () => {
  const api = cliente(() => respuesta([]))
  assert.equal((await api.ejecutar('cargarHistoricoInstrumento(8942, 60)')).length, 0)
  assert.ok(api.llamadas[0].endsWith('/8942/historico?minutos=60'))
  for (const minutos of [0, 721, 1.5]) {
    await assert.rejects(api.ejecutar(`cargarHistoricoInstrumento(8942, ${minutos})`), /entre 1 y 720/)
  }
  assert.equal(api.llamadas.length, 1)
})

test('se preservan los errores HTTP y se rechazan respuestas malformadas', async () => {
  const api = cliente(() => ({ ok: false, status: 502, json: async () => ({ detail: 'No se pudo obtener el histórico desde Metris.' }) }))
  await assert.rejects(api.ejecutar('cargarHistoricoInstrumento(8942, 60)'), /Metris/)
  const malformada = cliente(() => respuesta({ inesperado: true }))
  await assert.rejects(malformada.ejecutar('cargarHistoricoInstrumento(8942, 60)'), /formato inesperado/)
})

test('el gráfico ordena las fechas y conserva huecos y valores cero', () => {
  const api = cliente(() => respuesta([]))
  vm.runInContext(readFileSync(join(__dirname, '../js/detalle.js'), 'utf8'), api.contexto)
  const puntos = api.ejecutar(`normalizarHistorico([
    { x: '2026-11-05T14:01:00-03:00', y: 0 },
    { x: '2026-11-05T14:00:00-03:00', y: null },
    { x: 'inválida', y: 99 },
    { x: '2026-11-05T14:02:00-03:00', y: 'sin dato' }
  ])`)
  assert.equal(puntos.length, 2)
  assert.equal(puntos[0][1], null)
  assert.equal(puntos[1][1], 0)
})
