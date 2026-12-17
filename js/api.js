const API_CONFIG = {
  baseURL: globalThis.location?.hostname === 'localhost' || globalThis.location?.hostname === '127.0.0.1'
    ? 'http://localhost:8000' : '/api',
  timeout: 45000
}

async function consultarAPI(ruta, { signal, body, timeout = API_CONFIG.timeout } = {}) {
  const controller = new AbortController()
  const cancelar = () => controller.abort()
  signal?.addEventListener('abort', cancelar, { once: true })
  if (signal?.aborted) cancelar()
  const temporizador = setTimeout(cancelar, timeout)
  try {
    const response = await fetch(`${API_CONFIG.baseURL}${ruta}`, {
      signal: controller.signal,
      cache: 'no-store',
      redirect: 'error',
      headers: { Accept: 'application/json', ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      ...(body !== undefined && { method: 'POST', body: JSON.stringify(body) })
    })
    if (!response.ok) {
      const cuerpo = await response.json().catch(() => ({}))
      const detalle = typeof cuerpo.detail === 'string' ? cuerpo.detail
        : response.status === 422 ? `Parámetros inválidos: ${Array.isArray(cuerpo.detail)
          ? cuerpo.detail.map(item => item.msg).filter(Boolean).join('; ') || 'revisa los valores enviados.'
          : 'revisa los valores enviados.'}` : `Error HTTP ${response.status}`
      const error = new Error(detalle)
      error.status = response.status
      const conversacionId = response.headers?.get('X-Conversacion-Id')
      if (/^[A-Za-z0-9_-]{43}$/.test(conversacionId ?? '')) error.conversacionId = conversacionId
      throw error
    }
    const datos = await response.json()
    if (datos?.error) throw new Error(String(datos.error))
    return datos
  } catch (error) {
    if (signal?.aborted) throw error
    if (controller.signal.aborted) throw new Error('El servidor no respondió a tiempo. Intenta nuevamente.')
    if (error instanceof TypeError) {
      throw new Error('No se pudo conectar con la API de monitoreo. Comprueba tu conexión e inténtalo nuevamente.')
    }
    throw error
  } finally {
    clearTimeout(temporizador)
    signal?.removeEventListener('abort', cancelar)
  }
}

function proyectarObservacionesAsistente(observaciones, enlaces) {
  const permitidos = new Map((enlaces ?? []).map(e => [e.instrumento_id, e]))
  const vistos = new Set()
  return (Array.isArray(observaciones) ? observaciones : []).slice(0, 50).flatMap(obs => {
    const enlace = permitidos.get(obs?.instrumento_id)
    if (!enlace || vistos.has(obs.instrumento_id) || !Array.isArray(obs.mensajes)) return []
    const mensajes = obs.mensajes.filter(m => typeof m === 'string' && m.trim() && m.length <= 500).slice(0, 6)
    if (!mensajes.length) return []
    vistos.add(obs.instrumento_id)
    return [{ instrumento_id: enlace.instrumento_id, ...(enlace.nombre_tag && { nombre_tag: enlace.nombre_tag }), mensajes }]
  })
}

function proyectarTendenciasAsistente(tendencias, enlaces, maximo = 3) {
  const ids = new Set((enlaces ?? []).map(e => e.instrumento_id)), vistos = new Set()
  return (Array.isArray(tendencias) ? tendencias : []).slice(0, maximo).flatMap(t => {
    const desde = Date.parse(t?.desde), hasta = Date.parse(t?.hasta)
    if (!ids.has(t?.instrumento_id) || !Number.isFinite(desde) || !Number.isFinite(hasta) || desde >= hasta || hasta-desde > 43200000) return []
    const clave = `${t.instrumento_id}:${desde}:${hasta}`
    if (vistos.has(clave)) return []
    vistos.add(clave)
    let periodo
    if (t.periodo != null) {
      const p = t.periodo
      if (p.tipo === 'relativo' && Number.isInteger(p.minutos) && p.minutos >= 1 && p.minutos <= 720) {
        periodo = { tipo:'relativo', minutos:p.minutos }
      } else if (p.tipo === 'fijo' && Number.isFinite(Date.parse(p.desde)) && Number.isFinite(Date.parse(p.hasta)) &&
          Date.parse(p.desde) === desde && Date.parse(p.hasta) === hasta) {
        periodo = { tipo:'fijo', desde:new Date(desde).toISOString(), hasta:new Date(hasta).toISOString() }
      } else return []
    }
    return [{ instrumento_id:t.instrumento_id, desde:new Date(desde).toISOString(), hasta:new Date(hasta).toISOString(),
      ...(periodo && { periodo }) }]
  })
}

async function cargarTendencia(servicio, id, periodo = {}, opciones = {}) {
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647) throw new Error('Instrumento inválido.')
  let parametros
  if (periodo.desde != null || periodo.hasta != null) {
    const desde = Date.parse(periodo.desde), hasta = Date.parse(periodo.hasta)
    if (!Number.isFinite(desde) || !Number.isFinite(hasta) || desde >= hasta || hasta-desde > 43200000 || periodo.minutos != null) throw new Error('Período de tendencia inválido.')
    parametros = `desde=${encodeURIComponent(new Date(desde).toISOString())}&hasta=${encodeURIComponent(new Date(hasta).toISOString())}`
  } else {
    const minutos = periodo.minutos ?? 60
    if (!Number.isInteger(minutos) || minutos < 1 || minutos > 720) throw new Error('Indica entre 1 y 720 minutos.')
    parametros = `minutos=${minutos}`
  }
  const d = await consultarAPI(`/${servicio}/instrumento/${id}/tendencia?${parametros}`, opciones)
  const desde = Date.parse(d?.desde), hasta = Date.parse(d?.hasta)
  if (d?.instrumento_id !== id || !Number.isFinite(desde) || !Number.isFinite(hasta) || desde >= hasta ||
      (d.nombre_tag != null && (typeof d.nombre_tag !== 'string' || d.nombre_tag.length > 255)) ||
      (d.unidad != null && (typeof d.unidad !== 'string' || d.unidad.length > 100)) ||
      !Array.isArray(d.puntos) || d.puntos.length > 8641 || !Array.isArray(d.avisos) ||
      d.avisos.some(a => typeof a !== 'string') || d.interpolacion !== 'lineal') throw new Error('La tendencia recibida no tiene un formato válido.')
  const puntos = d.puntos.map(p => {
    const fecha = Date.parse(p?.fecha), valor = p?.valor
    if (!Number.isFinite(fecha) || fecha < desde || fecha > hasta || (valor !== null && !Number.isFinite(valor))) throw new Error('La tendencia contiene puntos inválidos.')
    return [fecha, valor]
  }).sort((a,b) => a[0]-b[0])
  return { instrumento_id:id, nombre_tag:d.nombre_tag, unidad:d.unidad, desde:d.desde, hasta:d.hasta, puntos, avisos:d.avisos }
}

