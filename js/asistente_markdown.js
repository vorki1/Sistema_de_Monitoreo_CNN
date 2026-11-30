// Solo el renderizador genera etiquetas. El HTML y las URL del modelo no se ejecutan.
const MARKDOWN_ASISTENTE = (() => {
  if (typeof marked === 'undefined') return null
  const renderer = new marked.Renderer()
  renderer.html = ({ text }) => textoHTML(text)
  renderer.link = function ({ tokens }) { return this.parser.parseInline(tokens) }
  renderer.image = ({ text }) => textoHTML(text)
  return new marked.Marked({ renderer, gfm: true, breaks: true, async: false })
})()

function formatearRespuestaAsistente(texto) {
  try {
    if (MARKDOWN_ASISTENTE) return MARKDOWN_ASISTENTE.parse(texto)
  } catch { /* Una respuesta mal formada no debe impedir usar el chat. */ }
  return `<p>${textoHTML(texto).replace(/\r?\n/g, '<br>')}</p>`
}

