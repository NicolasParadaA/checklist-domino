import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import type { VersionedInspectionQuestion } from '../api/versionedInspectionsClient'
import { VersionedInspectionForm } from './VersionedInspectionForm'

const Q1 = '11111111-1111-4111-8111-111111111111'
const Q2 = '22222222-2222-4222-8222-222222222222'
const O1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const O2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const O3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const O4 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const O5 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'

const MISSING_ANSWER = 'Elige una opción.'
const MISSING_UNFAVORABLE = 'Escribe una observación para «No conforme».'

const questions: readonly VersionedInspectionQuestion[] = [
  {
    id: Q1,
    prompt: 'Extintor',
    options: [
      { id: O1, label: 'Conforme', outcome: 'favorable' },
      { id: O2, label: 'No conforme', outcome: 'unfavorable' },
      { id: O3, label: 'No aplica', outcome: 'not_applicable' },
    ],
  },
  {
    id: Q2,
    prompt: 'Señalización',
    options: [
      { id: O4, label: 'Aplica', outcome: 'informative' },
      { id: O5, label: 'No aplica', outcome: 'not_applicable' },
    ],
  },
]

function renderForm(formQuestions: readonly VersionedInspectionQuestion[] = questions) {
  const onSubmit = vi.fn()
  const view = render(<VersionedInspectionForm questions={formQuestions} onSubmit={onSubmit} />)
  return { onSubmit, user: userEvent.setup(), ...view }
}

function answerGroup(name: string) {
  return screen.getByRole('radiogroup', { name })
}

async function choose(user: ReturnType<typeof userEvent.setup>, name: string, label: string) {
  await user.click(within(answerGroup(name)).getByRole('radio', { name: label }))
}

function observationOf(prompt: string) {
  return screen.getByLabelText(`Observación de ${prompt}`)
}

it('presents only the opened ordered questions and effective labels with exact option ids and wrapping', () => {
  renderForm()

  const groups = screen.getAllByRole('radiogroup')
  expect(groups).toHaveLength(2)
  expect(answerGroup('Extintor')).toBe(groups[0])
  expect(answerGroup('Señalización')).toBe(groups[1])
  expect(groups[0].closest('fieldset')).toHaveClass('min-w-0')
  expect(within(groups[0].closest('fieldset')!).getByText('Extintor')).toHaveClass('wrap-anywhere')
  expect(within(groups[1].closest('fieldset')!).getByText('Señalización')).toHaveClass('wrap-anywhere')

  const firstRadios = within(groups[0]).getAllByRole('radio')
  expect(firstRadios.map((radio) => radio.closest('label')?.textContent)).toEqual([
    'Conforme', 'No conforme', 'No aplica',
  ])
  expect(firstRadios.map((radio) => (radio as HTMLInputElement).value)).toEqual([O1, O2, O3])
  const secondRadios = within(groups[1]).getAllByRole('radio')
  expect(secondRadios.map((radio) => radio.closest('label')?.textContent)).toEqual([
    'Aplica', 'No aplica',
  ])
  expect(secondRadios.map((radio) => (radio as HTMLInputElement).value)).toEqual([O4, O5])
  expect([...firstRadios, ...secondRadios].every((radio) => !(radio as HTMLInputElement).checked)).toBe(true)
  for (const group of groups) expect(group).toBeRequired()

  expect(observationOf('Extintor')).toBeInTheDocument()
  expect(observationOf('Señalización')).toBeInTheDocument()
  expect(observationOf('Extintor')).not.toBeRequired()
  expect(screen.getByRole('button', { name: 'Enviar inspección' })).toBeEnabled()
  expect(screen.queryByRole('region', { name: 'Funciones pendientes (mockup inactivo)' })).not.toBeInTheDocument()
  expect(screen.queryByText(/puntaje|porcentaje|auditoría|puntúa|aprobación/i)).not.toBeInTheDocument()
})