const cargarTendenciaAsistente = (id, periodo, opciones) => cargarTendencia('asistente', id, periodo, opciones)
const cargarTendenciaChatbot = (id, periodo, opciones) => cargarTendencia('chatbot', id, periodo, opciones)

function enlacesValidos(enlaces) {
  return enlaces == null || (Array.isArray(enlaces) && enlaces.every(enlace =>
    Number.isSafeInteger(enlace?.instrumento_id) && enlace.instrumento_id > 0 &&
    (enlace.nombre_tag == null || (typeof enlace.nombre_tag === 'string' && enlace.nombre_tag.length <= 255))))
}

function proyectarEnlaces(enlaces) {
  return (enlaces ?? []).map(enlace => ({ instrumento_id: enlace.instrumento_id,
    ...(typeof enlace.nombre_tag === 'string' && enlace.nombre_tag.trim() && { nombre_tag: enlace.nombre_tag.trim() }) }))
}

// Chatbot del backend (/chatbot/chat): cada pregunta es independiente y solo se envía el mensaje.
// Se entrega con la misma forma pública del panel; la depuración y los resultados internos no llegan al chat.
async function consultarChatbot(mensaje) {
  const texto = typeof mensaje === 'string' ? mensaje.trim() : ''
  if (!texto || texto.length > 2000) throw new Error('Escribe una pregunta de entre 1 y 2000 caracteres.')
  // La espera cubre la fila por el modelo (120 s) más la consulta al modelo (60 s).
  let datos
  try {
    datos = await consultarAPI('/chatbot/chat', { body: { mensaje: texto }, timeout: 200000 })
  } catch (error) {
    // Los fallos internos del modelo no se muestran con su nombre técnico.
    if (/ollama|modelo/i.test(error.message)) throw new Error('No pude responder esta pregunta en este momento. Intenta de nuevo en unos segundos o escríbela de otra forma.')
    throw error
  }
  if (datos?.estado !== 'recibido' || typeof datos.mensaje !== 'string' || !datos.mensaje.trim() ||
      !enlacesValidos(datos.enlaces) || (datos.tendencias != null && !Array.isArray(datos.tendencias))) {
    throw new Error('El servidor devolvió una respuesta inesperada para el chat.')
  }
  const enlaces = proyectarEnlaces(datos.enlaces)
  const tendencias = proyectarTendenciasAsistente(datos.tendencias, enlaces, 10)
  return { respuesta: datos.mensaje, estado: 'respuesta', avisos: [], enlaces, ...(tendencias.length && { tendencias }) }
}

