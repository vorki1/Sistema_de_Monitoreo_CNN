const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const vm = require('node:vm')

function cargar(contexto, ...archivos) {
  for (const archivo of archivos) {
    vm.runInContext(readFileSync(join(__dirname, '../js', `${archivo}.js`), 'utf8'), contexto)
  }
  return codigo => vm.runInContext(codigo, contexto)
}

test('los nombres del catálogo se muestran como texto en subáreas y sistemas', async () => {
  const carga = `"><img src=x onerror="window.inyectado=1">&'`
  const app = { innerHTML: '' }
  const contexto = vm.createContext({
    document: { getElementById: () => app, addEventListener() {} }, VERSION_VISTA: 0,
    actualizarNavbar() {}, renderInstrumentosSeleccionados() {}, carga,
    DATOS_APP: { jerarquia: { jerarquia: [{ area: carga, subareas: [{ subarea: carga, sistemas: [carga] }] }] } }
  })
  const ejecutar = cargar(contexto, 'api', 'subareas', 'sistemas')
  ejecutar('cargarSubareas = async () => {}; cargarSistemas = async () => {}')
  for (const vista of ['renderSubareas(carga)', 'renderSistemas(carga, carga)']) {
    await ejecutar(vista)
    assert.match(app.innerHTML, /Área &quot;&gt;&lt;img /)
    assert.doesNotMatch(app.innerHTML, /<img\b/)
    assert.match(app.innerHTML, /data-argumentos="\[&quot;/)
  }
  ejecutar('cargarSistemas = async () => { DATOS_APP.jerarquia.jerarquia[0].subareas = [] }')
  await ejecutar('renderSistemas(carga, carga)')
  assert.match(app.innerHTML, /No se encontró la subárea &quot;&gt;&lt;img /)
  assert.doesNotMatch(app.innerHTML, /<img\b/)
})

test('en el origen de CMP el cliente usa el proxy, evita caché y rechaza redirecciones', async () => {
  const llamadas = []
  const ejecutar = cargar(vm.createContext({
    AbortController, setTimeout, clearTimeout, TypeError,
    location: { hostname: 'monitor.cmp.test' },
    fetch: async (url, opciones) => {
      llamadas.push({ url, opciones })
      return { ok: true, json: async () => [] }
    }
  }), 'api')
  await ejecutar('cargarTiposAlerta()')
  assert.equal(llamadas[0].url, '/api/alertas/tipos')
  assert.equal(llamadas[0].opciones.cache, 'no-store')
  assert.equal(llamadas[0].opciones.redirect, 'error')
})
