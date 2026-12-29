import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { InspectionForm } from './InspectionForm'

const items: readonly string[] = ['  Extintor  ', 'Señalización']
const MISSING_ANSWER = 'Elige «Conforme» o «No conforme».'

function renderForm(formItems: readonly string[] = items) {
  const onSubmit = vi.fn()
  render(<InspectionForm items={formItems} onSubmit={onSubmit} />)
  return { onSubmit, user: userEvent.setup() }
}

function answerGroup(name: string) {
  return screen.getByRole('radiogroup', { name })
}

async function choose(user: ReturnType<typeof userEvent.setup>, name: string, label: string) {
  await user.click(within(answerGroup(name)).getByRole('radio', { name: label }))
}

function observationOf(item: string) {
  return screen.getByLabelText(`Observación de ${item}`)
}

it('labels unsupported checklist features as inert mockups without actionable controls', () => {
  renderForm()

  const mockups = screen.getByRole('region', { name: 'Funciones pendientes (mockup inactivo)' })
  expect(mockups).toHaveTextContent('No aplica')
  expect(mockups).toHaveTextContent('Fotos y evidencia')
  expect(mockups).toHaveTextContent('Borrador y Seguir después')
  expect(within(mockups).queryAllByRole('button')).toHaveLength(0)
  expect(within(mockups).queryAllByRole('checkbox')).toHaveLength(0)
  expect(within(mockups).queryAllByRole('textbox')).toHaveLength(0)
})

it('shows completed items without counting a nonconforming answer with a blank observation', async () => {
  const { onSubmit, user } = renderForm()
  const progress = screen.getByRole('progressbar', { name: 'Avance de la inspección' })
  expect(progress).toHaveAttribute('value', '0')
  expect(progress).toHaveAttribute('max', '2')
  await choose(user, 'Extintor', 'Conforme')
  await choose(user, 'Señalización', 'No conforme')
  expect(progress).toHaveAttribute('value', '1')
  expect(progress).toHaveAttribute('aria-valuetext', '1 de 2 puntos completos')
  await user.type(observationOf('Señalización'), 'Falta señal')
  expect(progress).toHaveAttribute('value', '2')
  await user.clear(observationOf('Señalización'))
  expect(progress).toHaveAttribute('value', '1')
  expect(onSubmit).not.toHaveBeenCalled()
})

it('asks for one named required answer per item, in pinned order, with no default answer', () => {
  renderForm()

  const groups = screen.getAllByRole('radiogroup')
  expect(groups).toHaveLength(2)
  // The frozen item text is the accessible name of its own answer group.
  expect(answerGroup('Extintor')).toBe(groups[0])
  expect(answerGroup('Señalización')).toBe(groups[1])
  for (const group of groups) {
    expect(group).toBeRequired()
    const radios = within(group).getAllByRole('radio')
    // Both answers keep a written label; colour is never the only indication.
    expect(radios.map((radio) => radio.closest('label')?.textContent)).toEqual(['Conforme', 'No conforme'])
    expect(radios[0]).toHaveClass('accent-green-700')
    expect(radios[1]).toHaveClass('accent-red-700')
    expect(radios.map((radio) => (radio as HTMLInputElement).checked)).toEqual([false, false])
  }
  expect(observationOf('Extintor')).toBeInTheDocument()
  expect(observationOf('Señalización')).toBeInTheDocument()
})

it('keeps the item prompt, answers and observation inside the same bordered card', () => {
  renderForm()

  const group = answerGroup('Extintor')
  const fieldset = group.closest('fieldset')!
  const card = fieldset.parentElement
  expect(card).toHaveClass('rounded-xl', 'border', 'p-4')
  expect(fieldset).toHaveClass('border-0', 'p-0')
  expect(fieldset).toHaveAccessibleName('Extintor')
  expect(fieldset).toContainElement(observationOf('Extintor'))
  expect(fieldset).not.toContainElement(observationOf('Señalización'))
})

it('reports an unanswered item inline, attached to its own group, and sends nothing', async () => {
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
  expect(onSubmit).not.toHaveBeenCalled()
})

