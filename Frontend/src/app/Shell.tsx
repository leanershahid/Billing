import { NavLink, Outlet } from 'react-router-dom'
import {
  BarChart3, Boxes, ChefHat, Coins, CookingPot, Croissant, Gift, LayoutDashboard, LogOut,
  MonitorSmartphone, PackageCheck, Receipt, Settings, ShoppingBasket, Store, Truck, Users, UtensilsCrossed, Wifi, WifiOff,
  Tags, Trash2, CalendarDays, Megaphone,
} from 'lucide-react'
import { useApp } from './AppContext'
import { useConnectivity } from '../lib/offline'

interface NavItem { to: string; label: string; icon: React.ComponentType; perm?: string }

const NAV: { title: string; items: NavItem[] }[] = [
  { title: 'Sell', items: [
    { to: '/', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/pos', label: 'Point of sale', icon: Store, perm: 'pos.sell' },
    { to: '/tables', label: 'Tables & floor', icon: UtensilsCrossed, perm: 'pos.sell' },
    { to: '/kitchen', label: 'Kitchen display', icon: ChefHat, perm: 'kitchen.view' },
    { to: '/online-orders', label: 'Online & pickup', icon: MonitorSmartphone, perm: 'pos.sell' },
    { to: '/orders', label: 'Orders & returns', icon: Receipt, perm: 'orders.view' },
    { to: '/cash', label: 'Cash & shifts', icon: Coins, perm: 'pos.sell' },
  ] },
  { title: 'Bakery', items: [
    { to: '/bakery/preorders', label: 'Advance orders', icon: CalendarDays, perm: 'pos.sell' },
    { to: '/bakery/production', label: 'Production', icon: CookingPot, perm: 'bakery.manage' },
    { to: '/bakery/recipes', label: 'Recipes & costing', icon: Croissant, perm: 'bakery.manage' },
    { to: '/bakery/waste', label: 'Waste & labels', icon: Trash2, perm: 'inventory.view' },
  ] },
  { title: 'Stock', items: [
    { to: '/products', label: 'Products', icon: Tags, perm: 'inventory.view' },
    { to: '/inventory', label: 'Inventory', icon: Boxes, perm: 'inventory.view' },
    { to: '/purchasing', label: 'Purchasing', icon: Truck, perm: 'purchasing.manage' },
  ] },
  { title: 'Customers', items: [
    { to: '/customers', label: 'Customers', icon: Users, perm: 'pos.sell' },
    { to: '/loyalty', label: 'Loyalty & gift cards', icon: Gift, perm: 'customers.manage' },
    { to: '/promotions', label: 'Promotions', icon: Megaphone, perm: 'promotions.manage' },
  ] },
  { title: 'Manage', items: [
    { to: '/reports', label: 'Reports', icon: BarChart3, perm: 'reports.view' },
    { to: '/settings', label: 'Settings', icon: Settings, perm: 'settings.manage' },
  ] },
]

export function Shell() {
  const { user, can, logout, settings, branches, branchId, setBranchId } = useApp()
  const { online, pending } = useConnectivity()
  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><ShoppingBasket size={18} /></div>
          <div>
            <div>{settings.business?.name ?? 'Hearth POS'}</div>
            <div className="muted small" style={{ fontWeight: 500 }}>Bakery · Restaurant · Market</div>
          </div>
        </div>
        {NAV.map((g) => {
          const items = g.items.filter((i) => !i.perm || can(i.perm))
          if (items.length === 0) return null
          return (
            <div className="nav-group" key={g.title}>
              <div className="nav-title">{g.title}</div>
              {items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.to === '/'} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                  <i.icon /> {i.label}
                </NavLink>
              ))}
            </div>
          )
        })}
        <div className="sidebar-foot">
          <div className="row between">
            <div>
              <div className="bold">{user?.fullName}</div>
              <div className="muted small">{user?.role}</div>
            </div>
            <button className="btn btn-ghost icon-btn" title="Sign out" onClick={logout}><LogOut /></button>
          </div>
          <div className="row mt small">
            {online ? <span className="badge success"><Wifi size={12} /> Online</span> : <span className="badge danger"><WifiOff size={12} /> Offline</span>}
            {pending > 0 && <span className="badge warning"><PackageCheck size={12} /> {pending} to sync</span>}
          </div>
          {branches.length > 1 && (
            <select className="input mt" value={branchId ?? ''} onChange={(e) => setBranchId(e.target.value)}>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          )}
        </div>
      </aside>
      <main className="main">
        <Outlet />
      </main>
    </div>
  )
}

export function Page({ children, flush }: { children: React.ReactNode; flush?: boolean }) {
  return <div className={`content ${flush ? 'flush' : ''}`}>{children}</div>
}
