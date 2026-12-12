import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { TemplatesPanel } from './TemplatesPanel'
import type { TemplatesClient } from './templatesClient'

it('keeps the labeled area picker keyboard-focusable and selectable', async () => {
  const client: TemplatesClient = {
    list: vi.fn(async () => ({ ok: true as const, data: [] })),
    saveDraft: vi.fn(),
    publish: vi.fn(),
  }
  const user = userEvent.setup()
  render(<TemplatesPanel client={client} />)
  await screen.findByText('No hay plantillas todavía.')
  await user.click(screen.getByRole('button', { name: 'Nueva plantilla' }))
  const area = screen.getByRole('combobox', { name: 'Área' })
  expect(area).toHaveValue('vehicles')
  await user.tab()
  await user.tab()
  await user.tab()
  expect(area).toHaveFocus()
  await user.selectOptions(area, 'prevention')
  expect(area).toHaveDisplayValue('Prevención')
})

it('edits and publishes the ordered vehicle checklist, then saves changes as a new draft', async () => {
  const draft = {
    id: 'v1', templateId: 'template', version: 1, title: 'Montacargas', area: 'vehicles',
    items: ['Baliza', 'Luces LED'], publishedAt: null,
  } as const
  const client = {
    list: vi.fn<TemplatesClient['list']>().mockResolvedValue({ ok: true, data: [] }),
    saveDraft: vi.fn<TemplatesClient['saveDraft']>()
      .mockResolvedValueOnce({ ok: true, data: draft })
      .mockResolvedValueOnce({ ok: true, data: { ...draft, id: 'v2', version: 2, items: ['Baliza revisada', 'Luces LED'] } }),
    publish: vi.fn<TemplatesClient['publish']>()
      .mockResolvedValue({ ok: true, data: { ...draft, publishedAt: '2026-12-09T10:00:00Z' } }),
  }
  const user = userEvent.setup()
  render(<TemplatesPanel client={client} />)
  expect(await screen.findByText('No hay plantillas todavía.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Nueva plantilla' }))
  await user.type(screen.getByLabelText('Título'), 'Montacargas')
  await user.type(screen.getByLabelText('Ítem 1'), 'Luces')
  await user.click(screen.getByRole('button', { name: 'Agregar ítem' }))
  await user.type(screen.getByLabelText('Ítem 2'), 'Baliza')
  await user.click(screen.getByRole('button', { name: 'Agregar ítem' }))
  await user.type(screen.getByLabelText('Ítem 3'), 'Quitar')
  await user.click(screen.getByRole('button', { name: 'Eliminar ítem 3' }))
  await user.click(screen.getByRole('button', { name: 'Subir ítem 2' }))
  await user.type(screen.getByLabelText('Ítem 2'), ' LED')

  expect(screen.getByRole('button', { name: 'Publicar versión' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
  expect(await screen.findByText('Borrador guardado: v1.')).toBeInTheDocument()
  expect(client.saveDraft).toHaveBeenNthCalledWith(1, {
    templateId: null, expectedVersionId: null, title: 'Montacargas', area: 'vehicles', items: ['Baliza', 'Luces LED'],
  })
  await user.click(screen.getByRole('button', { name: 'Publicar versión' }))
  expect(await screen.findByText('Versión publicada: v1.')).toBeInTheDocument()
  expect(client.publish).toHaveBeenCalledExactlyOnceWith('template', 'v1')
  expect(screen.getByRole('button', { name: 'Publicar versión' })).toBeDisabled()

  await user.type(screen.getByLabelText('Ítem 1'), ' revisada')
  await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
  expect(await screen.findByText('Borrador guardado: v2.')).toBeInTheDocument()
  expect(client.saveDraft).toHaveBeenNthCalledWith(2, {
    templateId: 'template', expectedVersionId: 'v1', title: 'Montacargas', area: 'vehicles', items: ['Baliza revisada', 'Luces LED'],
  })
})

it('does not automatically repeat or allow another save with an unconfirmed result', async () => {
  const client = {
    list: vi.fn<TemplatesClient['list']>().mockResolvedValue({ ok: true, data: [] }),
    saveDraft: vi.fn<TemplatesClient['saveDraft']>().mockResolvedValue({ ok: false, reason: 'unconfirmed' }),
    publish: vi.fn<TemplatesClient['publish']>(),
  }
  const user = userEvent.setup()
  render(<TemplatesPanel client={client} />)
  await screen.findByText('No hay plantillas todavía.')
  await user.click(screen.getByRole('button', { name: 'Nueva plantilla' }))
  await user.type(screen.getByLabelText('Título'), 'Montacargas')
  await user.type(screen.getByLabelText('Ítem 1'), 'Baliza')
  await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos confirmar el estado')
  expect(screen.getByLabelText('Título')).toHaveValue('Montacargas')
  expect(screen.getByRole('button', { name: 'Guardar borrador' })).toBeDisabled()
  expect(client.saveDraft).toHaveBeenCalledTimes(1)
  await user.click(screen.getByRole('button', { name: 'Actualizar lista' }))
  expect(await screen.findByRole('button', { name: 'Nueva plantilla' })).toBeEnabled()
  expect(screen.queryByLabelText('Título')).not.toBeInTheDocument()
  expect(client.saveDraft).toHaveBeenCalledTimes(1)
})
