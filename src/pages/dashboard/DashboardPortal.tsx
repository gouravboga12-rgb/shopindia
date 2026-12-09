import React, { useState } from 'react';
import { AppProvider } from '../../context/AppContext';
import { CustomerProvider, useCustomer } from '../../context/CustomerContext';
import { DashboardLayout, type DashboardTab } from '../../components/dashboard/DashboardLayout';
import { OverviewPage } from './Overview';
import { OrdersPage } from './Orders';
import { WishlistPage } from './Wishlist';
import { CartPage } from './Cart';
import { AddressesPage } from './Addresses';
import { NotificationsPage } from './Notifications';
import { ProfileSettingsPage } from './ProfileSettings';
import { SecurityPage } from './Security';
import { SupportCenterPage } from './Support';

const Content: React.FC<{ tab: DashboardTab; onNavigate: (t: DashboardTab) => void }> = ({ tab, onNavigate }) => {
  switch (tab) {
    case 'overview': return <OverviewPage onNavigate={onNavigate} />;
    case 'orders': return <OrdersPage />;
    case 'wishlist': return <WishlistPage />;
    case 'cart': return <CartPage />;
    case 'addresses': return <AddressesPage />;
    case 'notifications': return <NotificationsPage />;
    case 'profile': return <ProfileSettingsPage onNavigate={onNavigate} />;
    case 'security': return <SecurityPage />;
    case 'support': return <SupportCenterPage />;
    default: return <OverviewPage onNavigate={onNavigate} />;
  }
};

export const DashboardInner: React.FC<{ initialTab?: DashboardTab }> = ({ initialTab = 'overview' }) => {
  const { isAuthenticated } = useCustomer();
  const [tab, setTab] = useState<DashboardTab>(initialTab);

  React.useEffect(() => {
    if (!isAuthenticated) {
      window.history.replaceState(null, '', '/profile');
      window.dispatchEvent(new Event('shopindia:navigate'));
    }
  }, [isAuthenticated]);

  React.useEffect(() => {
    if (initialTab) {
      setTab(initialTab);
    }
  }, [initialTab]);

  if (!isAuthenticated) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center">
        <p className="text-sm font-bold text-slate-700 mb-3">Please sign in to access your account dashboard.</p>
        <button
          onClick={() => {
            window.history.pushState(null, '', '/profile');
            window.dispatchEvent(new Event('shopindia:navigate'));
          }}
          className="px-5 py-2.5 bg-brand-blue text-white rounded-xl text-xs font-black uppercase tracking-wider cursor-pointer"
        >
          Sign In
        </button>
      </div>
    );
  }

  return (
    <DashboardLayout activeTab={tab} onTabChange={setTab}>
      <Content tab={tab} onNavigate={(t) => setTab(t as DashboardTab)} />
    </DashboardLayout>
  );
};

export const DashboardPortal: React.FC = () => (
  <AppProvider>
    <CustomerProvider>
      <DashboardInner />
    </CustomerProvider>
  </AppProvider>
);