async function consultarAsistenteChat(cuerpo) {
  if (typeof cuerpo?.mensaje !== 'string' || !cuerpo.mensaje.trim() || cuerpo.mensaje.trim().length > 2000) {
    throw new Error('Escribe una pregunta de entre 1 y 2000 caracteres.')
  }
  const datos = await consultarAPI('/asistente/chat', { body: cuerpo, timeout: 195000 })
  if (typeof datos?.respuesta !== 'string' || !datos.respuesta.trim() ||
      !['respuesta', 'limite_alcanzado'].includes(datos.estado) ||
      !/^[A-Za-z0-9_-]{43}$/.test(datos.conversacion_id ?? '') ||
      !Array.isArray(datos.avisos) || datos.avisos.some(aviso => typeof aviso !== 'string') ||
      (datos.enlaces != null && (!Array.isArray(datos.enlaces) || datos.enlaces.some(enlace =>
        !Number.isSafeInteger(enlace?.instrumento_id) || enlace.instrumento_id <= 0 ||
        (enlace.nombre_tag != null && (typeof enlace.nombre_tag !== 'string' || enlace.nombre_tag.length > 255)))))) {
    throw new Error('El servidor devolvió una respuesta inesperada para el chat.')
  }
  if (datos.observaciones != null && !Array.isArray(datos.observaciones)) throw new Error('El servidor devolvió observaciones inesperadas.')
  // Proyección explícita: ni la depuración ni datos internos llegan al estado del chat.
  const publico = { respuesta: datos.respuesta, estado: datos.estado, conversacion_id: datos.conversacion_id,
    avisos: [...new Set(datos.avisos.map(aviso => aviso.trim()).filter(Boolean))], enlaces: (datos.enlaces ?? []).map(enlace => ({ instrumento_id: enlace.instrumento_id,
      ...(typeof enlace.nombre_tag === 'string' && enlace.nombre_tag.trim() && { nombre_tag: enlace.nombre_tag.trim() }) })) }
  const observaciones = proyectarObservacionesAsistente(datos.observaciones, publico.enlaces)
  const tendencias = proyectarTendenciasAsistente(datos.tendencias, publico.enlaces)
  return { ...publico, ...(observaciones.length && { observaciones }), ...(tendencias.length && { tendencias }) }
}

function exigirLista(valor) {
  if (!Array.isArray(valor)) throw new Error('El servidor devolvió una colección con un formato inesperado.')
  return valor
}

