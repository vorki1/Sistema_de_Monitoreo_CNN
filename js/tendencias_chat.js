// Gráficos independientes por instrumento, solo ante una petición explícita. Nunca guarda series en sessionStorage ni llama al LLM.
const TENDENCIAS_CHAT = (() => {
  const activas = new Map()
  const nodo = (indice, nombre) => document.getElementById(`tendencia-${indice}-${nombre}`)
  const dia = valor => new Date(valor).toLocaleDateString('es-CL', {timeZone:'America/Santiago'})
  const hora = valor => new Date(valor).toLocaleTimeString('es-CL', {timeZone:'America/Santiago',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})
  const fecha = valor => new Date(valor).toLocaleString('es-CL', { timeZone:'America/Santiago' })
  const visible = a => activas.get(a.clave) === a && !a.panel.hidden && a.panel.isConnected !== false && document.getElementById('asistente-panel')?.hidden !== true
  function soltarDatos(a) {
    clearTimeout(a.reloj)
    a.reloj = null
    clearTimeout(a.timer)
    a.timer = null
    a.controller?.abort()
    a.grafico?.dispose()
    a.resize?.disconnect()
    a.tema?.disconnect()
    a.grafico = a.resize = a.tema = null
  }
  function cerrarUna(a) {
    soltarDatos(a)
    a.panel.hidden = true
    a.boton.textContent = 'Ver tendencia'
    a.boton.setAttribute('aria-expanded', 'false')
    activas.delete(a.clave)
  }
  function cerrar() { for (const a of activas.values()) cerrarUna(a) }
  function solicitada(mensaje) {
    const texto = String(mensaje || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    const termino = '(?:graficos?|graficas?|graficar|grafica(?:me)?|tendencias?|secuencias?|series? (?:de )?tiempo|series? temporal(?:es)?)'
    if (new RegExp('\\b(?:sin|no(?: quiero| necesito| muestres| incluyas| pongas| me des)?)\\s+(?:(?:un|una|el|la|los|las|ningun|ninguna)\\s+)?'+termino+'\\b').test(texto)) return false
    return new RegExp('\\b'+termino+'\\b').test(texto)
  }
  // Los botones aparecen si la pregunta pide un gráfico o si el chatbot preparó tendencias para la respuesta.
  // Con tendencias preparadas, solo esos instrumentos llevan botón; el resto de los enlaces solo abre la ficha.
  function html(enlaces, indice, mensaje, tendencias) {
    const conTendencia = Array.isArray(tendencias) && tendencias.length ? new Set(tendencias.map(t => t.instrumento_id)) : null
    if (!Array.isArray(enlaces) || !(conTendencia || solicitada(mensaje))) return ''
    return enlaces.filter(e => !conTendencia || conTendencia.has(e.instrumento_id)).map(e => {
      const clave = `${indice}-${e.instrumento_id}`
      return `<div class="asistente-tendencia"><div class="asistente-tendencia-cabecera"><strong>${textoHTML(e.nombre_tag || 'Sin TAG disponible')}</strong><button type="button" class="btn-accion" id="tendencia-${clave}-boton" data-ver-tendencia="${indice}" data-tendencia-instrumento="${e.instrumento_id}" aria-label="Ver tendencia de ${textoHTML(e.nombre_tag || 'instrumento')}" aria-expanded="false" aria-controls="tendencia-${clave}-panel">Ver tendencia</button></div><section id="tendencia-${clave}-panel" aria-label="Tendencia del instrumento" hidden></section></div>`
    }).join('')
  }
  function aplicarTema(a) {
    if (!a.grafico) return
    const css = typeof getComputedStyle === 'function' ? getComputedStyle(document.documentElement) : null
    const color = (nombre, alternativa) => css?.getPropertyValue(nombre).trim() || alternativa
    const texto = color('--texto','#dce8ef'), borde = color('--gris-borde','#415568')
    a.grafico.setOption({ textStyle:{color:texto},graphic:{id:'sin-datos',style:{fill:texto}},
      tooltip:{backgroundColor:color('--superficie','#1c2e40'),borderColor:borde,textStyle:{color:texto}},
      xAxis:{axisLabel:{color:texto},axisLine:{lineStyle:{color:borde}}},
      yAxis:{axisLabel:{color:texto},nameTextStyle:{color:texto},splitLine:{lineStyle:{color:borde}}},
      series:[{lineStyle:{color:color('--azul-principal','#78baff')},itemStyle:{color:color('--azul-principal','#78baff')}}] })
  }
  function periodoPara(resultado, id, mensaje) {
    const ref = (resultado.tendencias || []).find(t => t.instrumento_id === id)
    if (!ref) return {minutos:60}
    if (ref.periodo?.tipo === 'relativo') return {minutos:ref.periodo.minutos}
    if (ref.periodo?.tipo === 'fijo') return {desde:ref.periodo.desde,hasta:ref.periodo.hasta}
    if (mensaje === undefined) return {desde:ref.desde,hasta:ref.hasta}
    const texto = String(mensaje).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    const pasado = /\b(?:ayer|anteayer|anoche|pasad[oa]s?|episodio|cerrad[oa]s?|finalizad[oa]s?)\b|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b|\b\d{1,2}:\d{2}\b|\b\d{1,2} de [a-z]+|\b(?:el|del) (?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/
    if (pasado.test(texto)) return {desde:ref.desde,hasta:ref.hasta}
    return {minutos:Math.max(1,Math.min(720,Math.ceil((Date.parse(ref.hasta)-Date.parse(ref.desde))/60000)))}
  }
  function limites(a) {
    const d = a.datos
    const hasta = a.movil ? Date.now() : Date.parse(d.hasta)
    const desde = a.detalle ? Math.max(hasta-300000, a.movil ? hasta-a.periodo.minutos*60000 : Date.parse(d.desde))
      : a.movil ? hasta-a.periodo.minutos*60000 : Date.parse(d.desde)
    return {desde,hasta}
  }
  function avanzar(a) {
    if (!visible(a) || !a.datos || !a.grafico) return
    const {desde,hasta} = limites(a)
    a.grafico.setOption({xAxis:{min:desde,max:hasta}})
    nodo(a.indice,'inicio').textContent = hora(desde)
    nodo(a.indice,'medio').textContent = hora((desde+hasta)/2)
    nodo(a.indice,'fin').textContent = hora(hasta)
  }
  function iniciarReloj(a) {
    if (!a.movil || a.reloj) return
    a.reloj = setTimeout(() => {
      a.reloj = null
      if (!visible(a)) return
      avanzar(a)
      iniciarReloj(a)
    },1000)
  }
  function pintar(a) {
    const datos = a.datos
    const grafico = nodo(a.indice,'grafico')
    const {desde,hasta} = limites(a)
    const puntos = a.detalle ? datos.puntos.filter(p => p[0] >= desde && p[0] <= hasta) : datos.puntos
    const ultimo = puntos.findLast(p => p[1] !== null)
    const valores = puntos.filter(p => p[1] !== null)
    const soloCeros = valores.length > 0 && valores.every(p => p[1] === 0)
    nodo(a.indice,'titulo').textContent = datos.nombre_tag || 'Sin TAG disponible'
    nodo(a.indice,'estado').textContent = dia(desde) === dia(hasta) ? dia(desde) : `${dia(desde)} – ${dia(hasta)}`
    nodo(a.indice,'avisos').textContent = 'Los datos vienen directamente desde la plataforma Metris.'
    const boton = nodo(a.indice,'detalle')
    boton.hidden = Date.parse(datos.hasta)-Date.parse(datos.desde) <= 300000
    boton.textContent = a.detalle ? 'Ver todo' : 'Ver últimos 5 min'
    if (typeof echarts === 'undefined') throw new Error('No se pudo cargar la biblioteca del gráfico.')
    grafico.hidden = false
    nodo(a.indice,'horas').hidden = false
    const nuevo = !a.grafico
    if (nuevo) a.grafico = echarts.init(grafico)
    a.grafico.setOption({animation:false,
      tooltip:{trigger:'axis',renderMode:'richText',axisPointer:{type:'cross',label:{show:false}},
        formatter:items => { const p=items[0]?.value; return p ? `${fecha(p[0])}\n${p[1] ?? 'Sin dato'} ${datos.unidad || ''}` : '' }},
      grid:{left:12,right:12,top:28,bottom:5,containLabel:true},
      xAxis:{type:'time',min:desde,max:hasta,axisLabel:{show:false},axisTick:{show:false}},
      yAxis:{type:'value',inverse:false,scale:true,min:soloCeros ? -1 : null,max:soloCeros ? 1 : null,splitNumber:3,axisLabel:{fontSize:10},name:datos.unidad || ''},
      graphic:{id:'sin-datos',type:'text',left:'center',top:'middle',silent:true,invisible:Boolean(ultimo),style:{text:'Sin datos disponibles',fill:'#9aabbc',font:'12px sans-serif'}},
      series:[{type:'line',name:datos.nombre_tag || 'Valor',showSymbol:puntos.length===1,connectNulls:false,data:puntos,
        markPoint:{silent:true,symbol:'circle',symbolSize:6,label:{show:false},data:ultimo ? [{coord:ultimo}] : []}}]})
    if (nuevo) aplicarTema(a)
    if (nuevo && typeof ResizeObserver !== 'undefined') { a.resize = new ResizeObserver(() => a.grafico?.resize()); a.resize.observe(grafico) }
    if (nuevo && typeof MutationObserver !== 'undefined' && document.documentElement) { a.tema = new MutationObserver(() => aplicarTema(a)); a.tema.observe(document.documentElement,{attributes:true,attributeFilter:['class','data-theme']}) }
    avanzar(a)
    iniciarReloj(a)
  }
  async function cargar(a) {
    if (!visible(a) || a.cargando) return
    clearTimeout(a.timer)
    a.timer = null
    a.cargando = true
    const controller = new AbortController()
    a.controller = controller
    const estado = nodo(a.indice,'estado'), grafico = nodo(a.indice,'grafico')
    if (!a.grafico) {
      grafico.hidden = true
      nodo(a.indice,'horas').hidden = true
      estado.textContent = 'Cargando tendencia…'
    }
    const vigente = () => visible(a) && a.controller === controller && !controller.signal.aborted
    try {
      const datos = await cargarTendenciaChatbot(a.id, a.periodo, {signal:controller.signal})
      if (!vigente()) return
      a.datos = datos
      pintar(a)
    } catch (error) {
      if (!vigente()) return
      if (!a.grafico) grafico.hidden = true
      estado.textContent = `No se pudo cargar la tendencia: ${error.message} Se reintentará automáticamente; puedes pulsar Actualizar.${a.grafico ? ' Se conserva la última lectura recibida.' : ''}`
    } finally {
      a.cargando = false
      if (vigente()) a.timer = setTimeout(() => cargar(a),5000)
    }
  }
  async function alternar(indice, resultado, instrumentoId, mensaje) {
    const id = instrumentoId ?? resultado.enlaces?.[0]?.instrumento_id
    if (!resultado.enlaces?.some(e => e.instrumento_id === id)) return
    const clave = `${indice}-${id}`
    if (activas.has(clave)) { cerrarUna(activas.get(clave)); return }
    const panel = nodo(clave,'panel'), boton = nodo(clave,'boton')
    if (!panel || !boton) return
    const periodo = periodoPara(resultado,id,mensaje)
    const a = {indice:clave,clave,id,resultado,panel,boton,periodo,movil:periodo.minutos !== undefined,detalle:mensaje !== undefined}
    activas.set(clave,a)
    panel.hidden = false
    boton.textContent = 'Ocultar tendencia'
    boton.setAttribute('aria-expanded','true')
    panel.innerHTML = `<strong id="tendencia-${clave}-titulo"></strong><p id="tendencia-${clave}-estado" role="status"></p><div id="tendencia-${clave}-grafico" class="asistente-tendencia-grafico" role="img" aria-label="Gráfico de tendencia temporal" hidden></div><div id="tendencia-${clave}-horas" class="asistente-tendencia-horas" aria-label="Hora inicial, intermedia y final en Santiago" hidden><span id="tendencia-${clave}-inicio"></span><span id="tendencia-${clave}-medio"></span><span id="tendencia-${clave}-fin"></span></div><details class="asistente-tendencia-avisos"><summary>Sobre los datos</summary><p id="tendencia-${clave}-avisos"></p></details><div class="asistente-tendencia-acciones"><button id="tendencia-${clave}-detalle" type="button" class="btn-accion" hidden>Ver todo</button><button id="tendencia-${clave}-consultar" type="button" class="btn-accion">Actualizar</button></div>`
    nodo(clave,'detalle').onclick = () => { if (visible(a) && a.datos) { a.detalle = !a.detalle; pintar(a) } }
    nodo(clave,'consultar').onclick = () => cargar(a)
    await cargar(a)
  }
  return {html,alternar,cerrar,solicitada,periodoPara}
})()
