import { useEffect, useState } from 'react'
import { Calculator, Plus, Trash2 } from 'lucide-react'
import { api } from '../../api/client'
import { useApp } from '../../app/AppContext'
import { Page } from '../../app/Shell'
import { ResourcePage, col, useLookup } from '../../components/ResourcePage'
import { Badge, Field, Modal, PageHead, Stat } from '../../components/ui'
import { money, num } from '../../lib/format'

/** Recipes linked to ingredients and finished products, with ingredient, batch and per-item costing. */
export function RecipesPage() {
  const [open, setOpen] = useState<any | null>(null)
  const [tick, setTick] = useState(0)
  return (
    <Page>
      <PageHead title="Recipes & costing" sub="Bakery recipes and restaurant menu recipes – ingredients are deducted from stock on production or sale" />
      <ResourcePage key={tick} embedded title="Recipes" endpoint="recipes" permission="bakery.manage" onRowClick={setOpen}
        defaults={{ yieldQty: 1, laborCost: 0, overheadCost: 0 }}
        columns={[col.text('name', 'Recipe'), col.lookup('productId', 'Makes', 'products'), col.num('yieldQty', 'Yield'),
          col.money('laborCost', 'Labour'), col.money('overheadCost', 'Overhead'), col.num('prepMinutes', 'Minutes')]}
        rowActions={(r) => <button className="btn btn-sm" onClick={() => setOpen(r)}><Calculator /> Cost</button>}
        fields={[
          { key: 'name', label: 'Recipe name', required: true }, { key: 'productId', label: 'Finished product', type: 'lookup', lookup: 'products', required: true },
          { key: 'yieldQty', label: 'Yield (items per batch)', type: 'number', required: true }, { key: 'prepMinutes', label: 'Prep time (min)', type: 'number' },
          { key: 'laborCost', label: 'Labour cost / batch', type: 'money' }, { key: 'overheadCost', label: 'Overhead / batch', type: 'money' },
          { key: 'instructions', label: 'Method', type: 'textarea' },
        ]} />
      {open && <RecipeCost recipe={open} onClose={() => { setOpen(null); setTick((t) => t + 1) }} />}
    </Page>
  )
}

function RecipeCost({ recipe, onClose }: { recipe: any; onClose: () => void }) {
  const { toast, can } = useApp()
  const products = useLookup('products')
  const [cost, setCost] = useState<any | null>(null)
  const [adding, setAdding] = useState({ ingredientId: '', quantity: '', wastePercent: '0' })
  const load = () => api.get(`/bakery/recipes/${recipe.id}/cost`).then(setCost)
  useEffect(() => { load() }, [recipe.id]) // eslint-disable-line

  const addItem = async () => {
    try {
      await api.post('/recipe-items', { recipeId: recipe.id, ingredientId: adding.ingredientId, quantity: Number(adding.quantity), wastePercent: Number(adding.wastePercent) })
      setAdding({ ingredientId: '', quantity: '', wastePercent: '0' }); load()
    } catch (e: any) { toast(e.message, 'error') }
  }
  const remove = async (id: string) => { await api.del(`/recipe-items/${id}`); load() }
  const applyCost = async () => { await api.post(`/bakery/recipes/${recipe.id}/apply-cost`); toast('Product cost updated', 'success'); load() }

  return (
    <Modal title={`${recipe.name} – costing`} size="wide" onClose={onClose} footer={can('bakery.manage') && <button className="btn btn-primary" onClick={applyCost}>Set product cost to {cost ? money(cost.perItemCost) : '…'}</button>}>
      {!cost ? <div className="loading" role="status"><div className="spinner" aria-hidden="true" />Loading…</div> : (
        <div className="stack">
          <div className="grid grid-4">
            <Stat label="Ingredients / batch" value={money(cost.ingredientCost)} />
            <Stat label="Batch cost" value={money(cost.batchCost)} sub={`incl. labour ${money(cost.recipe.laborCost)} + overhead ${money(cost.recipe.overheadCost)}`} />
            <Stat label="Per item" value={money(cost.perItemCost)} sub={`yield ${cost.recipe.yieldQty}`} />
            <Stat label="Margin at price" value={`${cost.margin}%`} sub={`sells for ${money(cost.product.price)}`} />
          </div>
          <table className="table">
            <thead><tr><th>Ingredient</th><th className="num">Qty / batch</th><th className="num">Waste %</th><th className="num">Unit cost</th><th className="num">Cost</th><th /></tr></thead>
            <tbody>{cost.ingredients.map((i: any) => (
              <tr key={i.id}><td>{i.ingredient}</td><td className="num">{num(i.quantity, 4)} {i.unit}</td><td className="num">{i.wastePercent}</td>
                <td className="num">{money(i.unitCost)}</td><td className="num">{money(i.cost)}</td>
                <td><button className="btn btn-ghost btn-sm icon-btn" onClick={() => remove(i.id)}><Trash2 /></button></td></tr>))}
            </tbody>
          </table>
          {can('bakery.manage') && (
            <div className="row" style={{ alignItems: 'flex-end' }}>
              <Field label="Ingredient">
                <select className="input" style={{ minWidth: 220 }} value={adding.ingredientId} onChange={(e) => setAdding({ ...adding, ingredientId: e.target.value })}>
                  <option value="">Choose…</option>
                  {products.filter((p) => p.isActive && p.id !== recipe.productId).sort((a, b) => (a.productType === 'ingredient' ? -1 : 1) - (b.productType === 'ingredient' ? -1 : 1))
                    .map((p) => <option key={p.id} value={p.id}>{p.name}{p.productType === 'ingredient' ? '' : ' (product)'}</option>)}
                </select>
              </Field>
              <Field label="Quantity"><input className="input" style={{ width: 110 }} type="number" step="0.001" value={adding.quantity} onChange={(e) => setAdding({ ...adding, quantity: e.target.value })} /></Field>
              <Field label="Waste %"><input className="input" style={{ width: 90 }} type="number" value={adding.wastePercent} onChange={(e) => setAdding({ ...adding, wastePercent: e.target.value })} /></Field>
              <button className="btn" disabled={!adding.ingredientId || !Number(adding.quantity)} onClick={addItem}><Plus /> Add</button>
            </div>
          )}
          {cost.margin < 60 && <Badge tone="warning">Margin below 60% – review price or recipe</Badge>}
        </div>
      )}
    </Modal>
  )
}
