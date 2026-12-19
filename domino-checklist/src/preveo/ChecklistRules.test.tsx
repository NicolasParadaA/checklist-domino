import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter } from 'react-router'
import { expect, it, vi } from 'vitest'
import { Checklist } from './Checklist'
import { createCompletion, type ChecklistDraft, type ChecklistTemplate } from './completion'
import { defaultTemplate } from './templates'

const authoredTemplate: ChecklistTemplate = {
  id: 'reglas-autoria', title: 'Reglas de autoría', version: 3, status: 'published',
  questions: [
    { id: 'required', text: 'Pregunta requerida', required: true, allowsNotApplicable: false, photoPolicy: 'optional' },
    { id: 'optional', text: 'Pregunta opcional', required: false, allowsNotApplicable: true, photoPolicy: 'optional' },
    { id: 'failure-photo', text: 'Foto ante incumplimiento', required: true, allowsNotApplicable: true, photoPolicy: 'onNonconformance' },
    { id: 'any-photo', text: 'Foto para cualquier respuesta', required: true, allowsNotApplicable: true, photoPolicy: 'anyAnswered' },
  ],
}

function mount(template = authoredTemplate) {
  function Harness() {
    const [draft, setDraft] = useState<ChecklistDraft>({ template, site: 'Sucursal Centro', answers: {} })
    return <Checklist draft={draft} fromLibrary={false} onChange={setDraft}
      onComplete={value => createCompletion(value, 'prueba-finalizada', new Date(2026, 0, 2))} />
  }
  render(<MemoryRouter basename="/preveo" initialEntries={['/preveo/checklist']}><Harness /></MemoryRouter>)
  // jsdom has no layout. Keep the scroll stub on the rendered question headings.
  for (const heading of screen.getAllByRole('heading', { level: 2 })) heading.scrollIntoView = vi.fn()
  return userEvent.setup()
}

it('preserves the original v1 question order and text', () => {
  expect(defaultTemplate.questions.map(question => question.text)).toEqual([
    'Extintores operativos, señalizados y con mantención',
    'Vías de evacuación libres de obstrucción.',
    'Uso de EPP adecuado en tareas.',
    'Señalización de seguridad visible y en buen estado.',
    'Salidas de emergencia accesibles y señalizadas.',
    'Botiquín disponible y con insumos vigentes.',
    'Equipos y herramientas en condiciones seguras.',
    'Pisos limpios, secos y sin obstáculos.',
    'Productos químicos identificados y almacenados correctamente.',
    'Personal conoce el procedimiento de emergencia.',
    'Tableros eléctricos despejados y protegidos.',
    'Elementos de protección personal disponibles.',
    'Escaleras y plataformas en buen estado.',
    'Iluminación adecuada en las áreas de trabajo.',
    'Residuos depositados en contenedores correspondientes.',
    'Zonas de tránsito señalizadas y despejadas.',
    'Equipos de emergencia accesibles.',
    'Condiciones inseguras comunicadas al responsable.',
  ])
})

