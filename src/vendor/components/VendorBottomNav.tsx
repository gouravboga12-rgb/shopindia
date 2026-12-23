import React from 'react';
import { LayoutDashboard, Package, ShoppingBag, Wallet, Menu } from 'lucide-react';

interface VendorBottomNavProps {
  currentTab: string;
  onTabChange: (tab: string) => void;
  onOpenMore?: () => void;
}

export const VendorBottomNav: React.FC<VendorBottomNavProps> = ({ currentTab, onTabChange, onOpenMore }) => {
  const tabs = [
    { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
    { id: 'products', label: 'Products', icon: Package },
    { id: 'orders', label: 'Orders', icon: ShoppingBag },
    { id: 'wallet', label: 'Wallet', icon: Wallet },
  ];

  const isMoreActive = ['analytics', 'admin-help', 'support', 'settings'].includes(currentTab);

  return (
    <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 border-t border-slate-200/90 backdrop-blur-lg px-1 py-1.5 safe-area-bottom shadow-[0_-4px_20px_rgba(0,0,0,0.06)]">
      <div className="grid grid-cols-5 items-center">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = currentTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`relative flex flex-col items-center justify-center py-1 px-1 rounded-xl transition-all cursor-pointer min-w-0 ${
                isActive ? 'text-emerald-700 font-bold' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon className={`w-5 h-5 transition-transform ${isActive ? 'scale-110 text-emerald-600' : ''}`} />
              <span className="text-[10px] mt-1 tracking-tight truncate max-w-full">{tab.label}</span>
              {isActive && (
                <span className="w-1.5 h-1.5 bg-emerald-600 rounded-full mt-0.5 animate-in fade-in" />
              )}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => onOpenMore?.()}
          className={`relative flex flex-col items-center justify-center py-1 px-1 rounded-xl transition-all cursor-pointer min-w-0 ${
            isMoreActive ? 'text-emerald-700 font-bold' : 'text-slate-500 hover:text-slate-800'
          }`}
          aria-label="Open More Menu"
        >
          <Menu className={`w-5 h-5 transition-transform ${isMoreActive ? 'scale-110 text-emerald-600' : ''}`} />
          <span className="text-[10px] mt-1 tracking-tight truncate max-w-full">More</span>
          {isMoreActive && (
            <span className="w-1.5 h-1.5 bg-emerald-600 rounded-full mt-0.5 animate-in fade-in" />
          )}
        </button>
      </div>
    </nav>
  );
};

