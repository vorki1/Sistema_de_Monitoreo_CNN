const ASISTENTE = (() => {
  const CLAVE = 'monitoreo.chat.v1'
  const TOKEN = /^[A-Za-z0-9_-]{43}$/
  let vista = 'dashboard'
  let idFicha = null
  const tags = new Map()
  let revisionContexto = 0
  let ultimaRevisionEnviada = -1
  let nodos
  let arrastre = null
  let tamanoPersonalizado = false
  let sinLeer = false
  let temporizadorAviso = null
  const movil = globalThis.matchMedia?.('(max-width: 600px)')
  const chat = { id: null, turnos: [], pendiente: false }
  // Respuesta recién llegada que se mostrará con efecto de escritura, y bienvenida aún no escrita.
  let porEscribir = null
  let bienvenidaPendiente = true
  const PIE_HERRAMIENTAS = /\n+Herramientas utilizadas(?:: ninguna\.| \(en orden\):(?:\n+\d+\. [a-z_]+)+)/

  function resultadoVisible(resultado, migrar = false) {
    if (typeof resultado?.respuesta !== 'string' || !resultado.respuesta.trim() ||
        !['respuesta', 'limite_alcanzado'].includes(resultado.estado)) return null
    const enlaces = Array.isArray(resultado.enlaces) ? resultado.enlaces
      : migrar && Array.isArray(resultado.referencias?.seleccion)
        ? resultado.referencias.seleccion.map(fila => ({ instrumento_id: fila?.identificador, nombre_tag: fila?.nombre_tag })) : []
    const vistos = new Set()
    // Respuestas guardadas antes de ocultar el pie: se quita la lista de herramientas utilizadas.
    const respuesta = resultado.respuesta.replace(PIE_HERRAMIENTAS, '').trimEnd() || resultado.respuesta
    const publico = { respuesta, estado: resultado.estado,
      avisos: [...new Set((Array.isArray(resultado.avisos) ? resultado.avisos : [])
        .filter(aviso => typeof aviso === 'string' && aviso.trim()).map(aviso => aviso.trim()))],
      enlaces: enlaces.filter(enlace => {
        const id = enlace?.instrumento_id
        if (!Number.isSafeInteger(id) || id <= 0 || vistos.has(id)) return false
        vistos.add(id)
        return true
      }).slice(0, 100).map(enlace => {
        const tag = typeof enlace.nombre_tag === 'string' ? enlace.nombre_tag.trim().slice(0, 255) : ''
        if (tag) tags.set(enlace.instrumento_id, tag)
        return { instrumento_id: enlace.instrumento_id, ...(tag && { nombre_tag: tag }) }
      }) }
    const observaciones = proyectarObservacionesAsistente(resultado.observaciones, publico.enlaces)
    const tendencias = proyectarTendenciasAsistente(resultado.tendencias, publico.enlaces, 10)
    return { ...publico, ...(observaciones.length && { observaciones }), ...(tendencias.length && { tendencias }) }
  }

  function guardar() {
    try {
      sessionStorage.setItem(CLAVE, JSON.stringify({ id: chat.id, turnos: chat.turnos.slice(-30), fecha: Date.now(), instrumento: idFicha, contextoPendiente: revisionContexto !== ultimaRevisionEnviada }))
    } catch { /* El chat sigue funcionando si el almacenamiento no está disponible. */ }
  }

  function recuperar() {
    try {
      const datos = JSON.parse(sessionStorage.getItem(CLAVE))
      if (!datos || Date.now() - datos.fecha > 86400000 || !Array.isArray(datos.turnos)) return
      chat.id = TOKEN.test(datos.id ?? '') ? datos.id : null
      if (Number.isSafeInteger(datos.instrumento) && datos.instrumento > 0) idFicha = datos.instrumento
      if (chat.id && datos.contextoPendiente === false) ultimaRevisionEnviada = revisionContexto
      chat.turnos = datos.turnos.filter(t => typeof t?.mensaje === 'string' && t.mensaje.length <= 2000).slice(-30)
        .map(t => {
          const resultado = resultadoVisible(t.resultado, true)
          const turno = { mensaje: t.mensaje, revision: Number.isSafeInteger(t.revision) ? t.revision : 0,
            resultado, error: resultado ? null : 'La solicitud anterior no terminó. Puedes reintentar.' }
          if (t.contexto !== undefined) {
            const id = t.contexto?.instrumento_id
            turno.contexto = Number.isSafeInteger(id) && id > 0 ? { instrumento_id: id } : {}
          }
          return turno
        })
      // Migrar la sesión anterior sin renovar su fecha ni conservar trazas internas.
      sessionStorage.setItem(CLAVE, JSON.stringify({ id: chat.id, turnos: chat.turnos,
        fecha: datos.fecha, instrumento: idFicha, contextoPendiente: datos.contextoPendiente !== false }))
    } catch { /* No recuperar datos de sesión incompatibles. */ }
  }

  function cambiarVista(nuevaVista, instrumento) {
    const numero = instrumento == null ? null : Number(instrumento)
    const id = Number.isSafeInteger(numero) && numero > 0 ? numero : null
    if (idFicha !== id) revisionContexto++
    vista = nuevaVista
    idFicha = id
    if (nodos) pintarContexto()
  }

  function pintarContexto() {
    const tag = idFicha === null ? '' : tags.get(idFicha)
    nodos.instrumento.innerHTML = idFicha === null ? 'Consulta instrumentos, alertas, mediciones y tendencias de la planta'
      : tag ? `<span class="asistente-contexto-etiqueta">Instrumento:</span> <strong>${textoHTML(tag)}</strong>`
        : 'Instrumento seleccionado'
    nodos.sugerencia.hidden = idFicha === null
    pintarMensajes()
  }

  function pintarEnlaces(enlaces) {
    if (!Array.isArray(enlaces) || !enlaces.length) return ''
    const filas = enlaces.map(enlace => `<li><a href="#app" data-instrumento="${enlace.instrumento_id}">${textoHTML(enlace.nombre_tag || tags.get(enlace.instrumento_id) || 'Sin TAG disponible')}</a></li>`)
    return `<details class="asistente-listado"><summary>Ver instrumentos</summary><ol>${filas.join('')}</ol></details>`
  }

  function pintarObservaciones(observaciones) {
    if (!Array.isArray(observaciones) || !observaciones.length) return ''
    return `<section class="asistente-observaciones" aria-label="Observaciones del catálogo"><h4>Observaciones</h4><ul>${observaciones.map(obs =>
      `<li><a href="#app" data-instrumento="${obs.instrumento_id}">${textoHTML(obs.nombre_tag || 'Sin TAG disponible')}</a><ul>${obs.mensajes.map(m => `<li>${textoHTML(m)}</li>`).join('')}</ul></li>`
    ).join('')}</ul></section>`
  }

  function seguirAbajo() {
    nodos.mensajes.scrollTop = nodos.mensajes.scrollHeight
  }

  function animarPendiente() {
    if (nodos.panel.hidden || typeof ESCRITURA_CHAT === 'undefined') return
    let mensaje = null
    if (porEscribir && chat.turnos.at(-1) === porEscribir) {
      porEscribir = null
      mensaje = nodos.mensajes.querySelector?.('article:last-of-type div.asistente-mensaje')
    } else if (bienvenidaPendiente && !chat.turnos.length) {
      bienvenidaPendiente = false
      mensaje = nodos.mensajes.querySelector?.('.asistente-bienvenida')
    }
    const respuesta = mensaje?.querySelector?.('.asistente-respuesta')
    if (!respuesta) return
    mensaje.setAttribute('data-escribiendo', '')
    ESCRITURA_CHAT.escribir(respuesta, { alAvanzar: seguirAbajo, alTerminar: () => {
      mensaje.removeAttribute('data-escribiendo')
      mensaje.classList?.add('asistente-aparecer')
    } })
  }

  function pintarMensajes() {
    if (typeof ESCRITURA_CHAT !== 'undefined') ESCRITURA_CHAT.cancelar()
    if (typeof TENDENCIAS_CHAT !== 'undefined') TENDENCIAS_CHAT.cerrar()
    nodos.enviar.disabled = chat.pendiente
    nodos.evaluar.disabled = chat.pendiente
    nodos.nueva.disabled = chat.pendiente
    nodos.mensajes.setAttribute('aria-busy', String(chat.pendiente))
    nodos.mensajes.innerHTML = chat.turnos.map((turno, indice) => {
      // Los instrumentos ya enlazados dentro del texto no se repiten en «Ver instrumentos».
      const respuesta = turno.resultado ? formatearRespuestaAsistente(turno.resultado.respuesta, turno.resultado.enlaces) : ''
      const sinEnlace = (turno.resultado?.enlaces ?? []).filter(e => !respuesta.includes(`data-instrumento="${e.instrumento_id}"`))
      return `<article>
      <p class="asistente-mensaje asistente-usuario"><strong>Tú</strong><br>${textoHTML(turno.mensaje)}</p>
      <div class="asistente-mensaje"><strong>Asistente</strong>
      ${turno.resultado ? `<div class="asistente-respuesta">${respuesta}</div>
        ${turno.resultado.estado === 'limite_alcanzado' ? '<p class="asistente-aviso">La consulta no se completó.</p>' : ''}
        ${pintarEnlaces(sinEnlace)}
        ${pintarObservaciones(turno.resultado.observaciones)}
        ${typeof TENDENCIAS_CHAT !== 'undefined' ? TENDENCIAS_CHAT.html(turno.resultado.enlaces, indice, turno.mensaje, turno.resultado.tendencias) : ''}
        ${(turno.resultado.avisos ?? []).length ? `<details><summary>Ten en cuenta</summary><ul>${turno.resultado.avisos.map(aviso => `<li>${textoHTML(aviso)}</li>`).join('')}</ul></details>` : ''}`
        : turno.error ? `<p role="alert">${textoHTML(turno.error)}</p><button class="btn-accion" type="button" data-reintentar="${indice}" ${chat.pendiente ? 'disabled' : ''}>Reintentar</button>`
          : `<div class="asistente-espera" role="status">
              <span class="asistente-spinner" aria-hidden="true"></span>
              <span class="asistente-solo-lector">Preparando la respuesta. Puedes cerrar el chat mientras esperas.</span>
              <span class="asistente-espera-mensajes" aria-hidden="true">
                <span>Consultando la información…</span>
                <span>Preparando tu respuesta…</span>
                <span>Gracias por esperar. Sigo trabajando…</span>
              </span>
            </div>`}
      </div></article>`
    }).join('') || `<div class="asistente-mensaje asistente-bienvenida"><strong>Asistente</strong><p class="asistente-respuesta">Hola, soy tu asistente de monitoreo. Puedo ayudarte a buscar instrumentos y revisar sus alertas, mediciones y tendencias. Cuando preguntes por un instrumento, menciona su TAG CNN o su ID de Metris. ¿Qué te gustaría consultar?</p></div>`
    nodos.mensajes.scrollTop = nodos.mensajes.scrollHeight
    animarPendiente()
  }

  async function enviar(turno) {
    if (chat.pendiente) return
    chat.pendiente = true
    turno.error = null
    pintarMensajes()
    try {
      // El panel usa el chatbot del backend; consultarAsistenteChat queda disponible para volver atrás.
      const datos = await consultarChatbot(turno.mensaje)
      chat.id = null
      // Conservar solo lo necesario para mostrar el chat; no guardar series ni resultados voluminosos.
      turno.resultado = resultadoVisible(datos)
      ultimaRevisionEnviada = turno.revision
      pintarContexto()
    } catch (error) {
      turno.error = error.message
    } finally {
      chat.pendiente = false
      guardar()
      if (turno.resultado && !turno.error) porEscribir = turno
      pintarMensajes()
      if (nodos.panel.hidden) notificarRespuesta(Boolean(turno.error))
    }
  }

  function preguntar(texto, limpiar = false) {
    const mensaje = String(texto ?? '').trim()
    if (chat.pendiente || !mensaje || mensaje.length > 2000) return
    const turno = { mensaje, revision: revisionContexto }
    if (revisionContexto !== ultimaRevisionEnviada) turno.contexto = idFicha === null ? {} : { instrumento_id: idFicha }
    chat.turnos.push(turno)
    if (limpiar) nodos.texto.value = ''
    return enviar(turno)
  }

  const acotar = (valor, minimo, maximo) => Math.max(minimo, Math.min(maximo, valor))

  function limitesVentana() {
    const ancho = Math.max(1, globalThis.innerWidth - 32)
    const alto = Math.max(1, globalThis.innerHeight - 100)
    return { izquierda: 16, arriba: 16, derecha: 16 + ancho, abajo: 16 + alto,
      ancho: Math.min(760, ancho), alto: Math.min(800, alto), minAncho: Math.min(320, ancho) }
  }

  function aplicarRectangulo(izquierda, arriba, ancho, alto) {
    Object.assign(nodos.panel.style, { position: 'fixed', right: 'auto', bottom: 'auto',
      left: `${izquierda}px`, top: `${arriba}px`, width: `${ancho}px`, height: `${alto}px`, maxHeight: 'none' })
    tamanoPersonalizado = true
  }

  function terminarArrastre() {
    arrastre = null
    nodos.panel.removeAttribute('data-redimensionando')
  }

  function restablecerTamano() {
    terminarArrastre()
    for (const propiedad of ['position', 'right', 'bottom', 'left', 'top', 'width', 'height', 'max-height']) {
      nodos.panel.style.removeProperty(propiedad)
    }
    tamanoPersonalizado = false
  }

  function ajustarAlViewport() {
    if (movil?.matches) { restablecerTamano(); return }
    if (!tamanoPersonalizado || nodos.panel.hidden) return
    const rect = nodos.panel.getBoundingClientRect(), limite = limitesVentana()
    const ancho = Math.min(rect.width, limite.ancho), alto = Math.min(rect.height, limite.alto)
    aplicarRectangulo(acotar(rect.left, limite.izquierda, limite.derecha - ancho),
      acotar(rect.top, limite.arriba, limite.abajo - alto), ancho, alto)
  }

  function iniciarArrastre(event) {
    const borde = event.target.closest('[data-borde-chat]')?.dataset.bordeChat
    if (!borde || movil?.matches || event.button !== 0 || event.pointerType === 'touch') return
    event.preventDefault()
    const rect = nodos.panel.getBoundingClientRect()
    arrastre = { borde, puntero: event.pointerId, x: event.clientX, y: event.clientY,
      izquierda: rect.left, derecha: rect.right, arriba: rect.top, abajo: rect.bottom,
      minAlto: Math.min(380, rect.height, limitesVentana().alto) }
    nodos.panel.setPointerCapture(event.pointerId)
    nodos.panel.setAttribute('data-redimensionando', borde)
  }

  function moverBorde(event) {
    if (!arrastre || event.pointerId !== arrastre.puntero) return
    const a = arrastre, limite = limitesVentana()
    let { izquierda, derecha, arriba, abajo } = a
    const dx = event.clientX - a.x, dy = event.clientY - a.y
    if (a.borde.includes('o')) izquierda = acotar(a.izquierda + dx, Math.max(limite.izquierda, a.derecha - limite.ancho), a.derecha - limite.minAncho)
    if (a.borde.includes('e')) derecha = acotar(a.derecha + dx, a.izquierda + limite.minAncho, Math.min(limite.derecha, a.izquierda + limite.ancho))
    if (a.borde.includes('n')) arriba = acotar(a.arriba + dy, Math.max(limite.arriba, a.abajo - limite.alto), a.abajo - a.minAlto)
    if (a.borde.includes('s')) abajo = acotar(a.abajo + dy, a.arriba + a.minAlto, Math.min(limite.abajo, a.arriba + limite.alto))
    aplicarRectangulo(izquierda, arriba, derecha - izquierda, abajo - arriba)
  }

  function descartarAviso() {
    clearTimeout(temporizadorAviso)
    temporizadorAviso = null
    nodos.notificacion.hidden = true
  }

  function notificarRespuesta(error) {
    sinLeer = true
    nodos['no-leidos'].hidden = false
    nodos.abrir.setAttribute('aria-label', 'Abrir chat: 1 mensaje nuevo')
    nodos['notificacion-texto'].textContent = error ? 'No se pudo completar la consulta' : 'Tu respuesta está lista'
    descartarAviso()
    nodos.notificacion.hidden = false
    temporizadorAviso = setTimeout(descartarAviso, 7000)
  }

  function sincronizarMovil() {
    if (movil?.matches) restablecerTamano()
    const modal = Boolean(movil?.matches && !nodos.panel.hidden)
    nodos.panel.setAttribute('role', modal ? 'dialog' : 'region')
    if (modal) nodos.panel.setAttribute('aria-modal', 'true')
    else nodos.panel.removeAttribute('aria-modal')
    for (const selector of ['main', '.topbar']) {
      const elemento = document.querySelector?.(selector)
      if (elemento) elemento.inert = modal
    }
  }

  function mostrarPanel(abierto) {
    if (!abierto && typeof TENDENCIAS_CHAT !== 'undefined') TENDENCIAS_CHAT.cerrar()
    nodos.panel.hidden = !abierto
    nodos.abrir.setAttribute('aria-expanded', String(abierto))
    nodos.abrir.setAttribute('aria-label', abierto ? 'Cerrar chat' : 'Abrir chat')
    if (abierto) {
      sinLeer = false
      nodos['no-leidos'].hidden = true
      descartarAviso()
    } else if (sinLeer) nodos.abrir.setAttribute('aria-label', 'Abrir chat: 1 mensaje nuevo')
    sincronizarMovil()
    if (abierto) { ajustarAlViewport(); animarPendiente() }
    else terminarArrastre()
    if (abierto) nodos.texto.focus()
    else nodos.abrir.focus()
  }

  async function abrirFicha(event, enlace) {
    const id = Number(enlace.dataset.instrumento)
    if (!Number.isSafeInteger(id) || id <= 0) return
    const retorno = ['dashboard', 'alertas'].includes(vista) ? { tipo: vista }
      : vista === 'treemap' ? { tipo: 'treemap', area: TREEMAP_AREA, nivel: TREEMAP_NIVEL,
        subarea: TREEMAP_SUBAREA, sistema: TREEMAP_SISTEMA } : null
    event.preventDefault()
    mostrarPanel(false)
    await renderDetalleInstrumento(id, retorno)
  }

  document.addEventListener('DOMContentLoaded', () => {
    nodos = Object.fromEntries(['panel', 'abrir', 'cerrar', 'instrumento', 'mensajes', 'formulario',
      'sugerencia', 'evaluar', 'texto', 'enviar', 'nueva',
      'no-leidos', 'notificacion', 'notificacion-texto', 'descartar'].map(nombre => [nombre, document.getElementById(`asistente-${nombre}`)]))
    recuperar()
    restablecerTamano()
    nodos.panel.onpointerdown = iniciarArrastre
    nodos.panel.onpointermove = moverBorde
    nodos.panel.onpointerup = terminarArrastre
    nodos.panel.onpointercancel = terminarArrastre
    nodos.panel.onlostpointercapture = terminarArrastre
    globalThis.addEventListener?.('resize', ajustarAlViewport)
    globalThis.addEventListener?.('blur', terminarArrastre)
    nodos['no-leidos'].hidden = true
    nodos.notificacion.hidden = true
    nodos.descartar.onclick = descartarAviso
    movil?.addEventListener('change', sincronizarMovil)
    nodos.abrir.onclick = () => mostrarPanel(nodos.panel.hidden)
    nodos.cerrar.onclick = () => mostrarPanel(false)
    nodos.panel.onkeydown = event => {
      if (event.key === 'Escape') mostrarPanel(false)
      if (event.key === 'Tab' && movil?.matches) {
        const controles = [...nodos.panel.querySelectorAll('button:not([disabled]), textarea, [tabindex="0"]')]
          .filter(elemento => elemento.getClientRects().length)
        const primero = controles[0], ultimo = controles.at(-1)
        if (event.shiftKey && document.activeElement === primero) {
          event.preventDefault(); ultimo?.focus()
        } else if (!event.shiftKey && document.activeElement === ultimo) {
          event.preventDefault(); primero?.focus()
        }
      }
    }
    nodos.formulario.onsubmit = event => { event.preventDefault(); return preguntar(nodos.texto.value, true) }
    nodos.texto.onkeydown = event => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault()
        return preguntar(nodos.texto.value, true)
      }
    }
    nodos.evaluar.onclick = () => {
      if (idFicha !== null) return preguntar(`¿Cómo han sido las alertas del instrumento ${tags.get(idFicha) || idFicha}?`)
    }
    nodos.nueva.onclick = () => {
      if (chat.pendiente) return
      if (typeof TENDENCIAS_CHAT !== 'undefined') TENDENCIAS_CHAT.cerrar()
      chat.id = null
      chat.turnos = []
      porEscribir = null
      bienvenidaPendiente = true
      ultimaRevisionEnviada = -1
      guardar()
      pintarMensajes()
      nodos.texto.focus()
    }
    nodos.mensajes.onclick = event => {
      const tendencia = event.target.closest('[data-ver-tendencia]')
      if (tendencia && typeof TENDENCIAS_CHAT !== 'undefined') {
        const indice = Number(tendencia.dataset.verTendencia)
        if (Number.isSafeInteger(indice) && chat.turnos[indice]?.resultado) return TENDENCIAS_CHAT.alternar(indice, chat.turnos[indice].resultado, Number(tendencia.dataset.tendenciaInstrumento), chat.turnos[indice].mensaje)
      }
      const boton = event.target.closest('[data-reintentar]')
      if (boton) {
        const turno = chat.turnos[Number(boton.dataset.reintentar)]
        if (turno && !turno.resultado) return enviar(turno)
      } else {
        const enlace = event.target.closest('a[data-instrumento]')
        if (enlace) return abrirFicha(event, enlace)
      }
    }
    pintarContexto()
  })

  function actualizarEtiqueta(id, tag) {
    if (Number.isSafeInteger(id) && id > 0 && typeof tag === 'string' && tag.trim()) {
      tags.set(id, tag.trim().slice(0, 255))
      if (nodos && idFicha === id) pintarContexto()
    }
  }

  return { cambiarVista, actualizarEtiqueta }
})()
