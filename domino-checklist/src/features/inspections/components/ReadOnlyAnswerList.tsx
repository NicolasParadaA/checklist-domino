type ReadOnlyAnswerBase = {
  readonly key: string | number
  readonly prompt: string
  readonly label: string
  readonly observation: string | null
}

export type ReadOnlyAnswerItem =
  | (ReadOnlyAnswerBase & {
    readonly variant: 'positional'
    readonly conforme: boolean
  })
  | (ReadOnlyAnswerBase & { readonly variant: 'selected' })

function ResultRow({ item }: { item: ReadOnlyAnswerItem }) {
  if (item.variant === 'positional') {
    return (
      <p
        className={`m-0 flex min-h-11 min-w-0 items-center gap-3 rounded-lg border border-solid px-3 py-2 text-sm font-medium ${
          item.conforme
            ? 'border-green-700 bg-green-50 text-green-950'
            : 'border-red-700 bg-red-50 text-red-950'
        }`}
      >
        <span className="grid size-4 shrink-0 place-items-center rounded-full border-2 border-current">
          <span className="size-2 rounded-full bg-current" />
        </span>
        <span className="min-w-0 wrap-anywhere">{item.label}</span>
      </p>
    )
  }
  return (
    <div className="flex min-h-11 min-w-0 items-center gap-3 rounded-lg border border-solid border-blue-700 bg-blue-50 px-3 py-2 text-sm font-medium text-blue-950">
      <span className="grid size-4 shrink-0 place-items-center rounded-full border-2 border-blue-700">
        <span className="size-2 rounded-full bg-blue-700" />
      </span>
      <span className="min-w-0 wrap-anywhere">{item.label}</span>
    </div>
  )
}

export function ReadOnlyAnswerList({
  answers,
}: {
  readonly answers: readonly ReadOnlyAnswerItem[]
}) {
  return (
    <ol className="m-0 grid list-none gap-4 p-0">
      {answers.map((answer) => (
        <li
          key={answer.key}
          className="min-w-0 rounded-xl border border-solid border-slate-200 bg-white p-4 shadow-sm"
        >
          <span className="sr-only">{`${answer.prompt}: ${answer.label}`}</span>
          <div aria-hidden="true" className="grid gap-3">
            <p className="m-0 text-base font-semibold text-slate-900 wrap-anywhere">
              {answer.prompt}
            </p>
            <ResultRow item={answer} />
          </div>
          {answer.observation && (
            <div className="mt-3 grid gap-1">
              <p className="m-0 text-xs font-semibold text-slate-500">Observación registrada</p>
              <p className="m-0 rounded-lg border border-solid border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800 wrap-anywhere">
                {answer.observation}
              </p>
            </div>
          )}
        </li>
      ))}
    </ol>
  )
}
