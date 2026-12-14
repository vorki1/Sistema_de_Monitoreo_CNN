// Lecturas del episodio y de Metris; no modifica alertas ni su fecha de inicio.
const DETECCION_ALERTA = (() => {
  let actual = null
  function limpiar() {
    actual?.controller?.abort()
    actual = null
  }
  const vigente = c => actual === c && c.boton.isConnected !== false
  async function buscar(c) {
    c.controller?.abort()
    const controller = new AbortController()
    c.controller = controller
    c.boton.disabled = true
    const opciones = {signal:controller.signal}
    let pagina = await cargarHistorialAlertasInstrumento(c.id,{estado:'activas',limit:1,soloOperativas:false},opciones)
    if (!vigente(c) || controller.signal.aborted) return null
    if (!pagina.data.length) pagina = await cargarHistorialAlertasInstrumento(c.id,{estado:'todas',limit:1,soloOperativas:false},opciones)
    if (!vigente(c) || controller.signal.aborted) return null
    const episodio = pagina.data[0] || null
    const inicio = episodio ? fechaAlerta(episodio.Fecha_Inicio_Alarma).getTime() : NaN
    c.episodio = episodio && Number.isFinite(inicio) && inicio <= Date.now() ? episodio : null
    c.boton.disabled = !c.episodio
    c.boton.title = c.episodio ? 'Ver el inicio registrado de la alerta y la señal a su alrededor' : 'No hay alertas con fecha de inicio válida registradas para este instrumento'
    return c.episodio
  }
  async function preparar(id) {
    limpiar()
    const boton = document.getElementById('ver-deteccion-alerta')
    if (!boton) return
    const c = {id:Number(id),boton}
    actual = c
    try { await buscar(c) }
    catch (error) {
      if (vigente(c) && !c.controller.signal.aborted) {
        boton.disabled = true
        boton.title = 'No se pudieron consultar las alertas. Recarga la ficha para reintentar.'
      }
    }
  }
  function marca(id, desde, hasta) {
    const c = actual
    const inicio = c?.episodio ? fechaAlerta(c.episodio.Fecha_Inicio_Alarma).getTime() : NaN
    const mostrar = c && vigente(c) && Number(id) === c.id && Number.isFinite(inicio) && inicio >= desde && inicio <= hasta
    return {silent:true,symbol:['none','none'],lineStyle:{type:'dashed',color:'#eaa33d',width:2},
      label:{formatter:'Detección',position:'insideEndTop'},data:mostrar ? [{xAxis:inicio}] : []}
  }

  function ventana(episodio, ahora = Date.now()) {
    const inicio = fechaAlerta(episodio.Fecha_Inicio_Alarma).getTime()
    if (!Number.isFinite(inicio) || inicio > ahora) throw new Error('La alerta no tiene una fecha de inicio válida.')
    return {inicio,desde:inicio-7200000,hasta:Math.min(ahora,inicio+7200000),antigua:ahora-inicio >= 30*86400000}
  }
  function estadoTemporal(episodio, ahora = Date.now()) {
    if (episodio.Alarma_Activa) return 'activa'
    const fin = fechaAlerta(episodio.Fecha_Fin).getTime()
    if (!Number.isFinite(fin) || fin > ahora) return 'cerrada · fecha de cierre no disponible'
    const cierre = new Date(fin), hoy = new Date(ahora)
    let meses = (hoy.getUTCFullYear()-cierre.getUTCFullYear())*12+hoy.getUTCMonth()-cierre.getUTCMonth()
    const aniversario = new Date(fin)
    aniversario.setUTCDate(1)
    aniversario.setUTCMonth(cierre.getUTCMonth()+meses)
    const ultimoDia = new Date(Date.UTC(aniversario.getUTCFullYear(),aniversario.getUTCMonth()+1,0)).getUTCDate()
    aniversario.setUTCDate(Math.min(cierre.getUTCDate(),ultimoDia))
    if (aniversario.getTime() > ahora) meses--
    const cantidad = (n, singular, plural) => `${n} ${n === 1 ? singular : plural}`
    if (meses >= 1) return `desactivada hace ${cantidad(meses,'mes','meses')}`
    const dias = Math.floor((ahora-fin)/86400000)
    if (!dias) return 'desactivada hace menos de 1 día'
    if (dias < 7) return `desactivada hace ${cantidad(dias,'día','días')}`
    const semanas = Math.floor(dias/7), resto = dias%7
    return `desactivada hace ${cantidad(semanas,'semana','semanas')}${resto ? ' y '+cantidad(resto,'día','días') : ''}`
  }

  function resumen(episodio, v, hayValores) {
    const tipo = String(episodio.Tipo_Alerta || 'Alerta').replaceAll('_',' ')
    const estado = estadoTemporal(episodio)
    const fecha = new Date(v.inicio).toLocaleString('es-CL',{timeZone:'America/Santiago'})
    return `<div class="deteccion-resumen">
      <div class="deteccion-resumen-cabecera"><strong>${textoHTML(tipo)}</strong>${v.antigua ? '<span class="instrumento-chip">Alerta antigua</span>' : ''}</div>
      <dl class="deteccion-campos">
        <div><dt>Estado</dt><dd>${textoHTML(estado.charAt(0).toUpperCase()+estado.slice(1))}</dd></div>
        <div><dt>Inicio registrado</dt><dd>${textoHTML(fecha)}</dd></div>
        <div><dt>Período mostrado</dt><dd>2 h antes y hasta 2 h después</dd></div>
      </dl>
      ${hayValores ? '' : '<p class="deteccion-sin-valores">Sin valores numéricos disponibles en Metris.</p>'}
    </div>`
  }

  async function mostrar(id, unidad) {
    const c = actual
    if (!c || Number(id) !== c.id || !vigente(c)) return
    limpiarGraficoHistorico()
    const consulta = CONSULTA_HISTORICO
    const estado = document.getElementById('estado-historico')
    const contenedor = document.getElementById('grafico-historico')
    if (!estado || !contenedor) return
    estado.hidden = false
    estado.textContent = 'Consultando la detección de la alerta…'
    contenedor.hidden = true
    const visible = () => vigente(c) && consulta === CONSULTA_HISTORICO && contenedor.isConnected !== false
    try {
      // Revalidar al pulsar: puede haber una alerta nueva desde que se abrió la ficha.
      const episodio = await buscar(c)
      if (!visible()) return
      if (!episodio) { estado.textContent = 'No hay alertas registradas para mostrar.'; return }
      const v = ventana(episodio)
      const controller = new AbortController()
      PETICION_HISTORICO = controller
      const datos = await cargarTendenciaAsistente(c.id,{desde:new Date(v.desde).toISOString(),hasta:new Date(v.hasta).toISOString()},{signal:controller.signal})
      if (!visible() || controller.signal.aborted) return
      if (!window.echarts) throw new Error('No se pudo cargar la biblioteca del gráfico.')
      const fecha = valor => new Date(valor).toLocaleString('es-CL',{timeZone:'America/Santiago'})
      if (typeof ESTADISTICAS_INSTRUMENTO !== 'undefined') ESTADISTICAS_INSTRUMENTO.actualizar(c.id,datos.puntos,datos.unidad || unidad,Date.parse(datos.desde),Date.parse(datos.hasta))
      const ultimo = datos.puntos.findLast(p => p[1] !== null)
      contenedor.hidden = false
      GRAFICO_HISTORICO = echarts.init(contenedor)
      GRAFICO_HISTORICO.setOption({animation:false,
        tooltip:{trigger:'axis',renderMode:'richText',axisPointer:{type:'cross'},valueFormatter:valor=>`${valor ?? 'Sin dato'} ${datos.unidad || unidad || ''}`},
        grid:{left:65,right:30,top:50,bottom:85,containLabel:true},
        xAxis:{type:'time',min:Date.parse(datos.desde),max:Date.parse(datos.hasta),splitNumber:4,axisLabel:{hideOverlap:true,formatter:valor=>new Date(valor).toLocaleTimeString('es-CL',{timeZone:'America/Santiago',hour:'2-digit',minute:'2-digit',hour12:false})}},
        yAxis:{type:'value',scale:true,name:datos.unidad || unidad || ''},
        dataZoom:[{type:'inside'},{type:'slider',bottom:10,labelFormatter:fecha}],
        series:[{type:'line',name:datos.nombre_tag || 'Valor',showSymbol:datos.puntos.length===1,connectNulls:false,data:datos.puntos,
          markPoint:{silent:true,symbol:'circle',symbolSize:6,label:{show:false},data:ultimo?[{coord:ultimo}]:[]},
          markLine:marca(c.id,v.desde,v.hasta)}]})
      actualizarTemaGraficoHistorico()
      OBSERVADOR_HISTORICO = new ResizeObserver(()=>GRAFICO_HISTORICO?.resize())
      OBSERVADOR_HISTORICO.observe(contenedor)
      estado.innerHTML = resumen(episodio,v,Boolean(ultimo))
    } catch (error) {
      if (visible()) estado.textContent = `No se pudo mostrar la detección: ${error.message}`
    } finally {
      if (consulta === CONSULTA_HISTORICO) PETICION_HISTORICO = null
    }
  }
  return {preparar,mostrar,limpiar,ventana,estadoTemporal,resumen,marca}
})()
