// Estadísticas de los puntos mostrados; no son una captura de la causa de la alerta.
const ESTADISTICAS_INSTRUMENTO = (() => {
  let actual = null
  let fallo = false
  function calcular(puntos) {
    const validos = puntos.filter(p => Number.isFinite(p[1]))
    if (!validos.length) return {cantidad:0,ausentes:puntos.length,media:null,minimo:null,maximo:null,ultimo:null}
    let minimo=Infinity,maximo=-Infinity,media=0
    for (const [,v] of validos) { minimo=Math.min(minimo,v); maximo=Math.max(maximo,v); media+=v/validos.length }
    return {cantidad:validos.length,ausentes:puntos.length-validos.length,media,minimo,maximo,ultimo:validos.at(-1)[1]}
  }
  function render() {
    const titulo = '<strong class="alerta-estadisticas-titulo">Estadísticas del período consultado</strong>'
    if (!actual) return titulo+`<p class="alerta-estadisticas-nota">${fallo ? 'No se pudieron consultar las estadísticas.' : 'Consultando la tendencia…'}</p>`
    const formato = v => v === null ? '—' : new Intl.NumberFormat('es-CL',{maximumFractionDigits:3}).format(v)
    const unidad = actual.unidad ? ' '+textoHTML(actual.unidad) : ''
    const fecha = v => new Date(v).toLocaleString('es-CL',{timeZone:'America/Santiago',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
    const periodo = Number.isFinite(actual.desde) && Number.isFinite(actual.hasta) ? `<span class="alerta-estadisticas-nota">${textoHTML(fecha(actual.desde))} — ${textoHTML(fecha(actual.hasta))}</span>` : ''
    const campos = [['Promedio (media)',actual.metricas.media],['Mínimo',actual.metricas.minimo],['Máximo',actual.metricas.maximo]]
    return `<div class="alerta-estadisticas-cabecera">${titulo}${periodo}</div><dl class="alerta-estadisticas-grid">${campos.map(([label,v])=>`<div><dt>${label}</dt><dd>${formato(v)}${v === null ? '' : unidad}</dd></div>`).join('')}</dl>${!actual.metricas.cantidad ? '<p class="alerta-estadisticas-nota">Sin valores numéricos disponibles en Metris.</p>' : actual.metricas.ausentes ? '<p class="alerta-estadisticas-nota">Hay valores ausentes en el intervalo.</p>' : ''}${actual.error ? '<p class="alerta-estadisticas-nota">No se pudo renovar la lectura; se conservan las últimas estadísticas disponibles.</p>' : ''}`
  }
  function pintar() {
    for (const nodo of document.querySelectorAll?.('[data-estadisticas-instrumento]') || []) {
      if (actual && Number(nodo.dataset.estadisticasInstrumento) !== actual.id) continue
      nodo.innerHTML = render()
    }
  }
  function actualizar(id,puntos,unidad,desde,hasta) {
    fallo = false
    actual = {id:Number(id),metricas:calcular(puntos),unidad,desde,hasta,error:false}
    pintar()
  }
  function error(id) { if (actual?.id === Number(id)) actual.error=true; else if (!actual) fallo=true; pintar() }
  function limpiar() { actual=null; fallo=false; pintar() }
  return {actualizar,pintar,limpiar,error,calcular,render}
})()
