import React, { useState, useEffect, useCallback } from 'react';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { Menu, Store, Power, Bell, BellRing, BellOff, ShoppingBag, X, Send, CheckCircle2 } from 'lucide-react';
import { joinPanelRooms, useSocketEvent } from '../lib/socket';
import {
  fetchVendorPushState,
  enableVendorPush,
  syncExistingVendorPush,
  sendTestVendorPush,
  playOrderAlertChime,
  isWebPushSupported,
  isIosSafariWithoutPwa,
  getNotificationPermission,
} from './lib/vendorPush';
import { VendorProvider, useVendor } from './context/VendorContext';
import { VendorLogin } from './pages/VendorLogin';
import { VendorSidebar } from './VendorSidebar';
import { VendorBottomNav } from './components/VendorBottomNav';
import { VendorDashboard } from './pages/VendorDashboard';
import { VendorProducts } from './pages/VendorProducts';
import { VendorOrders } from './pages/VendorOrders';
import { VendorAnalytics } from './pages/VendorAnalytics';
import { VendorWallet } from './pages/VendorWallet';
import { VendorSupport } from './pages/VendorSupport';
import { VendorSettings } from './pages/VendorSettings';

const TAB_TITLES: Record<string, string> = {
  dashboard: 'Overview & Metrics',
  products: 'Products & Inventory',
  orders: 'Orders Fulfillment',
  analytics: 'Sales Analytics',
  wallet: 'Wallet & Payouts',
  'admin-help': 'Admin Help Desk',
  support: 'Admin Help Desk',
  settings: 'Store Settings & GPS',
};

const ALLOWED_TABS = new Set(Object.keys(TAB_TITLES));

const getInitialTab = (): string => {
  if (typeof window === 'undefined') return 'dashboard';
  const param = new URLSearchParams(window.location.search).get('tab');
  return param && ALLOWED_TABS.has(param) ? param : 'dashboard';
};

interface LiveOrderAlert {
  id: string;
  orderNumber: string;
  total: number;
  type?: string;
}

