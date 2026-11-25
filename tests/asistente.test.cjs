const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const vm = require('node:vm')

function entorno(responder) {
  const nodos = new Map()
  const llamadas = []
  const elemento = () => ({
    innerHTML: '', hidden: false,
    setAttribute() {}, focus() {},
    querySelectorAll: () => [], querySelector: () => null
  })
  const contexto = vm.createContext({
    AbortController, setTimeout, clearTimeout,
    location: { hostname: 'localhost' },
    document: {
      addEventListener: (tipo, iniciar) => { if (tipo === 'DOMContentLoaded') iniciar() },
      getElementById: id => {
        if (!nodos.has(id)) nodos.set(id, elemento())
        return nodos.get(id)
      }
    },
    fetch: (url, opciones) => {
      llamadas.push({ url, opciones })
      return responder(new URL(url))
    }
  })
  const ejecutar = codigo => vm.runInContext(codigo, contexto)
  for (const archivo of ['api', 'dashboard', 'asistente']) {
    ejecutar(readFileSync(join(__dirname, `../js/${archivo}.js`), 'utf8'))
  }
  const nodo = nombre => nodos.get(`asistente-${nombre}`)
  nodo('panel').hidden = true
  const evento = { preventDefault() {} }
  return {
    nodo, llamadas,
    navegar: (...argumentos) => ejecutar(`ASISTENTE.cambiarVista(...${JSON.stringify(argumentos)})`),
    enviar: (modo, etiqueta = '¿Cuál es el estado actual de las alertas?') => {
      nodo('formulario').onsubmit({ ...evento, submitter: { value: modo, textContent: etiqueta } })
    }
  }
}

const ok = datos => ({ ok: true, json: async () => datos })
const respuesta = (id, estado, texto) => ok({ respuesta: texto, episodios: { identificador: id, estado } })
const esperar = () => new Promise(setImmediate)

test('una consulta general conserva su conversación y muestra IDs sin mezclarse con la ficha', async () => {
  let resolver
  const e = entorno(() => new Promise(resolve => { resolver = resolve }))

  e.nodo('abrir').onclick()
  assert.equal(e.nodo('general').hidden, false)
  assert.equal(e.nodo('ficha').hidden, true)
  e.enviar('criticas_emergencias', '¿Qué alertas críticas y de emergencia hay?')
  e.enviar('destacadas')
  assert.equal(e.llamadas.length, 1)
  const { url, opciones } = e.llamadas[0]
  assert.equal(url, 'http://localhost:8000/asistente/general')
  assert.equal(opciones.method, 'POST')
  assert.equal(opciones.headers['Content-Type'], 'application/json')
  assert.deepEqual(JSON.parse(opciones.body), { consulta: 'criticas_emergencias', solo_operativas: true })

  e.nodo('cerrar').onclick()
  e.navegar('areas')
  resolver(ok({ respuesta: '<b>Tipo predominante</b>', alertas: [{
    id: 321, identificador: 8942, nivel_alerta: 'CRITICO', tipo_alerta: 'SENAL_CONGELADA',
    ciclos: 15, fecha_inicio: '2026-11-09T12:00:00Z'
  }] }))
  await esperar()
  assert.doesNotMatch(e.nodo('mensajes').innerHTML, /Tipo predominante/)

  e.navegar('dashboard')
  e.nodo('abrir').onclick()
  assert.equal(e.nodo('panel').hidden, false)
  assert.match(e.nodo('mensajes').innerHTML, /&lt;b&gt;Tipo predominante&lt;\/b&gt;/)
  assert.match(e.nodo('mensajes').innerHTML, /Ver listado completo \(1\)/)
  assert.match(e.nodo('mensajes').innerHTML, /data-instrumento="8942">Instrumento 8942/)
  assert.match(e.nodo('mensajes').innerHTML, /Episodio 321/)
  assert.match(e.nodo('mensajes').innerHTML, /tipo-alerta-congelada">Señal congelada/)

  e.navegar('areas', '8942')
  assert.equal(e.nodo('general').hidden, true)
  assert.equal(e.nodo('ficha').hidden, false)
  assert.match(e.nodo('instrumento').textContent, /8942/)
  assert.doesNotMatch(e.nodo('mensajes').innerHTML, /Tipo predominante/)
})

test('el reintento conserva la consulta guiada sin enviar texto libre ni duplicar el turno', async () => {
  let fallar = true
  const e = entorno(() => fallar
    ? { ok: false, status: 503, json: async () => ({ detail: 'Capstone no está disponible.' }) }
    : respuesta(8942, 'todas', 'Hay alertas registradas.'))
  e.navegar('areas', 8942)
  e.enviar('historial', '¿Qué muestra el historial de alertas?')
  await esperar()
  assert.match(e.nodo('mensajes').innerHTML, /Capstone no está disponible/)

  fallar = false
  e.nodo('mensajes').onclick({ target: { closest: () => ({ dataset: { reintentar: '0' } }) } })
  await esperar()
  assert.equal(e.llamadas.length, 2)
  assert.equal(e.llamadas[0].opciones.body, e.llamadas[1].opciones.body)
  assert.deepEqual(JSON.parse(e.llamadas[1].opciones.body), { consulta: 'historial', interpretar: true, solo_operativas: true })
  assert.match(e.nodo('mensajes').innerHTML, /¿Qué muestra el historial de alertas\?/)
  assert.match(e.nodo('mensajes').innerHTML, /Hay alertas registradas/)
  assert.match(e.nodo('mensajes').innerHTML, /Ver historial en la ficha/)
  assert.equal(e.nodo('mensajes').innerHTML.match(/<article>/g).length, 1)
})