function normalizarAlerta(alerta) {
  const campos = {
    Identificador: 'identificador', Nombre_TAG: 'nombre_tag', Descripcion: 'descripcion',
    Unidad_de_Ingenieria: 'unidad_de_ingenieria', Area: 'area', Subarea: 'subarea',
    Sistema: 'sistema', Tipo_Alerta: 'tipo_alerta', Nivel_Alerta: 'nivel_alerta',
    Fecha_Inicio_Alarma: 'fecha_inicio', Fecha_Ultima_Actualizacion: 'fecha_ultima_actualizacion',
    Fecha_Fin: 'fecha_fin', Ciclos_Alarma: 'ciclos', Alarma_Activa: 'activa'
  }
  if (!alerta || typeof alerta !== 'object') throw new Error('El servidor devolvió una alerta con un formato inesperado.')
  const normalizada = Object.fromEntries(Object.entries(campos).map(([destino, origen]) =>
    [destino, alerta[destino] ?? alerta[origen] ?? null]
  ))
  normalizada.id = alerta.id ?? null
  if (normalizada.Identificador === null || typeof normalizada.Alarma_Activa !== 'boolean') {
    throw new Error('El servidor devolvió una alerta sin identificador o estado válido.')
  }
  return normalizada
}

function esAlertaOperativa(alerta) {
  const nivel = String(alerta.Nivel_Alerta ?? '').trim().toUpperCase()
  return nivel === 'CRITICO' || nivel === 'EMERGENCIA'
}

function validarEstadisticasAlertas(datos) {
  const valores = [datos?.sensores?.total, datos?.sensores?.con_fallas,
    datos?.sensores?.porcentaje_con_fallas, datos?.cantidad_alertas?.preventivas,
    datos?.cantidad_alertas?.criticas, datos?.cantidad_alertas?.emergencias,
    datos?.sistema_mas_alertas?.cantidad_alertas]
  if (!valores.every(valor => typeof valor === 'number' && Number.isFinite(valor) && valor >= 0)) {
    throw new Error('El servidor devolvió estadísticas de alertas con un formato inesperado.')
  }
  return datos
}

async function cargarDatosAlertas({ soloOperativas = false, signal } = {}) {
  const ruta = soloOperativas ? '/alertas/datos_alertas?solo_operativas=true' : '/alertas/datos_alertas'
  const datos = await consultarAPI(ruta, { signal })
  return {
    alertasDisponibles: true,
    estadisticas: validarEstadisticasAlertas(datos.estadisticas),
    alertas: exigirLista(datos.alertas).map(normalizarAlerta)
  }
}

async function cargarEstadisticasAlertas({ soloOperativas = false, signal } = {}) {
  const ruta = soloOperativas ? '/alertas/estadisticas?solo_operativas=true' : '/alertas/estadisticas'
  return validarEstadisticasAlertas(await consultarAPI(ruta, { signal }))
}

async function cargarTablaAlertas({ soloOperativas = false, signal } = {}) {
  const ruta = soloOperativas ? '/alertas/tabla-alertas-instrumentos?solo_operativas=true' : '/alertas/tabla-alertas-instrumentos'
  return exigirLista(await consultarAPI(ruta, { signal })).map(normalizarAlerta)
}

async function cargarTiposAlerta(opciones) {
  const tipos = exigirLista(await consultarAPI('/alertas/tipos', opciones))
  if (tipos.some(tipo => typeof tipo !== 'string' || !tipo.trim())) {
    throw new Error('El servidor devolvió tipos de alerta con un formato inesperado.')
  }
  return tipos
}