const VendorContent: React.FC = () => {
  const { isAuthenticated, user } = useAuth();
  const { vendor, isOnline, toggleOnline, toggling } = useVendor();
  const [tab, setTab] = useState<string>(getInitialTab);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Web Push notification state
  const [pushSupported, setPushSupported] = useState<boolean>(() => isWebPushSupported());
  const [pushConfigured, setPushConfigured] = useState<boolean>(true);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermission()
  );
  const [pushSubscribed, setPushSubscribed] = useState<boolean>(false);
  const [activeDeviceCount, setActiveDeviceCount] = useState<number>(0);
  const [pushBusy, setPushBusy] = useState<boolean>(false);
  const [pushBannerDismissed, setPushBannerDismissed] = useState<boolean>(false);
  const [pushFeedback, setPushFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showIosTip, setShowIosTip] = useState<boolean>(() => isIosSafariWithoutPwa());
  const [liveOrderAlert, setLiveOrderAlert] = useState<LiveOrderAlert | null>(null);

  const refreshPushState = useCallback(async () => {
    if (!isAuthenticated || !vendor?.id) return;
    const state = await fetchVendorPushState();
    setPushSupported(state.supported);
    setPushConfigured(state.configured);
    setPushPermission(state.permission);
    setPushSubscribed(state.subscribed);
    setActiveDeviceCount(state.activeDeviceCount);
    setShowIosTip(state.isIosSafariNeedsHomeScreen);
  }, [isAuthenticated, vendor?.id]);

  // Explicitly join vendor WebSocket room & silently sync existing push permission on login
  useEffect(() => {
    if (!isAuthenticated || !vendor?.id) return;
    const vendorToken = localStorage.getItem('shopindia_vendor_token') || undefined;
    joinPanelRooms({
      role: 'vendor',
      userId: user?.id,
      vendorId: vendor.id,
      token: vendorToken,
    });

    let cancelled = false;
    (async () => {
      await syncExistingVendorPush();
      if (!cancelled) {
        await refreshPushState();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, user?.id, vendor?.id, refreshPushState]);

  // Switch straight to Orders tab when clicking a Web Push notification while portal is open
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'OPEN_VENDOR_ORDERS') {
        setTab('orders');
        setLiveOrderAlert(null);
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
    };
  }, []);

  // Auto-dismiss transient push feedback toast
  useEffect(() => {
    if (!pushFeedback) return;
    const timer = setTimeout(() => setPushFeedback(null), 4500);
    return () => clearTimeout(timer);
  }, [pushFeedback]);

  // Global real-time order alert across ALL Vendor Panel tabs
  useSocketEvent(
    'order:created',
    (order: any) => {
      if (!isAuthenticated || !vendor?.id) return;
      if (order?.vendorId && order.vendorId !== vendor.id) return;
      playOrderAlertChime();
      setLiveOrderAlert({
        id: String(order?.id || Date.now()),
        orderNumber: String(order?.orderNumber || ''),
        total: Number(order?.total || 0),
        type: order?.type,
      });
    },
    [isAuthenticated, vendor?.id]
  );

  const handleEnablePush = async () => {
    setPushBusy(true);
    setPushFeedback(null);
    try {
      const res = await enableVendorPush();
      setPushPermission(res.permission);
      if (res.success) {
        setPushSubscribed(true);
        setActiveDeviceCount(res.activeDeviceCount);
        setPushFeedback({ type: 'ok', text: res.message });
      } else {
        setPushFeedback({ type: 'err', text: res.message });
      }
    } catch (err: any) {
      setPushFeedback({ type: 'err', text: err?.message || 'Failed to enable push alerts.' });
    } finally {
      setPushBusy(false);
    }
  };

  const handleTestPush = async () => {
    setPushBusy(true);
    setPushFeedback(null);
    try {
      const res = await sendTestVendorPush();
      if (res.sent > 0) {
        setPushFeedback({
          type: 'ok',
          text: `Test alert sent to ${res.sent} device${res.sent === 1 ? '' : 's'}.`,
        });
      } else {
        setPushFeedback({
          type: 'err',
          text: 'No active devices received the test alert. Try enabling alerts on this device.',
        });
      }
      await refreshPushState();
    } catch (err: any) {
      setPushFeedback({ type: 'err', text: err?.message || 'Failed to send test alert.' });
    } finally {
      setPushBusy(false);
    }
  };

  if (!isAuthenticated) {
    const registerRequested = window.location.pathname.includes('/register') || window.location.hash.includes('/register');
    return <VendorLogin initialRegister={registerRequested} />;
  }

  const handleTabChange = (newTab: string) => {
    setTab(newTab);
    setSidebarOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const renderTab = () => {
    switch (tab) {
      case 'dashboard':  return <VendorDashboard onNavigate={handleTabChange} />;
      case 'products':   return <VendorProducts />;
      case 'orders':     return <VendorOrders />;
      case 'analytics':  return <VendorAnalytics />;
      case 'wallet':     return <VendorWallet />;
      case 'admin-help':
      case 'support':    return <VendorSupport />;
      case 'settings':   return <VendorSettings />;
      default:           return <VendorDashboard />;
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-gray-800 flex flex-col lg:flex-row overflow-x-clip">
      {/* Mobile Top Header */}
      <header className="lg:hidden sticky top-0 z-40 bg-white border-b border-gray-200/80 px-3.5 sm:px-5 py-3 flex items-center justify-between gap-2 shadow-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-emerald-500 text-white flex items-center justify-center font-bold shrink-0 shadow-xs">
            <Store className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-sm font-black tracking-tight text-gray-900 truncate max-w-[130px] sm:max-w-[240px] md:max-w-[340px]">
                {vendor?.businessName || 'ShopIndia'}
              </span>
              <span className="text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.2 rounded font-mono shrink-0">
                STORE
              </span>
            </div>
            <p className="text-[11px] text-gray-500 font-medium truncate max-w-[140px] sm:max-w-[260px]">
              {TAB_TITLES[tab] || user?.name || 'Vendor Hub'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Mobile Push Alerts Toggle */}
          <button
            onClick={pushSubscribed ? handleTestPush : handleEnablePush}
            disabled={pushBusy}
            title={
              pushSubscribed
                ? `Push Alerts ON (${activeDeviceCount} device${activeDeviceCount === 1 ? '' : 's'}) — tap to send test`
                : 'Enable Order Push Alerts'
            }
            className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
              pushSubscribed
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : pushPermission === 'denied'
                ? 'bg-red-50 text-red-600 border-red-200'
                : 'bg-amber-50 text-amber-700 border-amber-200'
            }`}
            aria-label={pushSubscribed ? 'Send Test Order Alert' : 'Enable Push Order Alerts'}
          >
            {pushSubscribed ? (
              <BellRing className="w-4 h-4" />
            ) : pushPermission === 'denied' ? (
              <BellOff className="w-4 h-4" />
            ) : (
              <Bell className="w-4 h-4" />
            )}
          </button>

          {/* Mobile Online Toggle Switch */}
          <button
            onClick={() => toggleOnline()}
            disabled={toggling}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-full font-bold text-xs transition-all cursor-pointer whitespace-nowrap active:scale-95 ${
              isOnline
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                : 'bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-300'
            }`}
          >
            <Power className={`w-3.5 h-3.5 ${isOnline ? 'animate-pulse' : ''}`} />
            <span>{isOnline ? 'ONLINE' : 'OFFLINE'}</span>
          </button>

          <button
            onClick={() => setSidebarOpen(true)}
            className="p-1.5 rounded-xl text-gray-700 hover:text-emerald-700 hover:bg-emerald-50 border border-gray-200 transition-colors cursor-pointer"
            aria-label="Open Navigation Menu"
          >
            <Menu size={18} />
          </button>
        </div>
      </header>

      {/* Desktop & Mobile Drawer Sidebar */}
      <VendorSidebar
        currentTab={tab}
        onTabChange={handleTabChange}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      {/* Main Content View with Safe Bottom Padding for Mobile Nav */}
      <main className="flex-1 min-w-0 p-3.5 sm:p-6 lg:p-8 pb-24 lg:pb-8 overflow-y-auto max-w-7xl mx-auto w-full">
        {/* Desktop Top Header Bar with Store Online/Offline Switch */}
        <div className="hidden lg:flex items-center justify-between bg-white border border-gray-200/80 rounded-2xl px-6 py-4 mb-6 shadow-xs">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold shadow-2xs">
              <Store className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-gray-900 font-heading">
                  {vendor?.businessName || user?.name || 'My Merchant Store'}
                </h2>
                <span className="text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full uppercase tracking-wider font-mono">
                  Verified Partner
                </span>
              </div>
              <p className="text-xs text-gray-500 font-medium">
                {TAB_TITLES[tab] || 'Overview'} • {vendor?.city ? `${vendor.city}, ${vendor.state || 'India'}` : 'Hyper-local Delivery Network'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Desktop Push Alerts Control */}
            {pushSubscribed ? (
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                  <BellRing className="w-3.5 h-3.5" />
                  <span>Alerts ON{activeDeviceCount > 0 ? ` (${activeDeviceCount})` : ''}</span>
                </span>
                <button
                  type="button"
                  onClick={handleTestPush}
                  disabled={pushBusy}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-semibold text-gray-600 hover:text-emerald-700 hover:bg-emerald-50 border border-gray-200 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
                  title="Send a test push notification to all your logged-in devices"
                >
                  <Send className="w-3 h-3" />
                  <span>Test</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleEnablePush}
                disabled={pushBusy || !pushConfigured}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                  pushPermission === 'denied'
                    ? 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                    : 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                }`}
              >
                {pushPermission === 'denied' ? (
                  <>
                    <BellOff className="w-3.5 h-3.5" />
                    <span>Alerts Blocked</span>
                  </>
                ) : (
                  <>
                    <Bell className="w-3.5 h-3.5" />
                    <span>{pushBusy ? 'Enabling...' : 'Enable Alerts'}</span>
                  </>
                )}
              </button>
            )}

            <div className="h-7 w-px bg-gray-200" />

            <div className="text-right">
              <div className="flex items-center justify-end gap-1.5">
                <span className={`w-2.5 h-2.5 rounded-full ${isOnline ? 'bg-emerald-500 animate-pulse' : 'bg-amber-400'}`} />
                <p className="text-xs font-bold text-gray-900">
                  {isOnline ? 'Store is ONLINE' : 'Store is OFFLINE'}
                </p>
              </div>
              <p className="text-[11px] text-gray-500">
                {isOnline ? 'Receiving orders & service bookings' : 'Incoming orders paused'}
              </p>
            </div>

            {/* Desktop Online / Offline Action Button */}
            <button
              onClick={() => toggleOnline()}
              disabled={toggling}
              className={`flex items-center gap-2 px-4 py-2 rounded-full font-bold text-xs sm:text-sm transition-all shadow-xs active:scale-95 cursor-pointer whitespace-nowrap ${
                isOnline
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-500/20'
                  : 'bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-300'
              }`}
            >
              <Power className={`w-4 h-4 ${isOnline ? 'animate-pulse' : ''}`} />
              <span>{isOnline ? 'ONLINE' : 'GO ONLINE'}</span>
            </button>
          </div>
        </div>

        {/* Push Feedback Toast */}
        {pushFeedback && (
          <div
            className={`mb-4 px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-medium flex items-center justify-between gap-3 ${
              pushFeedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            <div className="flex items-center gap-2">
              {pushFeedback.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <BellOff className="w-4 h-4 shrink-0" />
              )}
              <span>{pushFeedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setPushFeedback(null)}
              className="p-0.5 rounded hover:bg-black/5 cursor-pointer"
              aria-label="Dismiss message"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Dismissible Enable Push Prompt Banner */}
        {pushSupported && pushConfigured && pushPermission === 'default' && !pushBannerDismissed && (
          <div className="mb-4 bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200 rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
            <div className="flex items-start sm:items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                <Bell className="w-4 h-4" />
              </div>
              <div>
                <p className="text-sm font-bold text-gray-900">Get instant push alerts for new orders</p>
                <p className="text-xs text-gray-600">
                  Receive notifications on every logged-in device even when this tab is closed or minimized.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleEnablePush}
                disabled={pushBusy}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-60"
              >
                {pushBusy ? 'Enabling...' : 'Enable Push Alerts'}
              </button>
              <button
                type="button"
                onClick={() => setPushBannerDismissed(true)}
                className="p-1.5 rounded-lg text-gray-500 hover:text-gray-800 hover:bg-white/70 cursor-pointer"
                aria-label="Dismiss banner"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Subtle iOS Safari Home Screen tip */}
        {showIosTip && !pushSubscribed && !pushBannerDismissed && (
          <div className="mb-4 bg-sky-50 border border-sky-200 rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-sky-900">
            <span>
              <strong>iPhone/iPad tip:</strong> Tap <strong>Share → Add to Home Screen</strong> to receive background order push alerts.
            </span>
            <button
              type="button"
              onClick={() => setPushBannerDismissed(true)}
              className="p-1 rounded text-sky-700 hover:bg-sky-100 cursor-pointer"
              aria-label="Dismiss tip"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {renderTab()}
      </main>

      {/* Global Floating New Order Alert Banner (visible on all Vendor tabs) */}
      {liveOrderAlert && (
        <div className="fixed bottom-20 lg:bottom-6 right-4 left-4 sm:left-auto sm:w-96 z-50 bg-gray-900 text-white rounded-2xl shadow-2xl border border-emerald-500/40 p-4 flex items-center justify-between gap-3 animate-in slide-in-from-bottom duration-200">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0 animate-pulse">
              <ShoppingBag className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                {liveOrderAlert.type === 'quick_commerce' ? 'New Quick Order' : 'New Order Received'}
              </p>
              <p className="text-sm font-bold truncate">
                {liveOrderAlert.orderNumber ? `#${liveOrderAlert.orderNumber} • ` : ''}
                ₹{liveOrderAlert.total.toLocaleString('en-IN')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setTab('orders');
                setLiveOrderAlert(null);
              }}
              className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              View Order
            </button>
            <button
              type="button"
              onClick={() => setLiveOrderAlert(null)}
              className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 cursor-pointer"
              aria-label="Dismiss order alert"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Mobile Sticky Bottom Navigation */}
      <VendorBottomNav currentTab={tab} onTabChange={handleTabChange} onOpenMore={() => setSidebarOpen(true)} />
    </div>
  );
};

export const VendorPortal: React.FC = () => (
  <AuthProvider storagePrefix="vendor">
    <VendorProvider>
      <VendorContent />
    </VendorProvider>
  </AuthProvider>
);
