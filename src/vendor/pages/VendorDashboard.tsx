import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { ShoppingBag, DollarSign, Wallet, Clock, Package, Settings, ArrowRight } from 'lucide-react';

interface VendorDashboardProps {
  onNavigate?: (tab: string) => void;
}

export const VendorDashboard: React.FC<VendorDashboardProps> = ({ onNavigate }) => {
  const [data, setData] = useState<any>(null);
  const [wallet, setWallet] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      api.get<any>('/api/vendor/analytics/summary').catch(() => null),
      api.get<any>('/api/vendor/wallet').catch(() => null),
    ]).then(([analyticsRes, walletRes]) => {
      setData(analyticsRes);
      setWallet(walletRes);
    }).finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="h-40 skeleton-shimmer rounded-2xl" />;
  }

  const pendingCount = data?.ordersByStatus
    ?.filter((s: any) => !['delivered', 'cancelled', 'refunded'].includes(s._id))
    ?.reduce((sum: number, s: any) => sum + s.count, 0) || 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Vendor Overview</h1>
        <p className="text-xs sm:text-sm text-gray-500">Track your product sales, fulfillment pipeline, and wallet balance</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-gray-100 shadow-premium flex flex-col sm:flex-row items-start sm:items-center gap-2.5 sm:gap-4 min-w-0">
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold shrink-0">
            <DollarSign className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div className="min-w-0 w-full">
            <p className="text-[11px] sm:text-xs text-gray-400 font-semibold uppercase truncate">Total Revenue</p>
            <p className="text-lg sm:text-2xl font-bold text-gray-900 font-numbers truncate">₹{data?.allTime?.total || 0}</p>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-gray-100 shadow-premium flex flex-col sm:flex-row items-start sm:items-center gap-2.5 sm:gap-4 min-w-0">
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold shrink-0">
            <ShoppingBag className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div className="min-w-0 w-full">
            <p className="text-[11px] sm:text-xs text-gray-400 font-semibold uppercase truncate">Total Orders</p>
            <p className="text-lg sm:text-2xl font-bold text-gray-900 font-numbers truncate">{data?.allTime?.count || 0}</p>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-gray-100 shadow-premium flex flex-col sm:flex-row items-start sm:items-center gap-2.5 sm:gap-4 min-w-0">
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold shrink-0">
            <Clock className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div className="min-w-0 w-full">
            <p className="text-[11px] sm:text-xs text-gray-400 font-semibold uppercase truncate">Pending Orders</p>
            <p className="text-lg sm:text-2xl font-bold text-gray-900 font-numbers truncate">{pendingCount}</p>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-gray-100 shadow-premium flex flex-col sm:flex-row items-start sm:items-center gap-2.5 sm:gap-4 min-w-0">
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center font-bold shrink-0">
            <Wallet className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div className="min-w-0 w-full">
            <p className="text-[11px] sm:text-xs text-gray-400 font-semibold uppercase truncate">Wallet Balance</p>
            <p className="text-lg sm:text-2xl font-bold text-gray-900 font-numbers truncate">₹{Number(wallet?.walletBalance ?? wallet?.pendingFromShopIndia ?? 0).toLocaleString('en-IN')}</p>
          </div>
        </div>
      </div>

      {/* Mobile & Tablet Quick Actions */}
      <div className="lg:hidden bg-white rounded-2xl p-4 border border-gray-100 shadow-premium space-y-3">
        <h2 className="text-xs font-bold text-gray-500 uppercase tracking-wider">Quick Actions</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          {[
            { id: 'products', label: 'Products & Stock', icon: Package, color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
            { id: 'orders', label: 'Orders', icon: ShoppingBag, color: 'bg-blue-50 text-blue-700 border-blue-200' },
            { id: 'wallet', label: 'Wallet', icon: Wallet, color: 'bg-purple-50 text-purple-700 border-purple-200' },
            { id: 'settings', label: 'Settings & GPS', icon: Settings, color: 'bg-amber-50 text-amber-800 border-amber-200' },
          ].map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.id}
                type="button"
                onClick={() => onNavigate?.(action.id)}
                className={`p-3 rounded-xl border text-left flex items-center justify-between gap-2 transition-all active:scale-95 cursor-pointer min-h-[48px] ${action.color}`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="text-xs font-bold truncate">{action.label}</span>
                </div>
                <ArrowRight className="w-3.5 h-3.5 shrink-0 opacity-70" />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
