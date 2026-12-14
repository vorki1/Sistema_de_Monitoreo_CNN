const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const vm = require('node:vm')

const ID = 'A'.repeat(43)
const ok = (respuesta = 'Respuesta', extra = {}) => ({ ok: true, json: async () => ({
  respuesta, estado: 'respuesta', conversacion_id: ID, avisos: [], ...extra
}) })

test('los avisos vacíos o repetidos no generan viñetas sin texto al recibir o recuperar sesión', async () => {
  const e = entorno(() => ok('Lectura', { avisos: ['', '  ', ' La curva se actualiza. ', 'La curva se actualiza.'] }))
  await e.enviar('tendencia')
  assert.doesNotMatch(e.nodo('mensajes').innerHTML, /<li>\s*<\/li>/)
  const guardado=JSON.parse(e.almacen.get('monitoreo.chat.v1'))
  assert.deepEqual(guardado.turnos[0].resultado.avisos,['La curva se actualiza.'])
  guardado.turnos[0].resultado.avisos=['','  ']
  e.almacen.set('monitoreo.chat.v1',JSON.stringify(guardado))
  const restaurado=entorno(() => ok(),e.almacen)
  assert.doesNotMatch(restaurado.nodo('mensajes').innerHTML,/Ten en cuenta/)
})

function entorno(responder, almacen = new Map()) {
  const temporizadores = new Map()
  let secuencia = 0
  const movil = { matches: false, addEventListener(tipo, callback) { this.cambiar = callback } }
  const nodos = new Map()
  const llamadas = []
  const abiertas = []
  const elemento = () => ({ innerHTML: '', textContent: '', value: '', hidden: false,
    disabled: false, scrollHeight: 100,
    style: { removeProperty(k) { delete this[k.replace(/-([a-z])/g, (_, letra) => letra.toUpperCase())] } },
    getBoundingClientRect() {
      const left = parseFloat(this.style.left) || 800, top = parseFloat(this.style.top) || 100
      const width = parseFloat(this.style.width) || 400, height = parseFloat(this.style.height) || 500
      return { left, top, width, height, right: left + width, bottom: top + height }
    },
    setPointerCapture(id) { this.puntero = id }, atributos: {}, setAttribute(k, v) { this.atributos[k] = v }, removeAttribute(k) { delete this.atributos[k] }, focus() {} })
  const contexto = vm.createContext({
    AbortController, TypeError, innerWidth: 1280, innerHeight: 900,
    setTimeout: (callback, ms) => { const id = ++secuencia; temporizadores.set(id, { callback, ms }); return id },
    clearTimeout: id => temporizadores.delete(id),
    matchMedia: () => movil,
    location: { hostname: 'localhost' },
    sessionStorage: { getItem: clave => almacen.get(clave) ?? null, setItem: (clave, valor) => almacen.set(clave, valor) },
    document: {
      querySelector: selector => { if (!nodos.has(selector)) nodos.set(selector, elemento()); return nodos.get(selector) },
      addEventListener: (tipo, callback) => { if (tipo === 'DOMContentLoaded') callback() },
      getElementById: id => { if (!nodos.has(id)) nodos.set(id, elemento()); return nodos.get(id) }
    },
    renderDetalleInstrumento: async id => { abiertas.push(id) },
    fetch: async (url, opciones) => { llamadas.push({ url, opciones }); return responder(url, opciones) }
  })
  vm.runInContext(readFileSync(join(__dirname, '../vendor/marked.umd.js'), 'utf8'), contexto)
  for (const archivo of ['api', 'asistente_markdown', 'tendencias_chat', 'asistente']) vm.runInContext(readFileSync(join(__dirname, `../js/${archivo}.js`), 'utf8'), contexto)
  const ejecutar = codigo => vm.runInContext(codigo, contexto)
  const nodo = nombre => nodos.get(`asistente-${nombre}`)
  nodo('panel').hidden = true
  return {
    nodo, llamadas, abiertas, almacen, ejecutar,
    elementos: nodos, movil, temporizadores,
    vencerAviso: () => { const timer = [...temporizadores.values()].find(t => t.ms === 7000); assert.ok(timer); timer.callback() },
    navegar: (vista, id) => ejecutar(`ASISTENTE.cambiarVista(${JSON.stringify(vista)}, ${id ?? 'null'})`),
    enviar: texto => { nodo('texto').value = texto; return nodo('formulario').onsubmit({ preventDefault() {} }) },
    reintentar: indice => nodo('mensajes').onclick({ target: { closest: selector => selector === '[data-reintentar]' ? { dataset: { reintentar: String(indice) } } : null } }),
    cuerpo: indice => JSON.parse(llamadas[indice].opciones.body)
  }
}

test('una sola conversación conserva mensajes al pasar de general a ficha y de vuelta', async () => {
  const e = entorno(() => ok('Primera respuesta'))
  await e.enviar('Resumen general')
  assert.equal(e.llamadas[0].url, 'http://localhost:8000/asistente/chat')
  assert.deepEqual(e.cuerpo(0), { mensaje: 'Resumen general', contexto: {} })
  e.navegar('areas', 6318)
  assert.match(e.nodo('mensajes').innerHTML, /Primera respuesta/)
  assert.equal(e.nodo('sugerencia').hidden, false)
  await e.enviar('¿Qué alertas tiene este instrumento?')
  assert.deepEqual(e.cuerpo(1), { mensaje: '¿Qué alertas tiene este instrumento?', conversacion_id: ID, contexto: { instrumento_id: 6318 } })
  e.navegar('dashboard')
  await e.enviar('Ahora un resumen general')
  assert.equal(e.nodo('sugerencia').hidden, true)
  assert.deepEqual(e.cuerpo(2).contexto, {})
  assert.equal(e.cuerpo(2).conversacion_id, ID)
  assert.equal((e.nodo('mensajes').innerHTML.match(/<article>/g) ?? []).length, 3)
})

test('la sugerencia de evaluación es opcional y se envía en el mismo chat', async () => {
  const e = entorno(() => ok())
  await e.enviar('Hola')
  e.navegar('areas', 6318)
  assert.equal(e.llamadas.length, 1)
  await e.nodo('evaluar').onclick()
  assert.match(e.cuerpo(1).mensaje, /este instrumento/)
  assert.equal(e.cuerpo(1).conversacion_id, ID)
  assert.deepEqual(e.cuerpo(1).contexto, { instrumento_id: 6318 })
})

test('navegar mientras llega una respuesta no pierde mensajes ni cambia su contexto', async () => {
  let resolver
  const e = entorno(() => new Promise(resolve => { resolver = resolve }))
  e.navegar('areas', 6318)
  const pendiente = e.enviar('Evalúa este instrumento')
  e.navegar('areas', 6319)
  await e.enviar('Otro mensaje')
  assert.equal(e.llamadas.length, 1)
  assert.equal(e.nodo('enviar').disabled, true)
  resolver(ok('Respuesta del instrumento 6318'))
  await pendiente
  assert.match(e.nodo('mensajes').innerHTML, /Respuesta del instrumento 6318/)
  assert.match(e.nodo('instrumento').textContent, /Instrumento seleccionado/)
  assert.equal(e.nodo('enviar').disabled, false)
})

