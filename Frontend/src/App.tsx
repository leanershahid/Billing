import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppProvider, useApp } from './app/AppContext'
import { Shell } from './app/Shell'
import { LoginPage } from './pages/Login'
import { DashboardPage } from './pages/Dashboard'
import { PosPage } from './pages/pos/PosPage'
import { TablesPage } from './pages/restaurant/Tables'
import { KitchenPage } from './pages/restaurant/Kitchen'
import { OnlineOrdersPage } from './pages/sales/OnlineOrders'
import { OrdersPage } from './pages/sales/Orders'
import { CashPage } from './pages/sales/Cash'
import { PreordersPage } from './pages/bakery/Preorders'
import { ProductionPage } from './pages/bakery/Production'
import { RecipesPage } from './pages/bakery/Recipes'
import { WastePage } from './pages/bakery/Waste'
import { ProductsPage } from './pages/inventory/Products'
import { InventoryPage } from './pages/inventory/Inventory'
import { PurchasingPage } from './pages/inventory/Purchasing'
import { CustomersPage } from './pages/customers/Customers'
import { LoyaltyPage } from './pages/customers/Loyalty'
import { PromotionsPage } from './pages/customers/Promotions'
import { ReportsPage } from './pages/Reports'
import { SettingsPage } from './pages/settings/Settings'
import { ShopPage } from './pages/Shop'

function Protected() {
  const { user } = useApp()
  if (!user) return <Navigate to="/login" replace />
  return <Shell />
}

export default function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <Routes>
          <Route path="/login" element={<LoginRoute />} />
          <Route path="/shop" element={<ShopPage />} />
          <Route element={<Protected />}>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/pos" element={<PosPage />} />
            <Route path="/tables" element={<TablesPage />} />
            <Route path="/kitchen" element={<KitchenPage />} />
            <Route path="/online-orders" element={<OnlineOrdersPage />} />
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/cash" element={<CashPage />} />
            <Route path="/bakery/preorders" element={<PreordersPage />} />
            <Route path="/bakery/production" element={<ProductionPage />} />
            <Route path="/bakery/recipes" element={<RecipesPage />} />
            <Route path="/bakery/waste" element={<WastePage />} />
            <Route path="/products" element={<ProductsPage />} />
            <Route path="/inventory" element={<InventoryPage />} />
            <Route path="/purchasing" element={<PurchasingPage />} />
            <Route path="/customers" element={<CustomersPage />} />
            <Route path="/loyalty" element={<LoyaltyPage />} />
            <Route path="/promotions" element={<PromotionsPage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </AppProvider>
    </BrowserRouter>
  )
}

function LoginRoute() {
  const { user } = useApp()
  return user ? <Navigate to="/" replace /> : <LoginPage />
}
