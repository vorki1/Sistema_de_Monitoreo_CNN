(() => {
  const raiz = document.documentElement
  const clave = 'cnn-tema'
  let tema = 'claro'

  try {
    if (localStorage.getItem(clave) === 'oscuro') tema = 'oscuro'
  } catch {
    // El cambio de tema también funciona sin almacenamiento.
  }

  raiz.dataset.tema = tema

  document.addEventListener('DOMContentLoaded', () => {
    const boton = document.getElementById('cambiar-tema')
    const actualizarBoton = () => {
      const oscuro = raiz.dataset.tema === 'oscuro'
      boton.setAttribute('aria-pressed', String(oscuro))
      boton.title = oscuro ? 'Activar modo claro' : 'Activar modo oscuro'
    }

    actualizarBoton()
    boton.hidden = false
    boton.addEventListener('click', () => {
      tema = raiz.dataset.tema === 'oscuro' ? 'claro' : 'oscuro'
      raiz.dataset.tema = tema
      actualizarBoton()
      try {
        localStorage.setItem(clave, tema)
      } catch {
        // La preferencia se mantiene durante la sesión de la página.
      }
      actualizarTemaGraficoHistorico()
    })
  })
})()
