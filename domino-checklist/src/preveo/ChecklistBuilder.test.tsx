import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { ChecklistBuilder } from './ChecklistBuilder'

function mount() {
  const onSave = vi.fn()
  const onPublish = vi.fn()
  const onPreview = vi.fn()
  const onCancel = vi.fn()
  render(<ChecklistBuilder onSave={onSave} onPublish={onPublish} onPreview={onPreview} onCancel={onCancel} />)
  return { onSave, onPublish, onPreview, onCancel }
}

it('reports actionable publication errors and does not publish invalid or cancelled input', async () => {
  const user = userEvent.setup()
  const { onSave, onPublish } = mount()
  await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ status: 'draft', title: '', questions: [] }))
  await user.click(screen.getByRole('button', { name: 'Publicar' }))
  expect(screen.getAllByRole('alert').map(alert => alert.textContent)).toEqual([
    'Ingresá un nombre para el checklist.', 'Agregá al menos una pregunta y completá su texto.',
  ])
  expect(onPublish).not.toHaveBeenCalled()
  await user.type(screen.getByRole('textbox', { name: 'Nombre' }), 'Inspección nueva')
  await user.click(screen.getByRole('button', { name: 'Añadir pregunta' }))
  await user.click(screen.getByRole('button', { name: 'Publicar' }))
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(screen.getAllByRole('alert')[0]).toHaveTextContent('Agregá al menos una pregunta y completá su texto.')
  expect(onPublish).not.toHaveBeenCalled()
})

it('opens and closes ordered sections accessibly and preserves their order when moving them', async () => {
  const user = userEvent.setup()
  const { onSave } = mount()
  await user.click(screen.getByRole('button', { name: 'Agregar sección' }))
  expect(screen.getAllByRole('textbox', { name: 'Nombre de sección' })).toHaveLength(2)
  await user.click(screen.getByRole('button', { name: 'Sección 1' }))
  await waitFor(() => expect(screen.getAllByRole('textbox', { name: 'Nombre de sección' })).toHaveLength(1))
  await user.click(screen.getByRole('button', { name: 'Sección 1' }))
  expect(screen.getAllByRole('textbox', { name: 'Nombre de sección' })).toHaveLength(2)
  await user.click(screen.getAllByRole('button', { name: 'Bajar sección' })[0])
  await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
  expect(onSave.mock.calls[0][0].sections.map((section: { title: string }) => section.title)).toEqual(['Sección 2', 'Sección 1'])
})

it('authors and reorders stable questions, saves without publishing, and previews the ordered model', async () => {
  const user = userEvent.setup()
  const { onSave, onPublish, onPreview } = mount()
  await user.type(screen.getByRole('textbox', { name: 'Nombre' }), 'Seguridad')
  await user.click(screen.getByRole('button', { name: 'Añadir pregunta' }))
  await user.type(screen.getByRole('textbox', { name: 'Pregunta' }), 'Revisar extintor')
  await user.click(screen.getByRole('button', { name: 'Añadir pregunta' }))
  const questions = screen.getAllByRole('textbox', { name: 'Pregunta' })
  await user.type(questions[1], 'Verificar salida')
  await user.click(screen.getAllByRole('checkbox', { name: 'Respuesta obligatoria' })[1])
  const questionTwo = within(screen.getByRole('heading', { name: 'Pregunta 2' }).closest('article')!)
  const responseType = questionTwo.getByRole('textbox', { name: /^Tipo de respuesta/ })
  responseType.focus()
  await user.keyboard('{ArrowDown}{End}{Enter}')
  const photoRule = questionTwo.getByRole('textbox', { name: /^Regla de foto/ })
  photoRule.focus()
  await user.keyboard('{ArrowDown}{End}{Enter}')
  await user.click(screen.getByRole('button', { name: 'Subir pregunta 2 de Sección 1' }))
  await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
  const saved = onSave.mock.calls[0][0]
  expect(saved.status).toBe('draft')
  expect(saved.version).toBe(1)
  expect(saved.questions.map((item: { text: string }) => item.text)).toEqual(['Verificar salida', 'Revisar extintor'])
  expect(saved.questions[0]).toMatchObject({ required: false, allowsNotApplicable: false, photoPolicy: 'anyAnswered' })
  expect(new Set(saved.questions.map((item: { id: string }) => item.id)).size).toBe(2)
  expect(onPublish).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Vista previa' }))
  expect(onPreview.mock.calls[0][0].questions.map((item: { text: string }) => item.text)).toEqual(['Verificar salida', 'Revisar extintor'])
  await user.click(screen.getByRole('button', { name: 'Publicar' }))
  const confirmation = await screen.findByRole('dialog', { name: 'Confirmar publicación' })
  await waitFor(() => expect(within(confirmation).getByRole('button', { name: 'Cancelar' })).toHaveFocus())
  await user.click(within(confirmation).getByRole('button', { name: 'Cancelar' }))
  expect(onPublish).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Publicar' }))
  const confirmAgain = await screen.findByRole('dialog', { name: 'Confirmar publicación' })
  await user.click(within(confirmAgain).getByRole('button', { name: 'Confirmar publicación' }))
  expect(onPublish).toHaveBeenCalledTimes(1)
  expect(onPublish.mock.calls[0][0].status).toBe('published')
  expect(onPublish.mock.calls[0][0].id).toBe(saved.id)
})
