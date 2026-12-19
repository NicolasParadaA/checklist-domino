import { useEffect, useRef, useState } from 'react'
import { Button } from 'primereact/button'
import { Dialog } from 'primereact/dialog'
import { FileUpload } from 'primereact/fileupload'
import { Image } from 'primereact/image'
import { InputTextarea } from 'primereact/inputtextarea'

type Photo = { name: string; src: string }
export type Evidence = { note?: string; photo?: Photo }
export type EvidenceTarget = { id: string | null; title: string; focus: 'photo' | 'note'; photoRequired: boolean }
type Fields = { value: Evidence; onChange: (next: Evidence) => void }
type EvidenceFieldsProps = Fields & { photoRequired: boolean }
type Props = Fields & { target: EvidenceTarget | null; onHide: () => void }

export function EvidenceDialog({ target, onHide, ...fields }: Props) {
  return (
    <Dialog header={target?.title} visible={target !== null} onHide={onHide} className="mx-4 w-full max-w-lg"
      focusOnShow={false} onShow={() => {
        const field = document.getElementById(`evidence-${target?.focus}`)
        if (!field?.closest('[role="dialog"]')?.contains(document.activeElement)) field?.focus()
      }}>
      {target && <EvidenceFields {...fields} photoRequired={target.photoRequired} />}
    </Dialog>
  )
}

function EvidenceFields({ value, onChange, photoRequired }: EvidenceFieldsProps) {
  const reader = useRef<FileReader | null>(null)
  const [pending, setPending] = useState<Photo | 'reading' | null>(null)
  const [error, setError] = useState('')

  useEffect(() => () => reader.current?.abort(), [])

  function rejectPhoto() {
    setPending(null)
    setError('No se pudo abrir la imagen. Elegí otra foto para reintentar.')
  }

  function selectPhoto(file: File) {
    if (!file.type.startsWith('image/')) return rejectPhoto()
    setPending('reading')
    setError('')
    const request = new FileReader()
    reader.current = request
    request.onerror = rejectPhoto
    request.onload = () => {
      if (typeof request.result !== 'string') return rejectPhoto()
      setPending({ name: file.name, src: request.result })
    }
    request.readAsDataURL(file)
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-sm font-semibold">Foto {photoRequired ? 'obligatoria para esta respuesta' : 'opcional'} · solo en esta pestaña</p>
        {value.photo && <Image src={value.photo.src} alt={`Vista previa: ${value.photo.name}`} preview
          imageClassName="max-h-48 max-w-full object-contain" />}
        {pending && <p role="status">Procesando foto…</p>}
        {pending && pending !== 'reading' && (
          <Image src={pending.src} alt={`Comprobando: ${pending.name}`} className="sr-only" pt={{ image: {
            onError: rejectPhoto,
            onLoad: () => {
              onChange({ ...value, photo: pending })
              setPending(null)
            },
          } }} />
        )}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <FileUpload mode="basic" customUpload accept="image/*" disabled={!!pending}
            chooseLabel={value.photo ? 'Reemplazar foto' : 'Agregar foto'} chooseOptions={{ className: 'min-h-11' }}
            pt={{ input: { 'aria-label': 'Archivo de foto' }, basicButton: { id: 'evidence-photo', role: 'button' },
              label: { className: 'text-slate-950' } }}
            onBeforeSelect={({ originalEvent }) => {
              // PrimeReact 10 otherwise queues the file and creates an extra object URL.
              if ('dataTransfer' in originalEvent) return false
              const input = originalEvent.currentTarget
              const file = input.files?.[0]
              input.value = ''
              if (file && !pending) selectPhoto(file)
              return false
            }} />
          {value.photo && <Button type="button" text severity="secondary" icon="pi pi-trash" label="Quitar foto"
            className="min-h-11" disabled={!!pending} onClick={() => {
              onChange({ note: value.note })
              setError('')
            }} />}
        </div>
      </div>
      <div className="space-y-2">
        <label htmlFor="evidence-note" className="text-sm font-semibold">Observación</label>
        <InputTextarea id="evidence-note" className="w-full" rows={4} value={value.note ?? ''}
          onChange={event => onChange({ ...value, note: event.target.value })} />
      </div>
    </div>
  )
}