it.each(['', '   ', '\u00a0', '\u202f', '\ufeff', '\u0085'])(
  'refuses «No conforme» with the blank observation %j and sends nothing',
  async (blank) => {
    const { onSubmit, user } = renderForm()

    // The other item is already answered: only the blank observation can block the send.
    await choose(user, 'Señalización', 'Conforme')
    await choose(user, 'Extintor', 'No conforme')
    // '' is the untouched field; every other case is typed as the worker would.
    if (blank !== '') await user.type(observationOf('Extintor'), blank)
    await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.queryByText(MISSING_ANSWER)).not.toBeInTheDocument()
    expect(screen.getByText('Escribe una observación para «No conforme».')).toBeInTheDocument()

    // The very same draft is forwarded as soon as the observation has content.
    await user.clear(observationOf('Extintor'))
    await user.type(observationOf('Extintor'), 'Falta el extintor')
    await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit).toHaveBeenCalledWith([
      { result: 'no_conforme', observation: 'Falta el extintor' },
      { result: 'conforme', observation: null },
    ])
  },
)

it('exposes the observation as required to assistive tech only for «No conforme»', async () => {
  const { user } = renderForm()

  expect(observationOf('Extintor')).not.toBeRequired()
  await choose(user, 'Extintor', 'No conforme')
  expect(observationOf('Extintor')).toBeRequired()
  expect(observationOf('Señalización')).not.toBeRequired()
  await choose(user, 'Extintor', 'Conforme')
  expect(observationOf('Extintor')).not.toBeRequired()
})

it('keeps item identity by position, so identical texts are answered and sent separately', async () => {
  const { onSubmit, user } = renderForm(['Extintor', 'Extintor'])
  const [first, second] = screen.getAllByRole('radiogroup')

  // Answer the second of the two identical items first: position decides, not text.
  await user.click(within(second).getByRole('radio', { name: 'Conforme' }))
  await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))
  expect(onSubmit).not.toHaveBeenCalled()
  expect(screen.getAllByText(MISSING_ANSWER)).toHaveLength(1)

  await user.click(within(first).getByRole('radio', { name: 'No conforme' }))
  await user.type(screen.getAllByLabelText('Observación de Extintor')[0], 'Falta el extintor')
  await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

  expect(onSubmit).toHaveBeenCalledTimes(1)
  expect(onSubmit).toHaveBeenCalledWith([
    { result: 'no_conforme', observation: 'Falta el extintor' },
    { result: 'conforme', observation: null },
  ])
})

it('keeps a substantive observation on «Conforme» and drops a blank one', async () => {
  const { onSubmit, user } = renderForm()

  await choose(user, 'Extintor', 'Conforme')
  await user.type(observationOf('Extintor'), 'Recargado en enero')
  await choose(user, 'Señalización', 'Conforme')
  await user.type(observationOf('Señalización'), '\u00a0 ')
  await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

  expect(onSubmit).toHaveBeenCalledTimes(1)
  expect(onSubmit).toHaveBeenCalledWith([
    { result: 'conforme', observation: 'Recargado en enero' },
    { result: 'conforme', observation: null },
  ])
})

it('locks every field while the detail is sending or the confirmation is uncertain', () => {
  render(<InspectionForm items={items} onSubmit={vi.fn()} disabled />)

  expect(screen.getByRole('button', { name: 'Enviar inspección' })).toBeDisabled()
  for (const radio of screen.getAllByRole('radio')) expect(radio).toBeDisabled()
  expect(observationOf('Extintor')).toBeDisabled()
  expect(observationOf('Señalización')).toBeDisabled()
})

it('keeps every field enabled and submits when no lock is requested', () => {
  render(<InspectionForm items={items} onSubmit={vi.fn()} />)

  expect(screen.getByRole('button', { name: 'Enviar inspección' })).toBeEnabled()
  for (const radio of screen.getAllByRole('radio')) expect(radio).toBeEnabled()
  expect(observationOf('Extintor')).toBeEnabled()
})