test('reintentar conserva el instrumento original y recupera el ID de un timeout', async () => {
  let falla = true
  const e = entorno(() => falla ? { ok: false, status: 504,
    headers: { get: () => ID }, json: async () => ({ detail: 'Ollama tardó demasiado en responder.' }) } : ok('Recuperado'))
  e.navegar('areas', 6318)
  await e.enviar('Estado del instrumento')
  e.navegar('areas', 6319)
  falla = false
  await e.reintentar(0)
  assert.deepEqual(e.cuerpo(1).contexto, { instrumento_id: 6318 })
  assert.equal(e.cuerpo(1).conversacion_id, ID)
  assert.equal((e.nodo('mensajes').innerHTML.match(/<article>/g) ?? []).length, 1)
  await e.enviar('Ahora el seleccionado')
  assert.deepEqual(e.cuerpo(2).contexto, { instrumento_id: 6319 })
})

test('la sesión conserva el chat al recargar y una conversación nueva lo reinicia explícitamente', async () => {
  const almacen = new Map()
  const primero = entorno(() => ok('Respuesta guardada'), almacen)
  await primero.enviar('Hola')
  const segundo = entorno(() => ok('Otra respuesta'), almacen)
  assert.match(segundo.nodo('mensajes').innerHTML, /Respuesta guardada/)
  await segundo.enviar('Continuar')
  assert.equal(segundo.cuerpo(0).conversacion_id, ID)
  assert.equal(segundo.cuerpo(0).contexto, undefined)
  segundo.nodo('nueva').onclick()
  await segundo.enviar('Chat nuevo')
  assert.equal(segundo.cuerpo(1).conversacion_id, undefined)
  assert.doesNotMatch(segundo.nodo('mensajes').innerHTML, /Respuesta guardada/)
})

test('respuestas, avisos y mensajes se escapan y los enlaces mantienen el instrumento consultado', async () => {
  const e = entorno(() => ok('<script>modelo</script>', { enlaces: [{ instrumento_id: 6318 }], avisos: ['<b>Parcial</b>'] }))
  await e.enviar('<img src=x onerror=alert(1)>')
  e.navegar('areas', 6319)
  const html = e.nodo('mensajes').innerHTML
  assert.match(html, /&lt;script&gt;modelo&lt;\/script&gt;/)
  assert.match(html, /&lt;img src=x/)
  assert.doesNotMatch(html, /<script>|<img/)
  assert.match(html, /data-instrumento="6318"/)
  assert.doesNotMatch(html, /data-instrumento="6319"/)
  await e.nodo('mensajes').onclick({ preventDefault() {}, target: { closest: selector => selector === 'a[data-instrumento]' ? { dataset: { instrumento: '6318' } } : null } })
  assert.deepEqual(e.abiertas, [6318])
})

test('los errores de sesión y respuestas incompletas se muestran sin cambiar silenciosamente de conversación', async () => {
  let modo = 0
  const e = entorno(() => modo === 0 ? ok() : modo === 1 ? { ok: false, status: 404, json: async () => ({ detail: 'La conversación expiró.' }) } : { ok: true, json: async () => ({ respuesta: 'incompleta' }) })
  await e.enviar('Hola')
  modo = 1
  await e.enviar('Otra pregunta')
  assert.match(e.nodo('mensajes').innerHTML, /La conversación expiró/)
  assert.equal(e.cuerpo(1).conversacion_id, ID)
  modo = 2
  await e.enviar('Otra prueba')
  assert.match(e.nodo('mensajes').innerHTML, /respuesta inesperada/)
})

test('no se envían mensajes vacíos ni demasiado largos y Shift+Enter conserva edición', async () => {
  const e = entorno(() => ok())
  await e.enviar('   ')
  await e.enviar('x'.repeat(2001))
  e.nodo('texto').onkeydown({ key: 'Enter', shiftKey: true, preventDefault() { throw new Error('No debe cancelar el salto') } })
  assert.equal(e.llamadas.length, 0)
  e.nodo('texto').value = 'Hola'
  await e.nodo('texto').onkeydown({ key: 'Enter', shiftKey: false, preventDefault() {} })
  assert.equal(e.llamadas.length, 1)
  assert.equal(e.nodo('texto').value, '')
})


test('el contrato reducido funciona sin referencias ni herramientas y no persiste depuración', async () => {
  const e = entorno(() => ok('Respuesta pública', { enlaces: [{ instrumento_id: 4803 }],
    depuracion: { resultados_herramientas: ['DATO_PRIVADO'] }, referencias: { filtros: 'FILTRO_PRIVADO' } }))
  await e.enviar('Consulta')
  const guardado = [...e.almacen.values()].join('')
  assert.match(e.nodo('mensajes').innerHTML, /Respuesta pública/)
  assert.match(e.nodo('mensajes').innerHTML, /data-instrumento="4803"/)
  assert.doesNotMatch(guardado, /depuracion|referencias|herramientas|PRIVADO/)
  assert.doesNotMatch(e.llamadas[0].url, /depurar/)
})

test('una respuesta limitada conserva texto y avisos útiles', async () => {
  const e = entorno(() => ok('Acota la consulta.', { estado: 'limite_alcanzado', avisos: ['Periodo recortado.'] }))
  await e.enviar('Consulta amplia')
  assert.match(e.nodo('mensajes').innerHTML, /La consulta no se completó/)
  assert.match(e.nodo('mensajes').innerHTML, /Periodo recortado/)
})

test('migra la sesión antigua, limpia datos técnicos y conserva el ID, fecha y enlaces válidos', async () => {
  const fecha = Date.now() - 60000
  const almacen = new Map([['monitoreo.chat.v1', JSON.stringify({ id: ID, fecha, contextoPendiente: false,
    turnos: [{ mensaje: 'Anterior', revision: 0, resultado: { respuesta: 'Respuesta anterior', estado: 'respuesta',
      avisos: [], referencias: { filtros: 'FILTRO_PRIVADO', seleccion: [{ identificador: null }, { identificador: 6318 }, { identificador: 6318 }] },
      resultados_herramientas: ['DATOS_PRIVADOS'] } }] })]])
  const e = entorno(() => ok(), almacen)
  const guardado = JSON.parse(almacen.get('monitoreo.chat.v1'))
  assert.equal(guardado.fecha, fecha)
  assert.equal(guardado.id, ID)
  assert.deepEqual(guardado.turnos[0].resultado.enlaces, [{ instrumento_id: 6318 }])
  assert.doesNotMatch(JSON.stringify(guardado), /referencias|herramientas|PRIVAD/)
  assert.match(e.nodo('mensajes').innerHTML, /Respuesta anterior/)
  await e.enviar('Continuar')
  assert.equal(e.cuerpo(0).conversacion_id, ID)
})