async function cargarPaginaAlertas({
  soloActivas = true, estado, nivel, tipo, fecha, comparacionFecha, soloOperativas = false, page = 1, limit = 50
} = {}, opciones) {
  if (typeof soloActivas !== 'boolean' || !Number.isInteger(page) || page < 1 ||
      !Number.isInteger(limit) || limit < 1 || limit > 500) {
    throw new Error('La paginación de alertas debe usar una página positiva y un límite entre 1 y 500.')
  }
  if ((estado && !['todas', 'activas', 'cerradas'].includes(estado)) ||
      (nivel && !['PREVENTIVO', 'CRITICO', 'EMERGENCIA'].includes(nivel))) {
    throw new Error('El estado o nivel de alerta no es válido.')
  }
  const alcance = soloOperativas ? '&solo_operativas=true' : ''
  const filtros = Object.entries({ estado, nivel, tipo, fecha, comparacion_fecha: comparacionFecha })
    .filter(([, valor]) => valor)
    .map(([clave, valor]) => `&${clave}=${encodeURIComponent(valor)}`).join('')
  const datos = await consultarAPI(`/alertas/?solo_activas=${soloActivas}&page=${page}&limit=${limit}${alcance}${filtros}`, opciones)
  if (!Number.isInteger(datos.total) || datos.total < 0 || !Number.isInteger(datos.total_pages) || datos.total_pages < 0 ||
      !Number.isInteger(datos.page) || datos.page < 1 || !Number.isInteger(datos.limit) || datos.limit < 1) {
    throw new Error('El servidor devolvió una paginación de alertas con un formato inesperado.')
  }
  return { ...datos, data: exigirLista(datos.data).map(normalizarAlerta) }
}

async function cargarDatosDashboard() {
  const [datos, estadisticas, pagina] = await Promise.all([
    cargarDatosAlertas({ soloOperativas: true }),
    cargarEstadisticasAlertas({ soloOperativas: true }),
    cargarPaginaAlertas({ soloOperativas: true })
  ])
  // Los KPI del dashboard usan explícitamente /alertas/estadisticas.
  return { datos: { ...datos, estadisticas }, pagina }
}

async function cargarUltimoCicloExitoso(opciones) {
  const datos = await consultarAPI('/matriz/ultimo-ciclo-exitoso', opciones)
  const ciclo = datos?.ultimo_ciclo_exitoso
  if (typeof datos?.espera_entre_ciclos_segundos !== 'number' ||
      !Number.isFinite(datos.espera_entre_ciclos_segundos) || datos.espera_entre_ciclos_segundos < 0 ||
      (ciclo !== null && (!ciclo || !Number.isFinite(Date.parse(ciclo.inicio)) ||
        !Number.isFinite(Date.parse(ciclo.fin)) || typeof ciclo.duracion_segundos !== 'number' ||
        !Number.isFinite(ciclo.duracion_segundos) || ciclo.duracion_segundos < 0 ||
        !Number.isInteger(ciclo.instrumentos_evaluados) || ciclo.instrumentos_evaluados < 0))) {
    throw new Error('El servidor devolvió el último ciclo exitoso con un formato inesperado.')
  }
  return datos
}

async function cargarHistorialAlertasInstrumento(id, { estado = 'cerradas', page = 1, limit = 50, soloOperativas = false } = {}, opciones) {
  const identificador = Number(id)
  if (!['number', 'string'].includes(typeof id) || !Number.isSafeInteger(identificador) || identificador <= 0 ||
      !['todas', 'activas', 'cerradas'].includes(estado) || !Number.isInteger(page) || page < 1 ||
      !Number.isInteger(limit) || limit < 1 || limit > 500) {
    throw new Error('Parámetros inválidos: usa un ID entero positivo, un estado válido, página mayor que cero y límite entre 1 y 500.')
  }
  const alcance = soloOperativas ? '&solo_operativas=true' : ''
  const datos = await consultarAPI(`/alertas/instrumento/${identificador}/historial?estado=${estado}&page=${page}&limit=${limit}${alcance}`, opciones)
  if (datos.identificador !== identificador || datos.estado !== estado || !Number.isInteger(datos.total) || datos.total < 0 ||
      !Number.isInteger(datos.page) || datos.page < 1 || !Number.isInteger(datos.limit) || datos.limit < 1 ||
      !Number.isInteger(datos.total_pages) || datos.total_pages < 0) {
    throw new Error('El servidor devolvió el historial de alertas con un formato inesperado.')
  }
  const episodios = exigirLista(datos.data).map(normalizarAlerta)
  if (episodios.some(episodio => !Number.isSafeInteger(episodio.id) || episodio.id <= 0 ||
      Number(episodio.Identificador) !== identificador)) {
    throw new Error('El historial contiene episodios sin identidad válida o de otro instrumento.')
  }
  return { ...datos, data: episodios }
}

