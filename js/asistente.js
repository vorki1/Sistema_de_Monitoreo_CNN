const ASISTENTE = (() => {
  const conversaciones = new Map()
  let vista = 'dashboard'
  let idFicha = null
  let nodos

  function conversacionActual() {
    const soloOperativas = vista !== 'alertas'
    const clave = idFicha === null ? vista : `ficha:${idFicha}:${soloOperativas}`
    if (!conversaciones.has(clave)) conversaciones.set(clave, { id: idFicha, soloOperativas, turnos: [], pendiente: false })
    return conversaciones.get(clave)
  }

  function cambiarVista(nuevaVista, instrumento) {
    const id = instrumento == null ? null : Number(instrumento)
    if (vista === nuevaVista && idFicha === id) return
    vista = nuevaVista
    idFicha = id
    if (nodos) pintarContexto()
  }

  function pintarContexto() {
    nodos.general.hidden = idFicha !== null
    nodos.ficha.hidden = idFicha === null
    const alcance = vista === 'alertas' ? 'Todos los niveles' : 'Críticas y emergencias'
    nodos.instrumento.textContent = idFicha === null ? `Alertas activas · ${alcance}` : `Instrumento ${idFicha} · ${alcance}`
    pintarMensajes()
  }

  function pintarListado(alertas, consulta) {
    if (!alertas?.length) return ''
    const destacadas = consulta === 'destacadas'
    const filas = alertas.map(alerta => `<li>
      <a href="#app" data-instrumento="${alerta.identificador}">Instrumento ${alerta.identificador}</a>
      <span> · Episodio ${alerta.id}</span>
      <p>${textoHTML(alerta.nivel_alerta)} · ${renderTipoAlerta(alerta.tipo_alerta)}</p>
      <p>${alerta.ciclos} ciclos registrados · Inicio ${textoHTML(formatearFechaAlerta(alerta.fecha_inicio))}</p>
    </li>`).join('')
    return `<details class="asistente-listado" ${destacadas ? 'open' : ''}>
      <summary>${destacadas ? 'Instrumentos y alertas destacadas' : `Ver listado completo (${alertas.length})`}</summary>
      <ol>${filas}</ol>
    </details>`
  }

  function pintarMensajes() {
    const chat = conversacionActual()
    nodos.formulario.querySelectorAll('button').forEach(boton => {
      boton.disabled = chat.pendiente
    })
    nodos.mensajes.innerHTML = chat.turnos.map((turno, indice) => `
      <article>
        <p class="asistente-mensaje asistente-usuario"><strong>Tú</strong><br>${textoHTML(turno.etiqueta)}</p>
        <div class="asistente-mensaje">
          <strong>Asistente</strong>
          ${turno.resultado ? `<p class="asistente-respuesta">${textoHTML(turno.resultado.respuesta)}</p>
            ${chat.id === null ? pintarListado(turno.resultado.alertas, turno.consulta)
              : '<a href="#historial-alertas-instrumento" data-ver-historial>Ver historial en la ficha</a>'}`
            : turno.error ? `<p>${textoHTML(turno.error)}</p>
            <button class="btn-accion" data-reintentar="${indice}" ${chat.pendiente ? 'disabled' : ''}>Reintentar</button>`
            : '<p>Analizando los registros de alertas…</p>'}
        </div>
      </article>`).join('') || (chat.id === null
      ? '<p>Consulta qué alertas activas predominan o cuáles merecen una revisión primero.</p>'
      : '<p>Consulta el estado de las alertas activas o el historial del instrumento.</p>')
    nodos.mensajes.scrollTop = nodos.mensajes.lastElementChild?.offsetTop ?? 0
  }

  async function enviar(chat, turno) {
    if (chat.pendiente) return
    chat.pendiente = true
    turno.error = null
    pintarMensajes()
    try {
      turno.resultado = chat.id === null
        ? await consultarAsistenteGeneral(turno.consulta, chat.soloOperativas)
        : { respuesta: await consultarAsistenteInstrumento(chat.id, turno.consulta, chat.soloOperativas) }
    } catch (error) {
      turno.error = error.message
    } finally {
      chat.pendiente = false
      if (chat === conversacionActual()) pintarMensajes()
    }
  }

  function mostrarPanel(abierto) {
    nodos.panel.hidden = !abierto
    nodos.abrir.setAttribute('aria-expanded', String(abierto))
    nodos.abrir.setAttribute('aria-label', abierto ? 'Cerrar chat' : 'Abrir chat')
    if (abierto) {
      const preguntas = idFicha === null ? nodos.general : nodos.ficha
      const destino = preguntas.querySelector('button:not(:disabled)') ?? nodos.mensajes
      destino.focus()
    } else {
      nodos.abrir.focus()
    }
  }

  async function abrirFicha(event, enlace) {
    const verHistorial = enlace.hasAttribute('data-ver-historial')
    const id = verHistorial ? idFicha : Number(enlace.dataset.instrumento)
    const retorno = ['dashboard', 'alertas'].includes(vista) ? { tipo: vista }
      : vista === 'treemap' ? { tipo: 'treemap', area: TREEMAP_AREA, nivel: TREEMAP_NIVEL,
        subarea: TREEMAP_SUBAREA, sistema: TREEMAP_SISTEMA } : null
    event.preventDefault()
    mostrarPanel(false)
    let historial = document.getElementById('historial-alertas-instrumento')
    if (!verHistorial || !historial) {
      await renderDetalleInstrumento(id, verHistorial ? RETORNO_DETALLE : retorno)
      historial = document.getElementById('historial-alertas-instrumento')
    }
    if (historial?.dataset.instrumento === String(id)) {
      const destino = verHistorial ? historial : document.getElementById('app')
      destino.tabIndex = -1
      destino.focus({ preventScroll: true })
      destino.scrollIntoView({ block: 'start' })
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    nodos = Object.fromEntries([
      'panel', 'abrir', 'cerrar', 'instrumento', 'mensajes', 'formulario', 'general', 'ficha'
    ].map(nombre => [nombre, document.getElementById(`asistente-${nombre}`)]))
    nodos.abrir.onclick = () => mostrarPanel(nodos.panel.hidden)
    nodos.cerrar.onclick = () => mostrarPanel(false)
    nodos.panel.onkeydown = event => {
      if (event.key === 'Escape') mostrarPanel(false)
    }
    nodos.formulario.onsubmit = event => {
      event.preventDefault()
      const chat = conversacionActual()
      if (chat.pendiente || !event.submitter) return
      const turno = { consulta: event.submitter.value, etiqueta: event.submitter.textContent.trim() }
      chat.turnos.push(turno)
      nodos.mensajes.focus()
      enviar(chat, turno)
    }
    nodos.mensajes.onclick = event => {
      const boton = event.target.closest('[data-reintentar]')
      if (boton) {
        const chat = conversacionActual()
        nodos.mensajes.focus()
        enviar(chat, chat.turnos[Number(boton.dataset.reintentar)])
      } else {
        const enlace = event.target.closest('a[data-ver-historial], a[data-instrumento]')
        if (enlace) abrirFicha(event, enlace)
      }
    }
    pintarContexto()
  })

  return { cambiarVista }
})()
