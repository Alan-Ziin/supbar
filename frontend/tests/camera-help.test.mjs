import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraHelp } from '../src/operations/cameraHelp.js'

test('permissão negada pela biblioteca orienta a liberar a câmera no site', () => {
  const help = cameraHelp({
    kind: 'permission-denied',
    message: 'Permission denied',
  })
  assert.match(help.title, /Permita/)
  assert.match(help.detail, /permissões do site/)
})
test('erros nativos de permissão também recebem orientação em português', () => {
  assert.match(
    cameraHelp(new DOMException('blocked', 'NotAllowedError')).title,
    /Permita/
  )
  assert.match(
    cameraHelp({ cause: { name: 'SecurityError' } }).title,
    /Permita/
  )
})
test('câmera ausente não é apresentada como falta de permissão', () => {
  assert.match(cameraHelp({ kind: 'no-camera' }).title, /não encontrada/)
  assert.match(cameraHelp({ name: 'NotFoundError' }).detail, /conexão/)
})
test('câmera ocupada orienta fechar outros aplicativos', () => {
  assert.match(
    cameraHelp({ kind: 'in-use' }).detail,
    /Feche outros aplicativos/
  )
})
test('navegador sem suporte ou contexto inseguro orienta abrir o endereço seguro', () => {
  for (const kind of ['unsupported', 'insecure-context'])
    assert.match(cameraHelp({ kind }).detail, /https/)
})
test('falhas desconhecidas têm orientação útil sem expor mensagem técnica', () => {
  assert.match(cameraHelp(null).detail, /permissão/)
  assert.doesNotMatch(
    cameraHelp({ kind: 'unknown', message: 'internal stack' }).detail,
    /internal stack/
  )
})