it('keeps long question text, answer options and observation inside the same bordered card', () => {
  const prompt = '¿El área de despacho está limpia, señalizada y completamente libre de obstáculos?'
  renderForm([{ ...questions[0], prompt }, questions[1]])

  const group = answerGroup(prompt)
  const fieldset = group.closest('fieldset')!
  const card = fieldset.parentElement
  expect(card).toHaveClass('rounded-xl', 'border', 'p-4')
  expect(fieldset).toHaveClass('border-0', 'p-0')
  expect(fieldset).toHaveAccessibleName(prompt)
  expect(within(fieldset).getByText(prompt)).toHaveClass('wrap-anywhere')
  expect(fieldset).toContainElement(observationOf(prompt))
  expect(fieldset).not.toContainElement(observationOf('Señalización'))
})

it('keeps one exclusive choice per question and submits validated answers in pinned order', async () => {
  const { onSubmit, user } = renderForm()

  await choose(user, 'Extintor', 'Conforme')
  await choose(user, 'Extintor', 'No aplica')
  const firstRadios = within(answerGroup('Extintor')).getAllByRole('radio')
  expect(firstRadios.map((radio) => (radio as HTMLInputElement).checked)).toEqual([false, false, true])
  expect(within(answerGroup('Señalización')).getAllByRole('radio')
    .map((radio) => (radio as HTMLInputElement).checked)).toEqual([false, false])

  await choose(user, 'Señalización', 'Aplica')
  await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

  expect(onSubmit).toHaveBeenCalledTimes(1)
  expect(onSubmit).toHaveBeenCalledWith([
    { question_id: Q1, option_id: O3, observation: null },
    { question_id: Q2, option_id: O4, observation: null },
  ])
})

it('reports each unanswered question inline, attaches it to its group and sends nothing', async () => {
  const { onSubmit, user } = renderForm()

  await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

  expect(onSubmit).not.toHaveBeenCalled()
  expect(screen.getAllByText(MISSING_ANSWER)).toHaveLength(2)
  expect(answerGroup('Extintor')).toHaveAccessibleDescription(MISSING_ANSWER)
  expect(answerGroup('Señalización')).toHaveAccessibleDescription(MISSING_ANSWER)

  await choose(user, 'Extintor', 'Conforme')
  expect(screen.getAllByText(MISSING_ANSWER)).toHaveLength(1)
  expect(answerGroup('Extintor')).not.toHaveAccessibleDescription()
  expect(answerGroup('Señalización')).toHaveAccessibleDescription(MISSING_ANSWER)

  await choose(user, 'Señalización', 'Aplica')
  await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

  expect(onSubmit).toHaveBeenCalledTimes(1)
  expect(onSubmit).toHaveBeenCalledWith([
    { question_id: Q1, option_id: O1, observation: null },
    { question_id: Q2, option_id: O4, observation: null },
  ])
})

it.each(['', ' ', '\t', '\u00a0', '\u202f', '\ufeff', '\u0085'])(
  'requires a nonblank observation for an unfavorable option and rejects the blank %j',
  async (blank) => {
    const { onSubmit, user } = renderForm()

    await choose(user, 'Señalización', 'Aplica')
    await choose(user, 'Extintor', 'No conforme')
    expect(observationOf('Extintor')).toBeRequired()
    expect(observationOf('Señalización')).not.toBeRequired()
    // '' is the untouched field; every other case is typed as the worker would.
    if (blank !== '') await user.type(observationOf('Extintor'), blank)

    await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.queryByText(MISSING_ANSWER)).not.toBeInTheDocument()
    expect(screen.getByText(MISSING_UNFAVORABLE)).toBeInTheDocument()
    expect(observationOf('Extintor')).toHaveAttribute('aria-invalid', 'true')

    await user.clear(observationOf('Extintor'))
    await user.type(observationOf('Extintor'), 'Falta presión')
    await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit).toHaveBeenCalledWith([
      { question_id: Q1, option_id: O2, observation: 'Falta presión' },
      { question_id: Q2, option_id: O4, observation: null },
    ])
  },
)

