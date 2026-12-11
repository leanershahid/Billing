import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import {
  BarChart3, Boxes, ChefHat, Coins, CookingPot, Croissant, Gift, LayoutDashboard, LogOut, Menu, X,
  MonitorSmartphone, PackageCheck, ReceiptIndianRupee, Settings, ShoppingBasket, Store, Truck, Users, UtensilsCrossed, Wifi, WifiOff,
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
    { to: '/orders', label: 'Orders & returns', icon: ReceiptIndianRupee, perm: 'orders.view' },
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
  const location = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)
  const current = NAV.flatMap((g) => g.items).find((i) => (i.to === '/' ? location.pathname === '/' : location.pathname.startsWith(i.to)))

  // Close the mobile menu after navigating, and with Esc
  useEffect(() => setMenuOpen(false), [location.pathname])
  useEffect(() => {
    if (!menuOpen) return
    const h = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false)
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [menuOpen])

  const initials = (user?.fullName ?? '?').split(' ').map((s) => s[0]).slice(0, 2).join('').toUpperCase()
  const connection = online
    ? <span className="badge success"><Wifi aria-hidden="true" /> Online</span>
    : <span className="badge danger"><WifiOff aria-hidden="true" /> Offline</span>

  return (
    <div className="app">
      <a href="#main" className="skip-link">Skip to content</a>
      <header className="mobile-bar">
        <button className="btn btn-ghost icon-btn" aria-label="Open menu" aria-expanded={menuOpen} aria-controls="sidebar" onClick={() => setMenuOpen(true)}><Menu /></button>
        <div className="title">{current?.label ?? settings.business?.name ?? 'Hearth POS'}</div>
        {connection}
        {pending > 0 && <span className="badge warning"><PackageCheck aria-hidden="true" /> {pending}</span>}
      </header>
      <div className={`scrim ${menuOpen ? 'open' : ''}`} onClick={() => setMenuOpen(false)} aria-hidden="true" />
      <aside id="sidebar" className={`sidebar ${menuOpen ? 'open' : ''}`} aria-label="Main menu">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true"><ShoppingBasket size={20} /></div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div>{settings.business?.name ?? 'Hearth POS'}</div>
            <div className="brand-sub">Hearth POS · Bakery · Restaurant · Market</div>
          </div>
          {menuOpen && <button className="btn btn-ghost icon-btn" aria-label="Close menu" onClick={() => setMenuOpen(false)}><X /></button>}
        </div>
        <nav aria-label="Primary">
          {NAV.map((g) => {
            const items = g.items.filter((i) => !i.perm || can(i.perm))
            if (items.length === 0) return null
            return (
              <div className="nav-group" key={g.title} role="group" aria-labelledby={`nav-${g.title}`}>
                <div className="nav-title" id={`nav-${g.title}`}>{g.title}</div>
                {items.map((i) => (
                  <NavLink key={i.to} to={i.to} end={i.to === '/'} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                    <i.icon aria-hidden="true" /> {i.label}
                  </NavLink>
                ))}
              </div>
            )
          })}
        </nav>
        <div className="sidebar-foot stack">
          <div className="user-chip">
            <div className="avatar" aria-hidden="true">{initials}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="bold" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user?.fullName}</div>
              <div className="muted small">{user?.role}</div>
            </div>
            <button className="btn btn-ghost icon-btn" title="Sign out" aria-label="Sign out" onClick={logout}><LogOut /></button>
          </div>
          <div className="row small">
            {connection}
            {pending > 0 && <span className="badge warning"><PackageCheck aria-hidden="true" /> {pending} to sync</span>}
          </div>
          {branches.length > 1 && (
            <select className="input" aria-label="Branch" value={branchId ?? ''} onChange={(e) => setBranchId(e.target.value)}>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          )}
        </div>
      </aside>
      <main className="main" id="main" tabIndex={-1}>
        <Outlet />
      </main>
    </div>
  )
}

export function Page({ children, flush }: { children: React.ReactNode; flush?: boolean }) {
  return <div className={`content ${flush ? 'flush' : ''}`}>{children}</div>
}
