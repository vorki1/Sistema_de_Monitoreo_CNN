const { test } = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')

function entorno() {
  const contexto = vm.createContext({})
  for (const archivo of ['api', 'instrumento_editor']) {
    vm.runInContext(readFileSync(join(__dirname, `../js/${archivo}.js`), 'utf8'), contexto)
  }
  // Mismo escape de texto compartido por las vistas.
  vm.runInContext(readFileSync(join(__dirname, '../js/alertas.js'), 'utf8'), contexto)
  return codigo => vm.runInContext(codigo, contexto)
}

test('selectores de instrumentos separan subáreas y sistemas repetidos por contexto', () => {
  const ejecutar = entorno()
  ejecutar(`var jerarquiaPrueba = [
    {area:'3200',subarea:'Bombeo',sistema:'Bomba 1'},
    {area:'3300',subarea:'Bombeo',sistema:'Bomba 2'},
    {area:'3200',subarea:'Molienda',sistema:'Molino'}]`)
  assert.equal(JSON.stringify(ejecutar("valoresJerarquiaInstrumento(jerarquiaPrueba,'sistema','3200','Bombeo')")), '["Bomba 1"]')
  assert.equal(JSON.stringify(ejecutar("valoresJerarquiaInstrumento(jerarquiaPrueba,'subarea','3200')")), '["Bombeo","Molienda"]')
})

test('las opciones de edición escapan etiquetas y valores del catálogo', () => {
  const ejecutar = entorno()
  const html = ejecutar(`opcionesSelectorInstrumento(['\"><img src=x>'], '\"><img src=x>', 'Selecciona')`)
  assert.ok(!html.includes('<img'))
  assert.ok(html.includes('&lt;img'))
  assert.ok(html.includes(' selected'))
})

test('una unidad actual ausente de la lista se conserva visible sin duplicarla', () => {
  const ejecutar = entorno()
  const html = ejecutar("opcionesSelectorInstrumento(['bar','m/s'],'unidad nueva','Selecciona')")
  assert.ok(html.includes('value="unidad nueva" selected'))
  assert.equal((html.match(/value="unidad nueva"/g) || []).length, 1)
})