it('requires an observation by outcome, not by the configured label, and retires the requirement on change', async () => {
  const labelTrap: readonly VersionedInspectionQuestion[] = [
    {
      id: Q1,
      prompt: 'Extintor',
      options: [
        { id: O1, label: 'No conforme', outcome: 'favorable' },
        { id: O2, label: 'Conforme', outcome: 'unfavorable' },
        { id: O3, label: 'Informativo', outcome: 'informative' },
      ],
    },
  ]
  const { onSubmit, user } = renderForm(labelTrap)

  await choose(user, 'Extintor', 'No conforme')
  expect(observationOf('Extintor')).not.toBeRequired()
  await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

  expect(onSubmit).toHaveBeenCalledTimes(1)
  expect(onSubmit).toHaveBeenLastCalledWith([
    { question_id: Q1, option_id: O1, observation: null },
  ])

  await choose(user, 'Extintor', 'Conforme')
  expect(observationOf('Extintor')).toBeRequired()
  await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

  expect(onSubmit).toHaveBeenCalledTimes(1)
  expect(screen.getByText('Escribe una observación para «Conforme».')).toBeInTheDocument()

  await user.type(observationOf('Extintor'), 'Falla')
  await choose(user, 'Extintor', 'Informativo')
  expect(observationOf('Extintor')).not.toBeRequired()
  expect(screen.queryByText('Escribe una observación para «Conforme».')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

  expect(onSubmit).toHaveBeenCalledTimes(2)
  expect(onSubmit).toHaveBeenLastCalledWith([
    { question_id: Q1, option_id: O3, observation: 'Falla' },
  ])
})

it('keeps a substantive observation on a non-unfavorable option and drops a blank one', async () => {
  const { onSubmit, user } = renderForm()

  await choose(user, 'Extintor', 'Conforme')
  await user.type(observationOf('Extintor'), 'Recargado en enero')
  await choose(user, 'Señalización', 'Aplica')
  await user.type(observationOf('Señalización'), '\u00a0 ')
  await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

  expect(onSubmit).toHaveBeenCalledTimes(1)
  expect(onSubmit).toHaveBeenCalledWith([
    { question_id: Q1, option_id: O1, observation: 'Recargado en enero' },
    { question_id: Q2, option_id: O4, observation: null },
  ])
})

it('keeps identity by exact question and option ids when prompts and labels repeat', async () => {
  const repeated: readonly VersionedInspectionQuestion[] = [
    {
      id: Q1,
      prompt: 'Extintor',
      options: [
        { id: O1, label: 'Igual', outcome: 'favorable' },
        { id: O2, label: 'Igual', outcome: 'unfavorable' },
      ],
    },
    {
      id: Q2,
      prompt: 'Extintor',
      options: [{ id: O3, label: 'Igual', outcome: 'favorable' }],
    },
  ]
  const { onSubmit, user } = renderForm(repeated)

  const groups = screen.getAllByRole('radiogroup', { name: 'Extintor' })
  expect(groups).toHaveLength(2)
  await user.click(within(groups[0]).getAllByRole('radio', { name: 'Igual' })[1])
  await user.click(within(groups[1]).getByRole('radio', { name: 'Igual' }))
  await user.type(screen.getAllByLabelText('Observación de Extintor')[0], 'Falta')
  await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

  expect(onSubmit).toHaveBeenCalledTimes(1)
  expect(onSubmit).toHaveBeenCalledWith([
    { question_id: Q1, option_id: O2, observation: 'Falta' },
    { question_id: Q2, option_id: O3, observation: null },
  ])
})

it('locks every field and refuses submits while disabled, then becomes actionable when enabled again', async () => {
  const onSubmit = vi.fn()
  const { rerender } = render(
    <VersionedInspectionForm questions={questions} onSubmit={onSubmit} disabled />,
  )
  const user = userEvent.setup()
  const form = screen.getByRole('button', { name: 'Enviar inspección' }).closest('form')!

  expect(screen.getByRole('button', { name: 'Enviar inspección' })).toBeDisabled()
  for (const radio of screen.getAllByRole('radio')) expect(radio).toBeDisabled()
  expect(observationOf('Extintor')).toBeDisabled()
  expect(observationOf('Señalización')).toBeDisabled()
  fireEvent.submit(form)
  expect(onSubmit).not.toHaveBeenCalled()

  rerender(<VersionedInspectionForm questions={questions} onSubmit={onSubmit} disabled={false} />)
  expect(screen.getByRole('button', { name: 'Enviar inspección' })).toBeEnabled()
  for (const radio of screen.getAllByRole('radio')) expect(radio).toBeEnabled()
  expect(observationOf('Extintor')).toBeEnabled()

  await choose(user, 'Extintor', 'Conforme')
  await choose(user, 'Señalización', 'Aplica')
  await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))
  expect(onSubmit).toHaveBeenCalledTimes(1)
})
