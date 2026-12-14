// Edición del catálogo desde la ficha; la confirmación se valida en el servidor.
function valoresJerarquiaInstrumento(jerarquia, campo, area = null, subarea = null) {
  return [...new Set(jerarquia.filter(fila =>
    (area === null || fila.area === area) && (subarea === null || fila.subarea === subarea))
    .map(fila => fila[campo]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))
}

function opcionesSelectorInstrumento(valores, actual, titulo) {
  const lista = actual && !valores.includes(actual) ? [actual, ...valores] : valores
  return `<option value="">${textoHTML(titulo)}</option>` + lista.map(valor =>
    `<option value="${textoHTML(valor)}"${valor === actual ? ' selected' : ''}>${textoHTML(valor)}</option>`).join('')
}

function iniciarEditorInstrumento(id, info, alGuardar) {
  const contenedor = document.querySelector('.detalle-ficha-instrumento')
  if (!contenedor) return
  const datos = { ...info }
  let opciones = null
  let ocupado = false
  const campos = [['Descripción', 'Descripcion'], ['Área', 'Area'], ['Subárea', 'Subarea'],
    ['Sistema', 'Sistema'], ['Unidad de ingeniería', 'Unidad_de_Ingenieria']]
  const vigente = () => contenedor.isConnected
  function mostrar(guardado = false) {
    contenedor.innerHTML = `<div class="instrumento-identidad"><div><span class="instrumento-etiqueta">Identificador de Metris</span><strong>${textoHTML(String(id))}</strong></div><div><span class="instrumento-etiqueta">TAG CNN</span><strong>${textoHTML(datos.Nombre_TAG || 'Sin TAG')}</strong></div><span class="instrumento-chip">Catálogo</span></div>
      <dl class="instrumento-datos">${campos.map(([titulo, campo]) =>
        `<div${campo === 'Descripcion' ? ' class="instrumento-descripcion"' : ''}><dt>${titulo}</dt><dd>${textoHTML(datos[campo] || '—')}</dd></div>`).join('')}</dl>
      <div class="instrumento-pie"><span role="status">${guardado ? '✓ Cambios guardados en el catálogo y Excel.' : 'Información del catálogo de instrumentos.'}</span>
      <button id="editar-instrumento" class="btn-accion" type="button">Editar información</button></div>`
    contenedor.querySelector('#editar-instrumento').onclick = abrir
  }
  async function abrir() {
    if (ocupado) return
    ocupado = true
    const boton = contenedor.querySelector('#editar-instrumento')
    boton.disabled = true
    boton.textContent = 'Cargando opciones…'
    try {
      opciones = await consultarAPI('/instrumento/opciones-edicion')
      if (!Array.isArray(opciones.jerarquia) || !Array.isArray(opciones.unidades)) throw new Error('No se pudieron cargar las opciones de edición.')
      if (vigente()) formulario()
    } catch (error) {
      if (vigente()) {
        mostrar()
        const aviso = document.createElement('p')
        aviso.setAttribute('role', 'alert')
        aviso.textContent = error.message
        contenedor.append(aviso)
      }
    } finally { ocupado = false }
  }
  function formulario() {
    const areas = valoresJerarquiaInstrumento(opciones.jerarquia, 'area')
    const subareas = valoresJerarquiaInstrumento(opciones.jerarquia, 'subarea', datos.Area)
    const sistemas = valoresJerarquiaInstrumento(opciones.jerarquia, 'sistema', datos.Area, datos.Subarea)
    contenedor.innerHTML = `<div class="instrumento-identidad"><div><span class="instrumento-etiqueta">Identificador de Metris</span><strong>${textoHTML(String(id))}</strong></div><div><span class="instrumento-etiqueta">TAG CNN</span><strong>${textoHTML(datos.Nombre_TAG || 'Sin TAG')}</strong></div><span class="instrumento-chip">Editando</span></div>
      <form id="formulario-editar-instrumento" class="instrumento-formulario">
        <label class="instrumento-descripcion">Descripción<textarea name="descripcion" maxlength="500" rows="3" required>${textoHTML(datos.Descripcion || '')}</textarea></label>
        <label>Área<select name="area" required>${opcionesSelectorInstrumento(areas, datos.Area, 'Selecciona un área')}</select></label>
        <label>Subárea<select name="subarea" required>${opcionesSelectorInstrumento(subareas, datos.Subarea, 'Selecciona una subárea')}</select></label>
        <label>Sistema<select name="sistema" required>${opcionesSelectorInstrumento(sistemas, datos.Sistema, 'Selecciona un sistema')}</select></label>
        <label>Unidad de ingeniería<select name="unidad" required>${opcionesSelectorInstrumento(opciones.unidades, datos.Unidad_de_Ingenieria, 'Selecciona una unidad')}<option value="__nueva_unidad__">＋ Añadir nueva unidad…</option></select></label>
        <label id="campo-nueva-unidad" class="instrumento-descripcion" hidden>Nueva unidad de ingeniería<input name="nueva_unidad" type="text" maxlength="100" placeholder="Escribe la unidad tal como debe mostrarse"></label>
        <p class="instrumento-nota instrumento-descripcion">Los cambios se aplican al catálogo y Excel. Las alertas existentes conservan su información.</p>
        <p id="error-edicion-instrumento" class="instrumento-descripcion" role="alert"></p>
        <div class="instrumento-acciones instrumento-descripcion"><button class="btn-accion instrumento-cancelar" type="button">Cancelar</button><button class="btn-accion" type="submit">Guardar cambios</button></div>
      </form>
      <dialog class="instrumento-confirmacion" aria-labelledby="titulo-confirmar-instrumento">
        <form id="confirmar-edicion-instrumento"><h3 id="titulo-confirmar-instrumento">Confirmar cambios</h3><p>Guardar la información de <strong>${textoHTML(datos.Nombre_TAG || 'este instrumento')}</strong>.</p>
          <label>Clave de confirmación<input name="clave" type="password" required maxlength="200" autocomplete="off"></label>
          <p id="error-clave-instrumento" role="alert"></p>
          <div class="instrumento-acciones"><button class="btn-accion instrumento-cancelar" type="button">Volver</button><button class="btn-accion" type="submit">Confirmar y guardar</button></div>
        </form>
      </dialog>`
    const form = contenedor.querySelector('#formulario-editar-instrumento')
    const selector = nombre => form.elements.namedItem(nombre)
    const dialogo = contenedor.querySelector('dialog')
    const confirmacion = contenedor.querySelector('#confirmar-edicion-instrumento')
    const clave = confirmacion.elements.namedItem('clave')
    selector('area').onchange = () => {
      selector('subarea').innerHTML = opcionesSelectorInstrumento(valoresJerarquiaInstrumento(opciones.jerarquia, 'subarea', selector('area').value), null, 'Selecciona una subárea')
      selector('sistema').innerHTML = opcionesSelectorInstrumento([], null, 'Selecciona una subárea primero')
    }
    selector('subarea').onchange = () => {
      selector('sistema').innerHTML = opcionesSelectorInstrumento(valoresJerarquiaInstrumento(opciones.jerarquia, 'sistema', selector('area').value, selector('subarea').value), null, 'Selecciona un sistema')
    }
    selector('unidad').onchange = () => {
      const nueva = selector('unidad').value === '__nueva_unidad__'
      contenedor.querySelector('#campo-nueva-unidad').hidden = !nueva
      selector('nueva_unidad').required = nueva
      if (nueva) selector('nueva_unidad').focus()
    }
    form.querySelector('.instrumento-cancelar').onclick = () => mostrar()
    confirmacion.querySelector('.instrumento-cancelar').onclick = () => { if (!ocupado) dialogo.close() }
    dialogo.onclose = () => { clave.value = '' }
    dialogo.oncancel = event => { if (ocupado) event.preventDefault() }
    form.onsubmit = event => {
      event.preventDefault()
      if (ocupado || !form.reportValidity()) return
      contenedor.querySelector('#error-clave-instrumento').textContent = ''
      dialogo.showModal()
      clave.focus()
    }
    confirmacion.onsubmit = async event => {
      event.preventDefault()
      if (ocupado || !confirmacion.reportValidity()) return
      const cuerpo = { descripcion: selector('descripcion').value.trim(), area: selector('area').value,
        subarea: selector('subarea').value, sistema: selector('sistema').value,
        unidad_de_ingenieria: (selector('unidad').value === '__nueva_unidad__' ? selector('nueva_unidad').value : selector('unidad').value).trim(),
        modificado_en: datos.modificado_en, clave: clave.value }
      clave.value = ''
      ocupado = true
      confirmacion.querySelectorAll('button').forEach(b => { b.disabled = true })
      const botonGuardar = confirmacion.querySelector('button[type=submit]')
      botonGuardar.textContent = 'Guardando…'
      confirmacion.setAttribute('aria-busy', 'true')
      try {
        const actual = await consultarAPI(`/instrumento/${encodeURIComponent(id)}/editar`, { body: cuerpo })
        if (!vigente()) return
        Object.assign(datos, actual)
        alGuardar?.(actual)
        dialogo.close()
        mostrar(true)
      } catch (error) {
        if (vigente()) {
          contenedor.querySelector('#error-clave-instrumento').textContent = error.message
          clave.focus()
        }
      } finally {
        cuerpo.clave = ''
        ocupado = false
        if (vigente()) {
          confirmacion.querySelectorAll('button').forEach(b => { b.disabled = false })
          botonGuardar.textContent = 'Confirmar y guardar'
          confirmacion.removeAttribute('aria-busy')
        }
      }
    }
    selector('descripcion').focus()
  }
  mostrar()
}
