// Efecto de escritura del chat: revela de a poco el HTML ya saneado de una respuesta, sin volver a interpretarlo.
// Dura entre 0,5 y 2,5 s según el largo; con «reducir movimiento» o sin requestAnimationFrame muestra todo de inmediato.
const ESCRITURA_CHAT = (() => {
  let actual = null
  const reducido = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true

  function textos(nodo, salida = []) {
    for (const hijo of Array.from(nodo?.childNodes ?? [])) {
      if (hijo.nodeType === 3) { if (hijo.nodeValue) salida.push(hijo) }
      else if (hijo.nodeType === 1) textos(hijo, salida)
    }
    return salida
  }

  function cancelar() {
    if (actual) actual.terminar()
  }

  function escribir(contenedor, { alAvanzar, alTerminar } = {}) {
    cancelar()
    const raf = globalThis.requestAnimationFrame
    const lista = textos(contenedor)
    const total = lista.reduce((suma, nodo) => suma + nodo.nodeValue.length, 0)
    if (!total || reducido() || typeof raf !== 'function' || typeof document?.createElement !== 'function' ||
        typeof contenedor.querySelectorAll !== 'function') {
      alTerminar?.()
      return false
    }
    const ocultos = Array.from(contenedor.querySelectorAll('*'))
    const originales = lista.map(nodo => nodo.nodeValue)
    ocultos.forEach(elemento => elemento.setAttribute('data-pendiente', ''))
    lista.forEach(nodo => { nodo.nodeValue = '' })
    const cursor = document.createElement('span')
    cursor.className = 'asistente-cursor'
    cursor.setAttribute('aria-hidden', 'true')
    contenedor.setAttribute('aria-busy', 'true')
    const duracion = Math.min(2500, Math.max(500, total * 12))
    const porCuadro = Math.max(1, Math.ceil(total / (duracion / 16)))
    let indice = 0, posicion = 0, cuadro = null, activo = true

    function mostrar(nodo) {
      for (let padre = nodo.parentNode; padre && padre !== contenedor; padre = padre.parentNode) padre.removeAttribute?.('data-pendiente')
    }

    function terminar() {
      if (!activo) return
      activo = false
      if (cuadro !== null) globalThis.cancelAnimationFrame?.(cuadro)
      lista.forEach((nodo, i) => { nodo.nodeValue = originales[i] })
      ocultos.forEach(elemento => elemento.removeAttribute('data-pendiente'))
      cursor.remove?.()
      contenedor.removeAttribute('aria-busy')
      if (actual?.terminar === terminar) actual = null
      alTerminar?.()
    }

    function paso() {
      cuadro = null
      if (!activo) return
      let resto = porCuadro
      while (resto > 0 && indice < lista.length) {
        const nodo = lista[indice], texto = originales[indice]
        if (posicion === 0) { mostrar(nodo); nodo.after?.(cursor) }
        const avance = Math.min(resto, texto.length - posicion)
        posicion += avance
        resto -= avance
        nodo.nodeValue = texto.slice(0, posicion)
        if (posicion >= texto.length) { indice++; posicion = 0 }
      }
      alAvanzar?.()
      if (indice >= lista.length) terminar()
      else cuadro = raf(paso)
    }

    actual = { terminar }
    cuadro = raf(paso)
    return true
  }

  return { escribir, cancelar }
})()
