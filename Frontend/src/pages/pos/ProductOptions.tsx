import { useState } from 'react'
import { Scale } from 'lucide-react'
import type { Catalog, Modifier, Product, ProductPack, ProductVariant } from '../../api/types'
import { Field, Modal } from '../../components/ui'
import { hardwareSupport, readScaleWeight } from '../../lib/hardware'
import { money } from '../../lib/format'

export interface OptionResult {
  variant?: ProductVariant
  pack?: ProductPack
  modifiers: Modifier[]
  quantity: number
  notes?: string
  allergyNotes?: string
}

/** Variants, packs/cases, modifiers (required + optional), weight, notes and allergy notes for one product. */
export function ProductOptions({ product, catalog, onAdd, onClose, initialWeight }: {
  product: Product; catalog: Catalog; onAdd: (r: OptionResult) => void; onClose: () => void; initialWeight?: number
}) {
  const variants = catalog.variants.filter((v) => v.productId === product.id)
  const packs = catalog.packs.filter((p) => p.productId === product.id)
  const groupIds = catalog.productModifierGroups.filter((g) => g.productId === product.id).map((g) => g.groupId)
  const groups = catalog.modifierGroups.filter((g) => groupIds.includes(g.id))
  const [variant, setVariant] = useState<ProductVariant | undefined>(variants[0])
  const [pack, setPack] = useState<ProductPack | undefined>()
  const [selected, setSelected] = useState<Modifier[]>([])
  const [quantity, setQuantity] = useState<number>(initialWeight ?? (product.isWeighed ? 0 : 1))
  const [notes, setNotes] = useState('')
  const [allergy, setAllergy] = useState('')
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)

  const toggle = (m: Modifier, max: number) => {
    setSelected((s) => {
      if (s.some((x) => x.id === m.id)) return s.filter((x) => x.id !== m.id)
      const inGroup = s.filter((x) => x.groupId === m.groupId)
      if (max === 1) return [...s.filter((x) => x.groupId !== m.groupId), m]
      if (inGroup.length >= max) return s
      return [...s, m]
    })
  }

  const weigh = async () => {
    setReading(true); setError('')
    try {
      const w = await readScaleWeight()
      if (w && w > 0) setQuantity(w)
      else setError('No stable weight from scale – enter it manually.')
    } catch (e: any) { setError(e.message) } finally { setReading(false) }
  }

  const base = pack ? pack.price : variant ? variant.price : product.price
  const unit = base + selected.reduce((s, m) => s + m.price, 0)

  const add = () => {
    for (const g of groups) {
      const count = selected.filter((m) => m.groupId === g.id).length
      if ((g.isRequired || g.minSelect > 0) && count < Math.max(1, g.minSelect)) { setError(`Choose ${g.name}`); return }
    }
    if (!(quantity > 0)) { setError('Enter a quantity or weight'); return }
    onAdd({ variant, pack, modifiers: selected, quantity, notes: notes || undefined, allergyNotes: allergy || undefined })
  }

  return (
    <Modal title={product.name} onClose={onClose} footer={<>
      <div className="bold" style={{ marginRight: 'auto', fontSize: 16 }}>{money(unit * (quantity || 0))}</div>
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" onClick={add}>Add to order</button>
    </>}>
      <div className="stack">
        {product.isWeighed && (
          <Field label="Weight (kg)" hint={`${money(product.price)} per kg`}>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input className="input input-lg" type="number" step="0.001" autoFocus value={quantity || ''} onChange={(e) => setQuantity(Number(e.target.value))} />
              {hardwareSupport.serial && <button className="btn btn-lg" onClick={weigh} disabled={reading}><Scale /> {reading ? 'Reading…' : 'Read scale'}</button>}
            </div>
          </Field>
        )}
        {variants.length > 0 && (
          <Field label="Size / variant">
            <div className="chips">
              {variants.map((v) => <button key={v.id} className={`chip ${variant?.id === v.id ? 'active' : ''}`} onClick={() => { setVariant(v); setPack(undefined) }}>{v.name} · {money(v.price)}</button>)}
            </div>
          </Field>
        )}
        {packs.length > 0 && (
          <Field label="Unit / pack">
            <div className="chips">
              <button className={`chip ${!pack ? 'active' : ''}`} onClick={() => setPack(undefined)}>Single · {money(product.price)}</button>
              {packs.map((p) => <button key={p.id} className={`chip ${pack?.id === p.id ? 'active' : ''}`} onClick={() => setPack(p)}>{p.name} ({p.quantity}) · {money(p.price)}</button>)}
            </div>
          </Field>
        )}
        {groups.map((g) => (
          <Field key={g.id} label={`${g.name}${g.isRequired ? ' *' : ''}${g.maxSelect > 1 ? ` (up to ${g.maxSelect})` : ''}`}>
            <div className="chips">
              {catalog.modifiers.filter((m) => m.groupId === g.id).map((m) => (
                <button key={m.id} className={`chip ${selected.some((s) => s.id === m.id) ? 'active' : ''}`} onClick={() => toggle(m, g.maxSelect)}>
                  {m.name}{m.price ? ` +${money(m.price)}` : ''}
                </button>
              ))}
            </div>
          </Field>
        ))}
        {!product.isWeighed && (
          <Field label="Quantity">
            <input className="input" type="number" min={1} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} />
          </Field>
        )}
        <div className="form-grid">
          <Field label="Special instructions"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. no onion, extra hot" /></Field>
          <Field label="Allergy note"><input className="input" value={allergy} onChange={(e) => setAllergy(e.target.value)} placeholder="e.g. nut allergy" /></Field>
        </div>
        {product.allergens && <div className="banner info">Contains: {product.allergens}</div>}
        {error && <div className="banner danger" role="alert">{error}</div>}
      </div>
    </Modal>
  )
}
