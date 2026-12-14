import { Chart } from 'primereact/chart'
import { Dropdown } from 'primereact/dropdown'
import { ProgressBar } from 'primereact/progressbar'
import { Tag } from 'primereact/tag'
import { Link } from 'react-router'
import { InspectionList } from './InspectionList'
import type { overview } from './overview'

const periods = ['Últimos 7 días', '7 días anteriores']
const weekday = new Intl.DateTimeFormat('es', { weekday: 'short' })
const panel = 'min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6'

type Props = {
  report: ReturnType<typeof overview>
  period: number
  onPeriod: (period: number) => void
}

export function Dashboard({ report, period, onPeriod }: Props) {
  const { current, score, change, days } = report
  const cards = [
    { title: 'Cumplimiento', icon: 'pi-check-circle', color: 'bg-green-50 text-green-700',
      value: score === null ? 'Sin datos' : `${score}%` },
    { title: 'Inspecciones realizadas', icon: 'pi-clipboard', color: 'bg-blue-50 text-blue-700', value: current.length },
    { title: 'Hallazgos abiertos', icon: 'pi-exclamation-triangle', color: 'bg-amber-50 text-amber-700', value: report.openFindings },
    { title: 'Acciones pendientes', icon: 'pi-calendar', color: 'bg-violet-50 text-violet-700', value: report.pendingActions },
  ]
  const chart = {
    labels: days.map(day => weekday.format(day.date)),
    datasets: [
      { label: 'Cumple', data: days.map(day => day.complies) },
      { label: 'No cumple', data: days.map(day => day.doesNotComply) },
    ],
  }
  return (
    <>
      <section aria-label="Indicadores" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(card => (
          <article key={card.title} className={`flex min-w-0 flex-col gap-3 rounded-xl p-4 ${card.color}`}>
            <div className="flex min-h-10 items-start gap-3">
              <span aria-hidden="true" className={`pi text-2xl ${card.icon}`} />
              <h2 className="text-sm font-semibold text-slate-900">{card.title}</h2>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-3xl font-bold text-slate-900 tabular-nums">{card.value}</strong>
              {card.title === 'Cumplimiento' && change !== null && (
                <Tag severity={change >= 0 ? 'success' : 'warning'}
                  value={<span className="text-slate-950">{change > 0 ? '+' : ''}{change} pp</span>} />
              )}
            </div>
            {card.title === 'Cumplimiento' && score !== null && (
              <ProgressBar value={score} aria-label="Cumplimiento" showValue={false} className="h-3" />
            )}
            {card.title === 'Inspecciones realizadas' && <p className="text-sm text-slate-600">{periods[period]}</p>}
          </article>
        ))}
      </section>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <section className={panel} aria-labelledby="activity-title">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="activity-title" className="text-lg font-semibold">Actividad de inspecciones</h2>
            <Dropdown ariaLabel="Período del panel" aria-label="Período del panel"
              pt={{ select: { 'aria-label': 'Período del panel' } }} options={periods} value={periods[period]}
              onChange={event => onPeriod(periods.indexOf(event.value))} />
          </div>
          <p className="my-3 text-sm text-slate-600">Respuestas por día · Solo inspecciones finalizadas</p>
          {current.length ? (
            <>
              <div aria-hidden="true">
                <Chart type="bar" className="h-64 w-full" data={chart} options={{
                  animation: false, maintainAspectRatio: false,
                  plugins: { legend: { position: 'bottom' } },
                  scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true } },
                }} />
              </div>
              <ul aria-label="Respuestas por día" className="sr-only">
                {days.map(day => <li key={+day.date}>{weekday.format(day.date)}: {day.complies} cumple, {day.doesNotComply} no cumple</li>)}
              </ul>
            </>
          ) : <p>No hay respuestas en este período.</p>}
        </section>
        <section className={panel} aria-labelledby="recent-title">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 id="recent-title" className="text-lg font-semibold">Últimas inspecciones</h2>
            <Link to="/inspecciones" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-blue-700 hover:text-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2">
              Ver todas <span className="pi pi-arrow-right" aria-hidden="true" />
            </Link>
          </div>
          <InspectionList rows={current.slice(0, 4)} />
        </section>
      </div>
    </>
  )
}