it('finalizes with blank optional questions and reports answered progress and non-evaluated items', async () => {
  const optionalTemplate: ChecklistTemplate = {
    ...authoredTemplate,
    questions: authoredTemplate.questions.slice(0, 2).map((question, index) => ({
      ...question, id: 'optional-' + (index + 1), text: 'Pregunta opcional ' + (index + 1),
      required: false, allowsNotApplicable: true,
    })),
  }
  const user = mount(optionalTemplate)
  expect(screen.getByText('0 de 2 puntos')).toBeVisible()
  expect(screen.getByText('0%')).toBeVisible()
  await user.click(within(screen.getByRole('group', { name: 'Pregunta opcional 1' })).getByRole('button', { name: 'No aplica' }))
  expect(screen.getByText('1 de 2 puntos')).toBeVisible()
  expect(screen.getByText('50%')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Finalizar inspección' }))
  const dialog = await screen.findByRole('dialog', { name: 'Confirmar finalización' })
  await user.click(within(dialog).getByRole('button', { name: 'Confirmar finalización' }))
  const summary = await screen.findByRole('region', { name: 'Inspección finalizada' })
  expect(summary).toHaveTextContent('Progreso: 1 de 2 · Cumplimiento: Sin datos')
  expect(summary).toHaveTextContent('1. Pregunta opcional 1 · No aplica')
  expect(summary).toHaveTextContent('2. Pregunta opcional 2 · Sin responder')
  expect(summary).toHaveTextContent('Cumple: 0 · No cumple: 0')
})

it('shows the current answer photo rule and enforces nonconformance photo plus its note', async () => {
  const user = mount({ ...authoredTemplate, questions: authoredTemplate.questions.slice(0, 3) })
  await user.click(within(screen.getByRole('group', { name: 'Pregunta requerida' })).getByRole('button', { name: 'Cumple' }))
  const group = within(screen.getByRole('group', { name: 'Foto ante incumplimiento' }))
  expect(group.getByRole('button', { name: 'No aplica' })).toBeVisible()
  await user.click(group.getByRole('button', { name: 'No cumple' }))
  await user.click(screen.getByRole('button', { name: 'Evidencia y nota: Foto ante incumplimiento' }))
  let evidence = within(await screen.findByRole('dialog', { name: 'Foto ante incumplimiento' }))
  expect(evidence.getByText('Foto obligatoria para esta respuesta · solo en esta pestaña')).toBeVisible()
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await user.click(screen.getByRole('button', { name: 'Finalizar inspección' }))
  expect(screen.getByText('La observación del punto 3 es obligatoria para «No cumple».')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Evidencia y nota: Foto ante incumplimiento' }))
  evidence = within(await screen.findByRole('dialog', { name: 'Foto ante incumplimiento' }))
  fireEvent.change(evidence.getByRole('textbox', { name: 'Observación' }), { target: { value: 'Sello vencido' } })
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await user.click(screen.getByRole('button', { name: 'Finalizar inspección' }))
  expect(screen.getByText('La foto del punto 3 es obligatoria para esta respuesta.')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Evidencia y nota: Foto ante incumplimiento' }))
  evidence = within(await screen.findByRole('dialog', { name: 'Foto ante incumplimiento' }))
  await user.upload(evidence.getByLabelText('Archivo de foto'), new File(['foto'], 'incumplimiento.png', { type: 'image/png' }))
  fireEvent.load(await evidence.findByAltText('Comprobando: incumplimiento.png'))
  expect(evidence.getByAltText('Vista previa: incumplimiento.png')).toBeVisible()
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await user.click(screen.getByRole('button', { name: 'Finalizar inspección' }))
  const confirm = await screen.findByRole('dialog', { name: 'Confirmar finalización' })
  await user.click(within(confirm).getByRole('button', { name: 'Confirmar finalización' }))
  const summary = await screen.findByRole('region', { name: 'Inspección finalizada' })
  expect(summary).toHaveTextContent('3. Foto ante incumplimiento · No cumple')
  expect(summary).toHaveTextContent('Observación: Sello vencido')
  expect(within(summary).getByAltText('Evidencia del punto 3: incumplimiento.png')).toBeVisible()
})

it('keeps general evidence separate from an authored general question photo requirement', async () => {
  const template: ChecklistTemplate = {
    ...authoredTemplate,
    questions: [{ ...authoredTemplate.questions[3], id: 'general', text: 'Pregunta general', photoPolicy: 'anyAnswered' }],
  }
  const user = mount(template)
  await user.click(screen.getByRole('button', { name: 'Agregar evidencia (foto)' }))
  let evidence = within(await screen.findByRole('dialog', { name: 'Inspección general' }))
  await user.upload(evidence.getByLabelText('Archivo de foto'), new File(['general'], 'general.png', { type: 'image/png' }))
  fireEvent.load(await evidence.findByAltText('Comprobando: general.png'))
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

  await user.click(within(screen.getByRole('group', { name: 'Pregunta general' })).getByRole('button', { name: 'Cumple' }))
  await user.click(screen.getByRole('button', { name: 'Evidencia y nota: Pregunta general' }))
  evidence = within(await screen.findByRole('dialog', { name: 'Pregunta general' }))
  expect(evidence.queryByAltText('Vista previa: general.png')).not.toBeInTheDocument()
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await user.click(screen.getByRole('button', { name: 'Finalizar inspección' }))
  expect(screen.getByText('La foto del punto 1 es obligatoria para esta respuesta.')).toBeVisible()

  await user.click(screen.getByRole('button', { name: 'Evidencia y nota: Pregunta general' }))
  evidence = within(await screen.findByRole('dialog', { name: 'Pregunta general' }))
  await user.upload(evidence.getByLabelText('Archivo de foto'), new File(['question'], 'question.png', { type: 'image/png' }))
  fireEvent.load(await evidence.findByAltText('Comprobando: question.png'))
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await user.click(screen.getByRole('button', { name: 'Finalizar inspección' }))
  const confirm = await screen.findByRole('dialog', { name: 'Confirmar finalización' })
  await user.click(within(confirm).getByRole('button', { name: 'Confirmar finalización' }))
  const summary = await screen.findByRole('region', { name: 'Inspección finalizada' })
  expect(within(summary).getByAltText('Evidencia general: general.png')).toBeVisible()
  expect(within(summary).getByAltText('Evidencia del punto 1: question.png')).toBeVisible()
})

it('requires a photo for any answered item, but leaves optional and general photos optional', async () => {
  const user = mount()
  const required = within(screen.getByRole('group', { name: 'Pregunta requerida' }))
  expect(required.queryByRole('button', { name: 'No aplica' })).not.toBeInTheDocument()
  await user.click(required.getByRole('button', { name: 'Cumple' }))
  await user.click(screen.getByRole('button', { name: 'Evidencia y nota: Pregunta requerida' }))
  let evidence = within(await screen.findByRole('dialog', { name: 'Pregunta requerida' }))
  expect(evidence.getByText('Foto opcional · solo en esta pestaña')).toBeVisible()
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await user.click(screen.getByRole('button', { name: 'Evidencia y nota: Foto para cualquier respuesta' }))
  evidence = within(await screen.findByRole('dialog', { name: 'Foto para cualquier respuesta' }))
  expect(evidence.getByText('Foto opcional · solo en esta pestaña')).toBeVisible()
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await user.click(within(screen.getByRole('group', { name: 'Foto ante incumplimiento' })).getByRole('button', { name: 'Cumple' }))
  await user.click(within(screen.getByRole('group', { name: 'Foto para cualquier respuesta' })).getByRole('button', { name: 'Cumple' }))
  await user.click(screen.getByRole('button', { name: 'Evidencia y nota: Foto para cualquier respuesta' }))
  evidence = within(await screen.findByRole('dialog', { name: 'Foto para cualquier respuesta' }))
  expect(evidence.getByText('Foto obligatoria para esta respuesta · solo en esta pestaña')).toBeVisible()
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await user.click(screen.getByRole('button', { name: 'Agregar evidencia (foto)' }))
  evidence = within(await screen.findByRole('dialog', { name: 'Inspección general' }))
  expect(evidence.getByText('Foto opcional · solo en esta pestaña')).toBeVisible()
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await user.click(screen.getByRole('button', { name: 'Finalizar inspección' }))
  expect(screen.getByText('La foto del punto 4 es obligatoria para esta respuesta.')).toBeVisible()
})