function fechaAlerta(fecha) {
  if (!fecha) return new Date(NaN)
  // Las fechas sin offset de la base de datos representan UTC.
  const texto = String(fecha)
  return new Date(/(?:Z|[+-]\d{2}:\d{2})$/i.test(texto) ? texto : `${texto}Z`)
}

function formatearFechaAlerta(fecha) {
  if (!fecha) return 'Sin fecha'
  const valor = fechaAlerta(fecha)
  if (Number.isNaN(valor.getTime())) return 'Fecha inválida'
  return valor.toLocaleString('es-CL', {
    timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit'
  })
}

async function cargarDatosBase() {
  const [analisis, respuesta] = await Promise.all([
    consultarAPI('/instrumento/analisis-matriz-a'),
    consultarAPI('/instrumento/areas')
  ])
  return {
    analisis,
    jerarquia: { jerarquia: exigirLista(respuesta.areas).map(area => ({ area, subareas: [] })) },
    instrumentos: { instrumentos: [] },
    datosInstrumentos: { alertasDisponibles: false, estadisticas: {}, alertas: [] }
  }
}

async function cargarSubareas(area) {
  const respuesta = await consultarAPI(`/instrumento/areas/${encodeURIComponent(area)}/subareas`)
  const nodo = obtenerArea(area)
  nodo.subareas = exigirLista(respuesta.subareas).map(subarea => ({ subarea, sistemas: [] }))
  return nodo
}

async function cargarSistemas(area, subarea) {
  const respuesta = exigirLista(await consultarAPI(`/instrumento/subareas/${encodeURIComponent(subarea)}/sistemas`))
  // La ruta agrupa nombres repetidos de varias áreas. El análisis conserva su contexto.
  const contexto = DATOS_APP.analisis.sistemas_por_subarea?.find(item =>
    String(item.area) === String(area) && item.subarea === subarea
  )
  if (!contexto && respuesta.length) {
    throw new Error('No se pudo determinar a qué área pertenecen los sistemas. Actualiza el catálogo.')
  }
  const nodo = obtenerSubarea(area, subarea)
  nodo.sistemas = respuesta.filter(sistema => contexto?.sistemas.includes(sistema))
  return nodo
}

async function cargarInstrumentosDeSistema(area, subarea, sistema) {
  const datos = exigirLista(await consultarAPI(`/instrumento/sistemas/${encodeURIComponent(sistema)}/instrumentos`))
  return datos.filter(item =>
    String(item.Area).trim() === String(area).trim() &&
    String(item.Subarea).trim() === String(subarea).trim() &&
    String(item.Sistema).trim() === String(sistema).trim()
  )
}

async function cargarInformacionInstrumento(id, opciones) {
  const datos = await consultarAPI(`/instrumento/${encodeURIComponent(id)}`, opciones)
  const instrumento = exigirLista(datos.informacion_general).find(item => String(item.Identificador) === String(id))
  if (!instrumento) throw new Error(`No se encontró el instrumento con ID ${id}.`)
  return instrumento
}

async function cargarHistoricoInstrumento(id, minutos, opciones) {
  if (!Number.isInteger(minutos) || minutos < 1 || minutos > 720) {
    throw new Error('El intervalo debe ser un número entero entre 1 y 720 minutos.')
  }
  return exigirLista(await consultarAPI(`/instrumento/${encodeURIComponent(id)}/historico?minutos=${minutos}`, opciones))
}

function textoHTML(valor) {
  return String(valor ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

function accionHTML(accion, ...argumentos) {
  return `data-accion="${accion}" data-argumentos="${textoHTML(JSON.stringify(argumentos))}"`
}

function mostrarErrorVista(error, reintentar) {
  document.getElementById('app').innerHTML = `<section class="detalle-card" role="alert">
    <h2>No se pudieron cargar los datos</h2><p>${textoHTML(error.message)}</p>
    <button class="btn-accion" id="reintentar-vista">Reintentar</button></section>`
  document.getElementById('reintentar-vista').onclick = reintentar
}