test('no acepta IDs de enlaces manipulados', async () => {
  const e = entorno(() => ok('Respuesta', { enlaces: [{ instrumento_id: '<img>' }] }))
  await e.enviar('Hola')
  assert.match(e.nodo('mensajes').innerHTML, /respuesta inesperada/)
  assert.doesNotMatch(e.nodo('mensajes').innerHTML, /data-instrumento=/)
})


test('Markdown presenta titulos, negritas, listas anidadas y codigo', async () => {
  const respuesta = 'Alerta **EMERGENCIA** por **OSCILACION**.\n\n### Resumen\n* **Tipo:** OSCILACION\n* Limitaciones:\n  * No prueba causas.\n\n1. Revisar `6318`.\n2. Consultar datos.'
  const e = entorno(() => ok(respuesta))
  await e.enviar('Evaluar')
  const html = e.nodo('mensajes').innerHTML
  assert.match(html, /Alerta <strong>EMERGENCIA<\/strong>/)
  assert.match(html, /<h3>Resumen<\/h3>/)
  assert.match(html, /<ul>[\s\S]*<li><strong>Tipo:<\/strong> OSCILACION/)
  assert.match(html, /Limitaciones:[\s\S]*<ul>[\s\S]*No prueba causas/)
  assert.match(html, /<ol>[\s\S]*<code>6318<\/code>/)
  assert.doesNotMatch(html, /\*\*EMERGENCIA\*\*|### Resumen/)
})

test('tablas y bloques de codigo se presentan sin ejecutar HTML', async () => {
  const e = entorno(() => ok('| Nivel | Cantidad |\n| --- | ---: |\n| **CRITICO** | 42 |\n\n```html\n<img src=x onerror=alert(1)>\n```'))
  await e.enviar('Resumen')
  const html = e.nodo('mensajes').innerHTML
  assert.match(html, /<table>[\s\S]*<th>Nivel<\/th>/)
  assert.match(html, /<td><strong>CRITICO<\/strong><\/td>/)
  assert.match(html, /<pre><code class="language-html">&lt;img/)
  assert.doesNotMatch(html, /<img/)
})

test('Markdown no crea enlaces, imagenes o atributos controlados por el modelo', async () => {
  const e = entorno(() => ok('[Abrir](javascript:alert%281%29) ![Imagen](https://ejemplo.cl/imagen.png)\n\n<a href="javascript:alert(1)" data-instrumento="999">Ficha</a>\n\n<svg onload=alert(1)></svg>', { enlaces: [{ instrumento_id: 6318 }] }))
  await e.enviar('**Texto literal del usuario**')
  const html = e.nodo('mensajes').innerHTML
  assert.match(html, /Abrir Imagen/)
  assert.match(html, /&lt;a href=/)
  assert.match(html, /&lt;svg/)
  assert.doesNotMatch(html, /<a href="javascript|<img|<svg|<a[^>]*999/)
  assert.match(html, /<a href="#app" data-instrumento="6318"/)
  assert.match(html, /\*\*Texto literal del usuario\*\*/)
})

test('la sesion recupera el formato y un fallo del parser usa texto seguro', async () => {
  const almacen = new Map()
  const primero = entorno(() => ok('Texto **importante**'), almacen)
  await primero.enviar('Hola')
  const segundo = entorno(() => ok('<b>Sin parser</b>\nOtra linea'), almacen)
  assert.match(segundo.nodo('mensajes').innerHTML, /Texto <strong>importante<\/strong>/)
  segundo.ejecutar('MARKDOWN_ASISTENTE.parse = () => { throw new Error("fallo controlado") }')
  await segundo.enviar('Otra')
  assert.match(segundo.nodo('mensajes').innerHTML, /&lt;b&gt;Sin parser&lt;\/b&gt;<br>Otra linea/)
})



function arrastrar(e, borde, dx, dy) {
  const panel = e.nodo('panel')
  panel.onpointerdown({ button: 0, pointerType: 'mouse', pointerId: 1, clientX: 800, clientY: 100,
    preventDefault() {}, target: { closest: () => ({ dataset: { bordeChat: borde } }) } })
  panel.onpointermove({ pointerId: 1, clientX: 800 + dx, clientY: 100 + dy })
  panel.onpointerup()
}

test('arrastrar el borde cambia medidas de forma continua sin perder conversacion y recargar usa base', async () => {
  const almacen = new Map()
  const e = entorno(() => ok('Texto conservado'), almacen)
  await e.enviar('Hola')
  e.nodo('abrir').onclick()
  arrastrar(e, 'o', -75, 0)
  assert.equal(e.nodo('panel').style.width, '475px')
  assert.equal(e.nodo('panel').style.left, '725px')
  assert.match(e.nodo('mensajes').innerHTML, /Texto conservado/)
  e.nodo('cerrar').onclick()
  e.nodo('abrir').onclick()
  assert.equal(e.nodo('panel').style.width, '475px')
  const recargado = entorno(() => ok(), almacen)
  assert.equal(recargado.nodo('panel').style.width, undefined)
  assert.equal(recargado.nodo('panel').style.height, undefined)
  assert.match(recargado.nodo('mensajes').innerHTML, /Texto conservado/)
})

test('arrastre respeta minimos, maximos y esquinas dentro de la pantalla', () => {
  const e = entorno(() => ok())
  e.nodo('abrir').onclick()
  arrastrar(e, 'no', -2000, -2000)
  const grande = e.nodo('panel').getBoundingClientRect()
  assert.equal(grande.width, 760)
  assert.equal(grande.top, 16)
  assert.equal(grande.right, 1200)
  assert.equal(grande.bottom, 600)
  arrastrar(e, 'no', 2000, 2000)
  const chico = e.nodo('panel').getBoundingClientRect()
  assert.equal(chico.width, 320)
  assert.equal(chico.height, 380)
  assert.equal(chico.right, 1200)
  assert.equal(chico.bottom, 600)
  assert.equal(e.nodo('panel').atributos['data-redimensionando'], undefined)
})

test('los bordes derecho e inferior siguen el mouse y al cancelar dejan de redimensionar', () => {
  const e = entorno(() => ok())
  e.nodo('abrir').onclick()
  arrastrar(e, 'se', 40, 60)
  assert.equal(e.nodo('panel').style.width, '440px')
  assert.equal(e.nodo('panel').style.height, '560px')
  e.nodo('panel').onpointercancel()
  e.nodo('panel').onpointermove({ pointerId: 1, clientX: 900, clientY: 300 })
  assert.equal(e.nodo('panel').style.width, '440px')
})

test('en telefono se retiran medidas personalizadas y no se permite arrastrar', () => {
  const e = entorno(() => ok())
  e.nodo('abrir').onclick()
  arrastrar(e, 'o', -60, 0)
  e.movil.matches = true
  e.movil.cambiar()
  assert.equal(e.nodo('panel').style.width, undefined)
  arrastrar(e, 'o', -60, 0)
  assert.equal(e.nodo('panel').style.width, undefined)
})

test('cerrar mientras espera permite navegar y notifica cuando termina sin otra peticion', async () => {
  let resolver
  const e = entorno(() => new Promise(resolve => { resolver = resolve }))
  e.nodo('abrir').onclick()
  const pendiente = e.enviar('Estado del instrumento')
  assert.match(e.nodo('mensajes').innerHTML, /asistente-spinner/)
  assert.match(e.nodo('mensajes').innerHTML, /Consultando la información/)
  e.nodo('cerrar').onclick()
  e.navegar('areas', 6319)
  resolver(ok('Listo'))
  await pendiente
  assert.equal(e.llamadas.length, 1)
  assert.equal(e.nodo('panel').hidden, true)
  assert.equal(e.nodo('no-leidos').hidden, false)
  assert.equal(e.nodo('notificacion').hidden, false)
  assert.match(e.nodo('abrir').atributos['aria-label'], /1 mensaje nuevo/)
  assert.doesNotMatch(e.nodo('mensajes').innerHTML, /asistente-spinner/)
  e.nodo('descartar').onclick()
  assert.equal(e.nodo('notificacion').hidden, true)
  assert.equal(e.nodo('no-leidos').hidden, false)
  assert.equal(e.nodo('panel').hidden, true)
  e.nodo('abrir').onclick()
  assert.equal(e.nodo('no-leidos').hidden, true)
  assert.equal(e.nodo('notificacion').hidden, true)
  assert.match(e.nodo('mensajes').innerHTML, /Listo/)
})

test('el aviso desaparece solo y el indicador permanece hasta leer la respuesta', async () => {
  const e = entorno(() => ok())
  await e.enviar('Hola')
  e.vencerAviso()
  assert.equal(e.nodo('notificacion').hidden, true)
  assert.equal(e.nodo('no-leidos').hidden, false)
  assert.equal([...e.temporizadores.values()].some(t => t.ms === 7000), false)
  e.nodo('abrir').onclick()
  assert.equal(e.nodo('no-leidos').hidden, true)
})

test('no notifica respuestas ya visibles y al abrir cancela el aviso pendiente', async () => {
  const e = entorno(() => ok())
  e.nodo('abrir').onclick()
  await e.enviar('Hola')
  assert.equal(e.nodo('no-leidos').hidden, true)
  assert.equal(e.nodo('notificacion').hidden, true)
  e.nodo('cerrar').onclick()
  await e.enviar('Otra')
  assert.equal(e.nodo('notificacion').hidden, false)
  e.nodo('abrir').onclick()
  assert.equal(e.nodo('notificacion').hidden, true)
  assert.equal([...e.temporizadores.values()].some(t => t.ms === 7000), false)
})

test('si falla la consulta cerrada el aviso no afirma que la respuesta esta lista', async () => {
  const e = entorno(() => ({ ok: false, status: 503, json: async () => ({ detail: 'Servicio temporalmente no disponible' }) }))
  await e.enviar('Consulta')
  assert.equal(e.nodo('notificacion-texto').textContent, 'No se pudo completar la consulta')
  assert.match(e.nodo('mensajes').innerHTML, /Reintentar/)
  assert.doesNotMatch(e.nodo('mensajes').innerHTML, /asistente-spinner/)
})

test('en movil abre dialogo y devuelve la navegacion al cerrar o cambiar a escritorio', () => {
  const e = entorno(() => ok())
  e.movil.matches = true
  e.nodo('abrir').onclick()
  assert.equal(e.nodo('panel').atributos['aria-modal'], 'true')
  assert.equal(e.elementos.get('main').inert, true)
  assert.equal(e.elementos.get('.topbar').inert, true)
  e.nodo('cerrar').onclick()
  assert.equal(e.nodo('panel').hidden, true)
  assert.equal(e.elementos.get('main').inert, false)
  assert.equal(e.nodo('panel').atributos['aria-modal'], undefined)
  e.nodo('abrir').onclick()
  e.movil.matches = false
  e.movil.cambiar()
  assert.equal(e.elementos.get('main').inert, false)
  assert.equal(e.nodo('panel').atributos.role, 'region')
})


test('los enlaces muestran TAG escapado y conservan el ID solo para navegar', async () => {
  const e = entorno(() => ok('Instrumento consultado', { enlaces: [{ instrumento_id: 6425, nombre_tag: 'CNN-<FIT>&"' }] }))
  await e.enviar('Consultar')
  const html = e.nodo('mensajes').innerHTML
  assert.match(html, /data-instrumento="6425">CNN-&lt;FIT&gt;&amp;&quot;/)
  assert.doesNotMatch(html, />Instrumento 6425</)
  const guardado = JSON.parse(e.almacen.get('monitoreo.chat.v1'))
  assert.equal(guardado.turnos[0].resultado.enlaces[0].nombre_tag, 'CNN-<FIT>&"')
  e.navegar('areas', 6425)
  assert.match(e.nodo('instrumento').textContent, /CNN-<FIT>/)
  const restaurado = entorno(() => ok(), e.almacen)
  assert.match(restaurado.nodo('mensajes').innerHTML, /CNN-&lt;FIT&gt;/)
})

test('la ficha usa TAG en contexto y sugerencia sin cambiar el ID enviado', async () => {
  const e = entorno(() => ok())
  e.navegar('areas', 6425)
  e.ejecutar('ASISTENTE.actualizarEtiqueta(6425, "CNN-FIT34627.PV")')
  assert.equal(e.nodo('instrumento').textContent, 'CNN-FIT34627.PV · Misma conversación')
  await e.nodo('evaluar').onclick()
  assert.match(e.cuerpo(0).mensaje, /CNN-FIT34627.PV/)
  assert.equal(e.cuerpo(0).contexto.instrumento_id, 6425)
  assert.doesNotMatch(e.cuerpo(0).mensaje, /6425/)
})

test('sin TAG muestra una etiqueta honesta sin reemplazarlo por el ID', async () => {
  const e = entorno(() => ok('Sin etiqueta', { enlaces: [{ instrumento_id: 999 }] }))
  await e.enviar('Consultar')
  assert.match(e.nodo('mensajes').innerHTML, /data-instrumento="999">Sin TAG disponible/)
})


test('bienvenida local al abrir un chat vacio no llama a la API ni crea memoria', () => {
  const e = entorno(() => { throw new Error('No debe consultar') })
  e.nodo('abrir').onclick()
  assert.match(e.nodo('mensajes').innerHTML, /Hola, soy tu asistente de monitoreo/)
  assert.equal(e.llamadas.length, 0)
  assert.equal(e.almacen.size, 0)
  e.nodo('cerrar').onclick()
  e.nodo('abrir').onclick()
  assert.equal(e.llamadas.length, 0)
  assert.equal((e.nodo('mensajes').innerHTML.match(/asistente-bienvenida/g) ?? []).length, 1)
})

test('la bienvenida desaparece al conversar y vuelve al iniciar una conversacion nueva', async () => {
  const e = entorno(() => ok('Respuesta real'))
  e.nodo('abrir').onclick()
  await e.enviar('Consulta de alertas')
  assert.doesNotMatch(e.nodo('mensajes').innerHTML, /asistente-bienvenida/)
  assert.match(e.nodo('mensajes').innerHTML, /Respuesta real/)
  e.nodo('nueva').onclick()
  assert.match(e.nodo('mensajes').innerHTML, /asistente-bienvenida/)
  assert.equal(e.llamadas.length, 1)
  const datos = JSON.parse(e.almacen.get('monitoreo.chat.v1'))
  assert.deepEqual(datos.turnos, [])
  assert.equal(datos.id, null)
})

test('conserva y restaura los 50 enlaces ordenados sin recortarlos a veinte', async () => {
  const enlaces = Array.from({ length: 50 }, (_, i) => ({ instrumento_id: i + 1, nombre_tag: 'TAG-' + (i + 1) }))
  const e = entorno(() => ok('Coincidencia principal y otras relacionadas', { enlaces }))
  await e.enviar('Buscar instrumentos relacionados')
  const guardado = JSON.parse(e.almacen.get('monitoreo.chat.v1'))
  assert.equal(guardado.turnos[0].resultado.enlaces.length, 50)
  assert.equal(guardado.turnos[0].resultado.enlaces[0].nombre_tag, 'TAG-1')
  assert.equal(guardado.turnos[0].resultado.enlaces[49].nombre_tag, 'TAG-50')
  assert.equal((e.nodo('mensajes').innerHTML.match(/data-instrumento=/g) || []).length, 50)
  const restaurado = entorno(() => ok(), e.almacen)
  assert.equal((restaurado.nodo('mensajes').innerHTML.match(/data-instrumento=/g) || []).length, 50)
})

test('los TAG verificados enlazan dentro del texto y código y se repiten en el listado', async () => {
  const tag='CNN-3400-BallMill_1.RUN'
  const e=entorno(() => ok('Molino: `'+tag+'`. También '+tag+'; desconocido CNN-FAKE.RUN.',
    { enlaces:[{instrumento_id:9329,nombre_tag:tag}] }))
  await e.enviar('¿Están en servicio?')
  const html=e.nodo('mensajes').innerHTML
  assert.equal((html.match(/data-instrumento="9329"/g)||[]).length,3)
  assert.ok(html.includes('<code>'+tag+'</code></a>'))
  assert.ok(!html.includes('data-instrumento="undefined"'))
  assert.ok(html.includes('CNN-FAKE.RUN'))
})

test('enlaces de TAG no permiten URL del modelo, coincidencias parciales ni ID ambiguo', async () => {
  const e=entorno(() => ok('`TAG.RUN` TAG.RUN.EXTRA [TAG.RUN](javascript:alert(1))',
    {enlaces:[{instrumento_id:1,nombre_tag:'TAG.RUN'},{instrumento_id:2,nombre_tag:'TAG.RUN'}]}))
  await e.enviar('Consultar')
  const html=e.nodo('mensajes').innerHTML
  assert.ok(!html.includes('href="javascript:'))
  const respuesta=html.split('asistente-respuesta')[1].split('</div>')[0]
  assert.ok(!respuesta.includes('data-instrumento='))
})


test('observaciones aparecen debajo de Ver instrumentos y enlazan la ficha verificada', async () => {
  const e = entorno(() => ok('Instrumento revisado', {
    enlaces: [{ instrumento_id: 7, nombre_tag: 'CNN-LIT123.PV' }],
    observaciones: [{ instrumento_id: 7, nombre_tag: 'ETIQUETA AJENA', mensajes: ['El TAG indica nivel y la descripción indica flujo.'] }]
  }))
  await e.enviar('Revisa este instrumento')
  const html = e.nodo('mensajes').innerHTML
  assert.ok(html.indexOf('<h4>Observaciones</h4>') > html.indexOf('Ver instrumentos'))
  assert.equal((html.match(/data-instrumento="7"/g) || []).length, 2)
  assert.ok(!html.includes('ETIQUETA AJENA'))
  await e.nodo('mensajes').onclick({ target: { closest: selector => selector === 'a[data-instrumento]' ? { dataset: { instrumento: '7' } } : null }, preventDefault() {} })
  assert.deepEqual(e.abiertas, [7])
})

test('sin inconsistencias no muestra Observaciones y sesiones previas siguen funcionando', async () => {
  for (const observaciones of [undefined, [], [{ instrumento_id: 99, mensajes: ['Fuera de alcance'] }]]) {
    const e = entorno(() => ok('Sin inconsistencias', { enlaces: [{ instrumento_id: 7, nombre_tag: 'TAG-7' }], observaciones }))
    await e.enviar('Consulta')
    assert.ok(!e.nodo('mensajes').innerHTML.includes('<h4>Observaciones</h4>'))
  }
})

test('observaciones escapan HTML y se conservan como campos públicos al restaurar sesión', async () => {
  const almacen = new Map()
  const e = entorno(() => ok('Respuesta', {
    enlaces: [{ instrumento_id: 7, nombre_tag: 'TAG-7' }],
    observaciones: [{ instrumento_id: 7, mensajes: ['<script>alert(1)</script>', 'Revisar unidad.'], secreto: 'NO GUARDAR' }]
  }), almacen)
  await e.enviar('Consulta')
  assert.ok(e.nodo('mensajes').innerHTML.includes('&lt;script&gt;'))
  assert.ok(!e.nodo('mensajes').innerHTML.includes('<script>'))
  assert.ok(!almacen.get('monitoreo.chat.v1').includes('NO GUARDAR'))
  const restaurado = entorno(() => ok(), almacen)
  assert.ok(restaurado.nodo('mensajes').innerHTML.includes('<h4>Observaciones</h4>'))
  assert.ok(restaurado.nodo('mensajes').innerHTML.includes('Revisar unidad.'))
})

test('observaciones acotan instrumentos y mensajes sin aceptar referencias fuera de enlaces', async () => {
  const enlaces = Array.from({length:50}, (_,i) => ({ instrumento_id:i+1, nombre_tag:'TAG-'+(i+1) }))
  const observaciones = Array.from({length:60}, (_,i) => ({ instrumento_id:i+1, mensajes:Array(10).fill('Revisar') }))
  const e = entorno(() => ok('Respuesta', { enlaces, observaciones }))
  await e.enviar('Consulta')
  const guardado = JSON.parse(e.almacen.get('monitoreo.chat.v1')).turnos[0].resultado.observaciones
  assert.equal(guardado.length,50)
  assert.equal(guardado[0].mensajes.length,6)
})


const serieTendencia = (extra = {}) => ({ instrumento_id:42, nombre_tag:'TAG-42', unidad:'%',
  desde:'2026-12-01T12:00:00Z', hasta:'2026-12-01T13:00:00Z', interpolacion:'lineal', avisos:[],
  puntos:[{fecha:'2026-12-01T12:00:00Z',valor:-2},{fecha:'2026-12-01T12:20:00Z',valor:null},{fecha:'2026-12-01T13:00:00Z',valor:0}], ...extra })
const abrirTendencia = e => (e.nodo('panel').hidden=false, e.ejecutar('TENDENCIAS_CHAT.alternar(0, {enlaces:[{instrumento_id:42,nombre_tag:"TAG-42"}],tendencias:[{instrumento_id:42,desde:"2026-12-01T12:00:00Z",hasta:"2026-12-01T13:00:00Z"}]})'))

test('tendencia se consulta al abrir, conserva cero y huecos y no guarda series en sesión', async () => {
  const e=entorno(url => url.includes('/tendencia?') ? {ok:true,json:async()=>serieTendencia()} : ok('Instrumento',{enlaces:[{instrumento_id:42,nombre_tag:'TAG-42'}]}))
  await e.enviar('Dame la tendencia de TAG-42')
  assert.equal(e.llamadas.length,1)
  assert.match(e.nodo('mensajes').innerHTML,/Ver tendencia/)
  e.ejecutar('globalThis.opcionesGrafico=[];globalThis.eliminados=0;globalThis.echarts={init:()=>({setOption:o=>opcionesGrafico.push(o),dispose:()=>eliminados++})}')
  await abrirTendencia(e)
  assert.match(e.llamadas[1].url,/instrumento\/42\/tendencia\?desde=/)
  assert.equal(e.ejecutar('opcionesGrafico[0].series[0].connectNulls'),false)
  assert.deepEqual(Array.from(e.ejecutar('opcionesGrafico[0].series[0].data.map(p=>p[1])')),[-2,null,0])
  assert.doesNotMatch([...e.almacen.values()].join(''),/puntos|2026-12-01T12:20/)
  e.ejecutar('TENDENCIAS_CHAT.cerrar()')
  assert.equal(e.ejecutar('eliminados'),1)
  assert.equal(e.elementos.get('tendencia-0-42-panel').hidden,true)
})

test('tendencia usa el período analizado y descarta una respuesta después de cerrar', async () => {
  let resolver
  const e=entorno(()=>new Promise(r=>{resolver=r}))
  e.nodo('panel').hidden=false
  const pendiente=e.ejecutar('TENDENCIAS_CHAT.alternar(0,{enlaces:[{instrumento_id:42}],tendencias:[{instrumento_id:42,desde:"2026-12-01T09:00:00-03:00",hasta:"2026-12-01T10:00:00-03:00"}]})')
  assert.match(e.llamadas[0].url,/desde=2026-12-01T12%3A00%3A00.000Z/)
  e.ejecutar('TENDENCIAS_CHAT.cerrar()')
  assert.equal(e.llamadas[0].opciones.signal.aborted,true)
  resolver({ok:true,json:async()=>serieTendencia()})
  await pendiente
  assert.equal(e.elementos.get('tendencia-0-42-panel').hidden,true)
  assert.equal(e.elementos.get('tendencia-0-42-grafico').hidden,true)
})

test('serie vacía y fallo de red tienen mensajes distintos sin gráfico inventado', async () => {
  const e=entorno(()=>({ok:true,json:async()=>serieTendencia({puntos:[]})}))
  e.ejecutar('globalThis.opcionesVacio=[];globalThis.echarts={init:()=>({setOption:o=>opcionesVacio.push(o),dispose:()=>{}})}')
  await abrirTendencia(e)
  assert.equal(e.elementos.get('tendencia-0-42-grafico').hidden,false)
  assert.equal(e.ejecutar('opcionesVacio[0].graphic.invisible'),false)
  assert.equal(e.ejecutar('opcionesVacio[0].graphic.style.text'),'Sin datos disponibles')
  assert.equal(e.ejecutar('opcionesVacio[0].series[0].data.length'),0)
  const fallo=entorno(()=>{throw new TypeError('red')})
  await abrirTendencia(fallo)
  assert.match(fallo.elementos.get('tendencia-0-42-estado').textContent,/No se pudo cargar.*automáticamente/)
})

test('cliente rechaza instrumentos ajenos y puntos inválidos', async () => {
  for (const extra of [{instrumento_id:99},{puntos:[{fecha:'2026-12-01T12:00:00Z',valor:'3'}]},
    {puntos:[{fecha:'2026-12-01T11:00:00Z',valor:1}]}]) {
    const e=entorno(()=>({ok:true,json:async()=>serieTendencia(extra)}))
    await assert.rejects(e.ejecutar('cargarTendenciaAsistente(42)'),/válid/)
  }
})


test('solo peticiones explícitas ofrecen gráficos, también tras recuperar sesión', async () => {
  for (const mensaje of ['Dame TAG-42','Dame las alertas de temperatura','Analiza el instrumento','Información sin gráfico','No quiero una tendencia']) {
    const e=entorno(()=>ok('Respuesta',{enlaces:[{instrumento_id:42,nombre_tag:'TAG-42'}]}))
    await e.enviar(mensaje)
    assert.doesNotMatch(e.nodo('mensajes').innerHTML,/Ver tendencia/)
    const restaurado=entorno(()=>ok(),e.almacen)
    assert.doesNotMatch(restaurado.nodo('mensajes').innerHTML,/Ver tendencia/)
  }
  const e=entorno(()=>ok())
  for (const m of ['Muéstrame un gráfico','Grafica este instrumento','Su tendencia','Dame una secuencia de la alerta','Serie de tiempo del sensor','Serie temporal']) {
    assert.equal(e.ejecutar(`TENDENCIAS_CHAT.solicitada(${JSON.stringify(m)})`),true,m)
  }
})

test('dos instrumentos tienen gráficos independientes, sin selectores y sin cerrar el primero', async () => {
  const e=entorno(url=>({ok:true,json:async()=>serieTendencia({instrumento_id:url.includes('/43/')?43:42})}))
  const html=e.ejecutar('TENDENCIAS_CHAT.html([{instrumento_id:42,nombre_tag:"TAG-42"},{instrumento_id:43,nombre_tag:"TAG-43"}],0,"Gráficos de ambos instrumentos")')
  assert.equal((html.match(/data-ver-tendencia=/g)||[]).length,2)
  assert.doesNotMatch(html,/<select/)
  e.ejecutar('globalThis.creados=0;globalThis.eliminados=0;globalThis.echarts={init:()=>{creados++;return {setOption:()=>{},dispose:()=>eliminados++}}}')
  e.nodo('panel').hidden=false
  await e.ejecutar('TENDENCIAS_CHAT.alternar(0,{enlaces:[{instrumento_id:42},{instrumento_id:43}]},42)')
  await e.ejecutar('TENDENCIAS_CHAT.alternar(0,{enlaces:[{instrumento_id:42},{instrumento_id:43}]},43)')
  assert.equal(e.ejecutar('creados'),2)
  assert.equal(e.ejecutar('eliminados'),0)
  assert.equal(e.elementos.get('tendencia-0-42-panel').hidden,false)
  assert.equal(e.elementos.get('tendencia-0-43-panel').hidden,false)
  e.ejecutar('TENDENCIAS_CHAT.cerrar()')
  assert.equal(e.ejecutar('eliminados'),2)
})


test('gráfico simple muestra solo fecha y horas extremas, con valores y signo originales', async () => {
  const e=entorno(()=>({ok:true,json:async()=>serieTendencia()}))
  e.ejecutar('globalThis.opciones=[];globalThis.echarts={init:()=>({setOption:o=>opciones.push(o),dispose:()=>{}})}')
  await abrirTendencia(e)
  assert.equal(e.elementos.get('tendencia-0-42-estado').textContent,'01-12-2026')
  assert.equal(e.elementos.get('tendencia-0-42-inicio').textContent,'09:00:00')
  assert.equal(e.elementos.get('tendencia-0-42-medio').textContent,'09:30:00')
  assert.equal(e.elementos.get('tendencia-0-42-fin').textContent,'10:00:00')
  assert.equal(e.ejecutar('opciones[0].yAxis.inverse'),false)
  assert.equal(e.ejecutar('opciones[0].xAxis.axisLabel.show'),false)
  assert.equal(e.ejecutar('opciones[0].series[0].data[0][1]'),-2)
  assert.doesNotMatch(e.elementos.get('tendencia-0-42-estado').textContent,/puntos|Santiago|%/)
  assert.match(e.elementos.get('tendencia-0-42-panel').innerHTML,/<details[^>]*><summary>Sobre los datos/)
})


const tickTendencia = async e => {
  const entrada=[...e.temporizadores.entries()].find(([,t])=>t.ms===5000)
  assert.ok(entrada,'Falta temporizador de tendencia')
  e.temporizadores.delete(entrada[0])
  await entrada[1].callback()
}

test('tendencia abierta renueva cada cinco segundos sin recrear el gráfico y cierre elimina monitoreo', async () => {
  let valor=1
  const e=entorno(()=>({ok:true,json:async()=>serieTendencia({puntos:[{fecha:'2026-12-01T12:00:00Z',valor:valor++}]})}))
  e.ejecutar('globalThis.creados=0;globalThis.opciones=[];globalThis.echarts={init:()=>{creados++;return {setOption:o=>opciones.push(o),dispose:()=>{}}}}')
  await abrirTendencia(e)
  await tickTendencia(e)
  assert.equal(e.llamadas.length,2)
  assert.equal(e.ejecutar('creados'),1)
  assert.equal(e.ejecutar('opciones.findLast(o=>o.series?.[0]?.data).series[0].data[0][1]'),2)
  const tardio=[...e.temporizadores.values()].find(t=>t.ms===5000).callback
  await abrirTendencia(e)
  assert.equal([...e.temporizadores.values()].filter(t=>t.ms===5000).length,0)
  await tardio()
  assert.equal(e.llamadas.length,2)
})

test('cerrar el chatbot cancela consulta pendiente y no reanuda monitoreo al volver a abrirlo', async () => {
  let resolver, ronda=0
  const e=entorno(()=>++ronda===1?{ok:true,json:async()=>serieTendencia()}:new Promise(r=>resolver=r))
  await abrirTendencia(e)
  const pendiente=tickTendencia(e)
  assert.equal([...e.temporizadores.values()].filter(t=>t.ms===5000).length,0)
  e.nodo('cerrar').onclick()
  assert.equal(e.llamadas[1].opciones.signal.aborted,true)
  resolver({ok:true,json:async()=>serieTendencia()})
  await pendiente
  e.nodo('abrir').onclick()
  assert.equal([...e.temporizadores.values()].filter(t=>t.ms===5000).length,0)
  assert.equal(e.elementos.get('tendencia-0-42-panel').hidden,true)
})

test('chat cerrado o DOM retirado no generan consultas aunque sobreviva un callback', async () => {
  for (const retirar of [false,true]) {
    const e=entorno(()=>({ok:true,json:async()=>serieTendencia({puntos:[]})}))
    await abrirTendencia(e)
    if (retirar) e.elementos.get('tendencia-0-42-panel').isConnected=false
    else e.nodo('panel').hidden=true
    await tickTendencia(e)
    assert.equal(e.llamadas.length,1)
    assert.equal([...e.temporizadores.values()].filter(t=>t.ms===5000).length,0)
  }
})

test('cerrar una tendencia no detiene la otra y los errores se reintentan sin acumular temporizadores', async () => {
  let fallar=false
  const e=entorno(url=>fallar?{ok:false,status:503,json:async()=>({detail:'Sin conexión'})}:{ok:true,json:async()=>serieTendencia({instrumento_id:url.includes('/43/')?43:42})})
  await abrirTendencia(e)
  await e.ejecutar('TENDENCIAS_CHAT.alternar(0,{enlaces:[{instrumento_id:43}]},43)')
  assert.equal([...e.temporizadores.values()].filter(t=>t.ms===5000).length,2)
  await abrirTendencia(e)
  assert.equal([...e.temporizadores.values()].filter(t=>t.ms===5000).length,1)
  fallar=true
  await tickTendencia(e)
  assert.match(e.elementos.get('tendencia-0-43-estado').textContent,/automáticamente/)
  assert.equal([...e.temporizadores.values()].filter(t=>t.ms===5000).length,1)
  e.ejecutar('TENDENCIAS_CHAT.cerrar()')
})


test('tendencia actual usa intervalo móvil aunque el análisis haya devuelto fechas concretas', () => {
  const e=entorno(()=>ok())
  const ref={enlaces:[{instrumento_id:42}],tendencias:[{instrumento_id:42,desde:'2026-12-02T18:00:00Z',hasta:'2026-12-02T19:00:00Z'}]}
  for (const mensaje of ['dame la tendencia del TAG-42','Muéstrame su tendencia de la última hora','grafica ahora']) {
    assert.equal(e.ejecutar(`TENDENCIAS_CHAT.periodoPara(${JSON.stringify(ref)},42,${JSON.stringify(mensaje)}).minutos`),60)
  }
  for (const mensaje of ['gráfico de ayer','tendencia del 2026-12-02','serie entre 10:00 y 11:00','gráfico del episodio 123','tendencia del 2 de diciembre']) {
    assert.equal(e.ejecutar(`TENDENCIAS_CHAT.periodoPara(${JSON.stringify(ref)},42,${JSON.stringify(mensaje)}).hasta`),ref.tendencias[0].hasta)
  }
})

test('metadatos del backend gobiernan período y sobreviven proyección sin trazas', () => {
  const e=entorno(()=>ok())
  const base={instrumento_id:42,desde:'2026-12-02T18:00:00Z',hasta:'2026-12-02T19:00:00Z'}
  const consultar=(periodo,mensaje)=>e.ejecutar(`TENDENCIAS_CHAT.periodoPara({tendencias:proyectarTendenciasAsistente(${JSON.stringify([{...base,periodo,interno:'secreto'}])},[{instrumento_id:42}])},42,${JSON.stringify(mensaje)})`)
  assert.equal(consultar({tipo:'relativo',minutos:60},'gráfico del episodio 123').minutos,60)
  assert.equal(Date.parse(consultar({tipo:'fijo',desde:base.desde,hasta:base.hasta},'grafica ahora').hasta),Date.parse(base.hasta))
  const proyectado=e.ejecutar(`proyectarTendenciasAsistente(${JSON.stringify([{...base,periodo:{tipo:'relativo',minutos:15},interno:'secreto'}])},[{instrumento_id:42}])`)
  assert.equal(proyectado[0].periodo.minutos,15)
  assert.equal(proyectado[0].interno,undefined)
  for (const periodo of [{tipo:'relativo',minutos:0},{tipo:'relativo',minutos:721},{tipo:'fijo',desde:base.desde,hasta:'2026-12-02T20:00:00Z'}]) {
    assert.equal(e.ejecutar(`proyectarTendenciasAsistente(${JSON.stringify([{...base,periodo}])},[{instrumento_id:42}]).length`),0)
  }
})

test('vista de detalle conserva datos completos y el eje avanza sin inventar puntos', async () => {
  const desde=Date.parse('2026-12-02T17:30:00Z'), hasta=desde+3600000
  const puntos=Array.from({length:721},(_,i)=>({fecha:new Date(desde+i*5000).toISOString(),valor:i}))
  const e=entorno(()=>({ok:true,json:async()=>serieTendencia({desde:new Date(desde).toISOString(),hasta:new Date(hasta).toISOString(),puntos})}))
  e.nodo('panel').hidden=false
  e.ejecutar(`Date.now=()=>${hasta}; globalThis.opciones=[];globalThis.echarts={init:()=>({setOption:o=>opciones.push(o),dispose:()=>{}})}`)
  await e.ejecutar('TENDENCIAS_CHAT.alternar(0,{enlaces:[{instrumento_id:42}],tendencias:[{instrumento_id:42,desde:"2026-12-02T17:30:00Z",hasta:"2026-12-02T18:30:00Z"}]},42,"dame la tendencia de TAG-42")')
  assert.match(e.llamadas[0].url,/minutos=60$/)
  assert.equal(e.ejecutar('opciones.findLast(o=>o.series?.[0]?.data).series[0].data.length'),61)
  assert.equal(e.ejecutar('opciones.findLast(o=>o.series?.[0]?.data).series[0].markPoint.data[0].coord[1]'),720)
  assert.equal(e.elementos.get('tendencia-0-42-inicio').textContent,'15:25:00')
  const reloj=[...e.temporizadores.entries()].find(([,t])=>t.ms===1000)
  assert.ok(reloj)
  e.temporizadores.delete(reloj[0])
  e.ejecutar(`Date.now=()=>${hasta+1000}`)
  reloj[1].callback()
  assert.equal(e.elementos.get('tendencia-0-42-fin').textContent,'15:30:01')
  assert.equal(e.ejecutar('opciones.findLast(o=>o.series?.[0]?.data).series[0].data.at(-1)[0]'),hasta)
  assert.equal(e.llamadas.length,1)
  e.elementos.get('tendencia-0-42-detalle').onclick()
  assert.equal(e.ejecutar('opciones.findLast(o=>o.series?.[0]?.data).series[0].data.length'),721)
  assert.equal(e.llamadas.length,1)
  e.ejecutar('TENDENCIAS_CHAT.cerrar()')
  assert.equal([...e.temporizadores.values()].filter(t=>t.ms===1000||t.ms===5000).length,0)
})

test('nuevo punto actualiza el extremo de la curva al siguiente ciclo de monitoreo', async () => {
  let ronda=0
  const fin=Date.parse('2026-12-02T18:30:00Z')
  const e=entorno(()=>{const t=fin+5000*ronda++;return {ok:true,json:async()=>serieTendencia({desde:new Date(t-3600000).toISOString(),hasta:new Date(t).toISOString(),puntos:[{fecha:new Date(t).toISOString(),valor:ronda}]})}})
  e.nodo('panel').hidden=false
  e.ejecutar(`Date.now=()=>${fin};globalThis.opciones=[];globalThis.echarts={init:()=>({setOption:o=>opciones.push(o),dispose:()=>{}})}`)
  await e.ejecutar('TENDENCIAS_CHAT.alternar(0,{enlaces:[{instrumento_id:42}]},42,"gráfico actual")')
  e.ejecutar(`Date.now=()=>${fin+5000}`)
  await tickTendencia(e)
  assert.equal(e.ejecutar('opciones.findLast(o=>o.series?.[0]?.data).series[0].data.at(-1)[0]'),fin+5000)
  assert.equal(e.ejecutar('opciones.findLast(o=>o.series?.[0]?.data).series[0].data.at(-1)[1]'),2)
  assert.equal(e.elementos.get('tendencia-0-42-fin').textContent,'15:30:05')
  e.ejecutar('TENDENCIAS_CHAT.cerrar()')
})


test('tendencia con solo ceros dibuja línea y marcador en cero', async () => {
  const e=entorno(()=>({ok:true,json:async()=>serieTendencia({puntos:[{fecha:'2026-12-01T12:00:00Z',valor:0},{fecha:'2026-12-01T13:00:00Z',valor:0}]})}))
  e.ejecutar('globalThis.opcionesCero=[];globalThis.echarts={init:()=>({setOption:o=>opcionesCero.push(o),dispose:()=>{}})}')
  await abrirTendencia(e)
  assert.equal(e.elementos.get('tendencia-0-42-grafico').hidden,false)
  assert.equal(e.ejecutar('opcionesCero[0].series[0].data.every(p=>p[1]===0)'),true)
  assert.equal(e.ejecutar('opcionesCero[0].series[0].markPoint.data[0].coord[1]'),0)
  assert.equal(e.ejecutar('opcionesCero[0].graphic.invisible'),true)
  assert.equal(e.ejecutar('opcionesCero[0].yAxis.min'),-1)
  e.ejecutar('TENDENCIAS_CHAT.cerrar()')
})

test('tendencia sin valores conserva recuadro, ejes, horas y botones compactos sin inventar ceros', async () => {
  const e=entorno(()=>({ok:true,json:async()=>serieTendencia({puntos:[{fecha:'2026-12-01T12:00:00Z',valor:null},{fecha:'2026-12-01T13:00:00Z',valor:null}]})}))
  e.ejecutar('globalThis.opcionesNulas=[];globalThis.echarts={init:()=>({setOption:o=>opcionesNulas.push(o),dispose:()=>{}})}')
  await abrirTendencia(e)
  assert.equal(e.elementos.get('tendencia-0-42-grafico').hidden,false)
  assert.equal(e.elementos.get('tendencia-0-42-horas').hidden,false)
  assert.equal(e.ejecutar('opcionesNulas[0].series[0].data.every(p=>p[1]===null)'),true)
  assert.equal(e.ejecutar('opcionesNulas[0].series[0].markPoint.data.length'),0)
  assert.equal(e.ejecutar('opcionesNulas[0].graphic.invisible'),false)
  assert.match(e.elementos.get('tendencia-0-42-panel').innerHTML,/asistente-tendencia-acciones.*id="tendencia-0-42-detalle".*id="tendencia-0-42-consultar"/)
  e.ejecutar('TENDENCIAS_CHAT.cerrar()')
})
