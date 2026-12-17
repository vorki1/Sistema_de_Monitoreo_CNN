// HTML/URLs del modelo no se ejecutan; solo IDs y TAG del contrato público enlazan.
function crearEnlacesTagsAsistente(enlaces) {
  const mapa = new Map(), ambiguos = new Set()
  for (const enlace of (Array.isArray(enlaces) ? enlaces : []).slice(0, 100)) {
    if (!Number.isSafeInteger(enlace?.instrumento_id) || enlace.instrumento_id <= 0 ||
        enlace.instrumento_id > 2147483647 || typeof enlace.nombre_tag !== 'string' || !enlace.nombre_tag.trim()) continue
    const tag = textoHTML(enlace.nombre_tag.trim())
    if (mapa.has(tag) && mapa.get(tag) !== enlace.instrumento_id) ambiguos.add(tag)
    mapa.set(tag, enlace.instrumento_id)
  }
  ambiguos.forEach(tag => mapa.delete(tag))
  const especiales = new Set([46,42,43,63,94,36,123,125,40,41,124,91,93,92])
  const seguro = s => [...s].map(c => especiales.has(c.charCodeAt(0)) ? String.fromCharCode(92)+c : c).join('')
  const patron = mapa.size ? new RegExp('(^|[^A-Za-z0-9_.-])(' + [...mapa.keys()].sort((a,b)=>b.length-a.length).map(seguro).join('|') + ')(?![A-Za-z0-9_.-])','g') : null
  return {
    texto: html => patron ? html.replace(patron, (_, antes, tag) => `${antes}<a href="#app" data-instrumento="${mapa.get(tag)}">${tag}</a>`) : html,
    codigo: html => {
      const tag = html.startsWith('<code>') && html.endsWith('</code>') ? html.slice(6,-7) : null
      return tag && mapa.has(tag) ? `<a href="#app" data-instrumento="${mapa.get(tag)}">${html}</a>` : html
    }
  }
}

const MARKDOWN_ASISTENTE = typeof marked === 'undefined' ? null : {
  parse(texto, enlaces = []) {
    const tags = crearEnlacesTagsAsistente(enlaces)
      const renderer = new marked.Renderer()
      const renderTexto = renderer.text
      const renderCodigo = renderer.codespan
      renderer.html = ({ text }) => textoHTML(text)
      renderer.link = function ({ tokens }) { return this.parser.parseInline(tokens) }
      renderer.image = ({ text }) => textoHTML(text)
      renderer.text = function (token) {
        const html = renderTexto.call(this, token)
        return token.tokens ? html : tags.texto(html)
      }
      renderer.codespan = function (token) { return tags.codigo(renderCodigo.call(this, token)) }
      return new marked.Marked({ renderer, gfm:true, breaks:true, async:false }).parse(texto)
  }
}

function formatearRespuestaAsistente(texto, enlaces = []) {
  const tags = crearEnlacesTagsAsistente(enlaces)
  try { if (MARKDOWN_ASISTENTE) return MARKDOWN_ASISTENTE.parse(texto, enlaces) } catch { /* Alternativa segura. */ }
  return '<p>'+tags.texto(textoHTML(texto)).replaceAll(String.fromCharCode(13),'').split(String.fromCharCode(10)).join('<br>')+'</p>'
}
