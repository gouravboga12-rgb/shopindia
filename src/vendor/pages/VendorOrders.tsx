import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useSocketEvent } from '../../lib/socket';
import { Search, RefreshCw, Phone, MessageSquare, Mail, ExternalLink, Trash2, FileText, AlertTriangle, X, Loader2, CheckCircle2, Copy, Check, Bike, Truck, Zap, Box, Eye, Download, FileCheck, Stethoscope } from 'lucide-react';
import { generateAndPrintInvoice } from '../../utils/invoiceGenerator';
import { printShopIndiaShippingLabel } from '../../utils/shippingLabelGenerator';
import { LiveOrderTrackingModal } from '../../components/common/LiveOrderTrackingModal';
import { PaginationBar } from '../../components/common/PaginationBar';

function isPharmacyOrder(order: any): boolean {
  if (!order || order.type !== 'quick_commerce') return false;
  const items = order.items || [];
  return items.some((it: any) => {
    const prod = it.product || {};
    const catName = String(prod.category?.name || '').toLowerCase();
    const itemName = String(it.name || prod.name || '').toLowerCase();
    const tags: string[] = (prod.tags || []).map((t: any) => String(t).toLowerCase().trim());
    if (tags.some(t => ['rx_required', 'rx', 'prescription_required', 'rx_optional', 'prescription_optional', 'pharmacy', 'medicine'].includes(t))) {
      return true;
    }
    if (/pharmacy|pharma|medicine|medical|rx|wellness|chemist/.test(catName)) return true;
    return /\b(tablet|tablets|capsule|capsules|syrup|paracetamol|dolo|ointment|inhaler|insulin)\b/i.test(itemName);
  });
}

function parseOrderPrescription(notes?: string | null) {
  if (!notes || !notes.includes('Rx Prescription:')) return null;
  const match = notes.match(/Rx Prescription:\s*([^\s|\]]+)/i);
  const rawUrl = match ? match[1] : null;
  if (!rawUrl) return null;
  const patientMatch = notes.match(/Patient:\s*([^|\]]+)/i);
  const ageMatch = notes.match(/Age:\s*([^|\]]+)/i);
  const noteMatch = notes.match(/Rx Note:\s*([^|\]]+)/i);

  const apiBase = (import.meta.env.VITE_API_URL || 'http://localhost:5001').replace(/\/api\/?$/, '').replace(/\/$/, '');
  const fullUrl = rawUrl.startsWith('http') ? rawUrl : `${apiBase}${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;

  return {
    url: fullUrl,
    rawUrl,
    patient: patientMatch ? patientMatch[1].trim() : 'Customer / Patient',
    age: ageMatch ? ageMatch[1].trim() : null,
    doctorNote: noteMatch ? noteMatch[1].trim() : null
  };
}

export const VendorOrders: React.FC = () => {
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Sticky Delete Confirmation Modal State
  const [orderToDelete, setOrderToDelete] = useState<any | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const [trackingOrderId, setTrackingOrderId] = useState<string | null>(null);
  const [channelFilter, setChannelFilter] = useState<'all' | 'quick_commerce' | 'traditional'>('all');
  const [cancelModalOrder, setCancelModalOrder] = useState<any | null>(null);
  const [cancelReason, setCancelReason] = useState<string>('');
  const [isCancelling, setIsCancelling] = useState<boolean>(false);
  const [viewingPrescription, setViewingPrescription] = useState<any | null>(null);

  const load = () => {
    setLoading(true);
    api.get<{ orders: any[] }>('/api/vendor/orders')
      .then(d => setOrders(d.orders || []))
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  // Instant real-time table refresh (sound + popup handled globally in VendorPortal)
  useSocketEvent('order:created', () => {
    load();
  });

  useSocketEvent('order:status_changed', () => {
    load();
  });

  // Auto-dismiss success toast
  useEffect(() => {
    if (!successToast) return;
    const timer = setTimeout(() => setSuccessToast(null), 4000);
    return () => clearTimeout(timer);
  }, [successToast]);

  const updateStatus = async (id: string, status: string) => {
    setActionLoadingId(id);
    try {
      await api.patch(`/api/vendor/orders/${id}/status`, { status });
      setOrders(prev => prev.map(o => o.id === id ? { ...o, status } : o));
      setSuccessToast(`Order #${orders.find(o => o.id === id)?.orderNumber || id} updated to ${status}`);
    } catch (err: any) {
      alert(err.message || 'Failed to update order status');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleBroadcastToRiders = async (orderId: string) => {
    setActionLoadingId(orderId);
    try {
      await api.post(`/api/vendor/orders/${orderId}/broadcast`, {});
      setSuccessToast(`Order broadcasted to active nearby riders! 🛵`);
      load();
    } catch (err: any) {
      alert(err.message || 'Failed to broadcast order to riders');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleShipViaShiprocket = async (orderId: string) => {
    setActionLoadingId(orderId);
    try {
      const res: any = await api.post('/api/shiprocket/create-shipment', { orderId });
      setSuccessToast(`Shipment booked via Shiprocket! Courier: ${res.shipment?.courierName || 'Assigned'}, AWB: ${res.shipment?.awbCode || 'Ready'}`);
      load();
    } catch (err: any) {
      alert(err.message || 'Failed to book Shiprocket shipment');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleConfirmHandover = async (orderId: string) => {
    setActionLoadingId(orderId);
    try {
      await api.post(`/api/vendor/orders/${orderId}/handover`, {});
      setSuccessToast(`Handover confirmed! Order #${orders.find(o => o.id === orderId)?.orderNumber || orderId} handed to rider. 🛵`);
      load();
    } catch (err: any) {
      alert(err.message || 'Failed to confirm handover');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleExecuteCancel = async () => {
    if (!cancelModalOrder || !cancelReason.trim()) return;
    setIsCancelling(true);
    try {
      await api.post(`/api/vendor/orders/${cancelModalOrder.id}/cancel`, { reason: cancelReason.trim() });
      setSuccessToast(`Order #${cancelModalOrder.orderNumber} cancelled. Inventory restocked & customer notified.`);
      setCancelModalOrder(null);
      setCancelReason('');
      load();
    } catch (err: any) {
      alert(err.message || 'Failed to cancel order');
    } finally {
      setIsCancelling(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!orderToDelete) return;
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      await api.delete(`/api/vendor/orders/${orderToDelete.id}`);
      setOrders(prev => prev.filter(o => o.id !== orderToDelete.id));
      setSuccessToast(`Order #${orderToDelete.orderNumber} deleted permanently across the platform.`);
      setOrderToDelete(null);
    } catch (err: any) {
      setDeleteError(err.message || 'Failed to delete order. Please try again.');
    } finally {
      setDeleteLoading(false);
    }
  };

  const copyOrderNumber = (num: string) => {
    navigator.clipboard.writeText(num);
    setCopiedId(num);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const filtered = orders.filter(o => {
    const matchesChannel = channelFilter === 'all' ||
      (channelFilter === 'quick_commerce' ? o.type === 'quick_commerce' : o.type !== 'quick_commerce');

    const matchesQ = !q ||
      o.orderNumber?.toLowerCase().includes(q.toLowerCase()) ||
      o.id?.toLowerCase().includes(q.toLowerCase()) ||
      o.customer?.name?.toLowerCase().includes(q.toLowerCase()) ||
      o.customer?.phone?.toLowerCase().includes(q.toLowerCase()) ||
      o.customer?.email?.toLowerCase().includes(q.toLowerCase()) ||
      o.items?.some((item: any) => item.name?.toLowerCase().includes(q.toLowerCase()) || item.product?.name?.toLowerCase().includes(q.toLowerCase()));

    const matchesStatus = statusFilter === 'all' || o.status === statusFilter;
    return matchesChannel && matchesQ && matchesStatus;
  });

  const PAGE_SIZE = 15;
  const [currentPage, setCurrentPage] = useState(1);
  useEffect(() => {
    setCurrentPage(1);
  }, [q, statusFilter, channelFilter]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedOrders = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {successToast && (
        <div className="fixed top-4 left-3 right-3 sm:left-auto sm:top-6 sm:right-6 sm:max-w-md z-50 bg-emerald-600 text-white px-4 py-3 rounded-2xl shadow-2xl flex items-center gap-3 text-sm font-bold animate-in fade-in slide-in-from-top-4 duration-300 border border-emerald-500">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <span className="flex-1 min-w-0 break-words">{successToast}</span>
          <button onClick={() => setSuccessToast(null)} className="ml-1 hover:opacity-75 shrink-0 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 font-heading">Vendor Order Fulfillment</h1>
          <p className="text-xs text-gray-500 mt-0.5">Manage customer orders, contact buyers via Phone or WhatsApp, review invoices, and handle pipeline updates</p>
        </div>
        <button
          onClick={load}
          className="px-3.5 py-2 bg-white border border-gray-200 text-gray-700 rounded-xl text-xs font-bold hover:bg-gray-50 flex items-center gap-2 shadow-sm transition-all cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          <span>Refresh Orders</span>
        </button>
      </div>

      {/* Channel Selector Pills */}
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 pb-1">
        <button
          onClick={() => setChannelFilter('all')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
            channelFilter === 'all'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-50'
          }`}
        >
          All Channels ({orders.length})
        </button>
        <button
          onClick={() => setChannelFilter('quick_commerce')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
            channelFilter === 'quick_commerce'
              ? 'bg-amber-500 text-slate-950 shadow-sm font-black'
              : 'bg-white text-amber-700 border border-amber-200 hover:bg-amber-50'
          }`}
        >
          <Zap size={13} className="fill-current" />
          <span>⚡ Quick Shopping (Hyperlocal) ({orders.filter(o => o.type === 'quick_commerce').length})</span>
        </button>
        <button
          onClick={() => setChannelFilter('traditional')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
            channelFilter === 'traditional'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-white text-blue-700 border border-blue-200 hover:bg-blue-50'
          }`}
        >
          <Truck size={13} />
          <span>🇮🇳 Shop India (Pan-India) ({orders.filter(o => o.type !== 'quick_commerce').length})</span>
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 pb-1 sm:pb-0">
          {[
            { id: 'all', label: 'All Orders' },
            { id: 'placed', label: 'Placed' },
            { id: 'confirmed', label: 'Confirmed' },
            { id: 'packing', label: 'Packing' },
            { id: 'ready_to_ship', label: 'Ready to Ship' },
            { id: 'shipped', label: 'Shipped' },
            { id: 'delivered', label: 'Delivered' },
            { id: 'cancelled', label: 'Cancelled' },
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-[#10B981] text-white shadow-sm'
                  : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Search order #, customer, phone, or product..."
            className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#10B981]/20 bg-white"
          />
        </div>
      </div>

      {/* Desktop Orders Table (lg+) */}
      <div className="hidden lg:block bg-white rounded-2xl border border-gray-100 shadow-premium overflow-x-auto">
        <table className="w-full text-xs text-left min-w-[1050px]">
          <thead className="bg-gray-50/80 border-b border-gray-100 text-gray-500 uppercase tracking-wider text-[11px]">
            <tr>
              <th className="px-4 py-3.5 font-bold">Order ID</th>
              <th className="px-4 py-3.5 font-bold">Customer Details</th>
              <th className="px-4 py-3.5 font-bold">Product Details &amp; Link</th>
              <th className="px-4 py-3.5 font-bold">Item Total (Payout)</th>
              <th className="px-4 py-3.5 font-bold">Status</th>
              <th className="px-4 py-3.5 font-bold">Fulfillment Actions</th>
              <th className="px-4 py-3.5 font-bold text-center text-red-600">Delete Option</th>
              <th className="px-4 py-3.5 font-bold text-center">Invoice</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {loading ? (
              Array.from({ length: 3 }).map((_, i) => (
                <tr key={i}><td colSpan={8} className="px-4 py-6"><div className="h-4 skeleton-shimmer rounded" /></td></tr>
              ))
            ) : filtered.length === 0 ? (
              <tr><td colSpan={8} className="text-center py-14 text-gray-400 font-medium">No matching orders found.</td></tr>
            ) : (
              paginatedOrders.map(o => {
                const customer = o.customer || {};
                const customerName = customer.name || 'Customer';
                const customerPhone = customer.phone || o.deliveryPhone || '';
                const cleanPhone = customerPhone.replace(/\D/g, '');
                // Format phone for WhatsApp: if 10 digits in India, prefix 91
                const waPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
                const waMessage = encodeURIComponent(`Hello ${customerName}, this is regarding your ShopIndia order #${o.orderNumber}.`);
                const rx = isPharmacyOrder(o) ? parseOrderPrescription(o.notes) : null;

                return (
                  <tr key={o.id} className="hover:bg-gray-50/50 transition-colors">
                    {/* Order ID */}
                    <td className="px-4 py-4 align-top">
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="px-1.5 py-0.5 bg-orange-100 text-orange-900 border border-orange-300 font-black rounded text-[10px] font-mono shadow-2xs">
                            Token: #{(o.orderNumber || '').replace(/^OD-/, '').slice(-4)}
                          </span>
                          <span className="font-mono font-black text-gray-900 text-xs tracking-tight">{o.orderNumber}</span>
                          <button
                            onClick={() => copyOrderNumber(o.orderNumber)}
                            className="text-gray-400 hover:text-gray-700 transition-colors p-0.5 rounded cursor-pointer"
                            title="Copy Order ID"
                          >
                            {copiedId === o.orderNumber ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                          </button>
                        </div>
                        <span className="text-[10px] text-gray-400">
                          {o.createdAt ? new Date(o.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Recent'}
                        </span>
                        <div className="flex items-center gap-1 flex-wrap">
                          <span className="inline-block px-1.5 py-0.5 bg-gray-100 text-gray-600 text-[10px] font-bold rounded w-fit capitalize">
                            {o.type?.replace('_', ' ') || 'Traditional'}
                          </span>
                          {rx && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-emerald-100 text-emerald-800 border border-emerald-300 text-[9.5px] font-black rounded w-fit">
                              <FileCheck size={10} className="text-emerald-700" />
                              <span>Rx</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Customer Details with Call & WhatsApp buttons */}
                    <td className="px-4 py-4 align-top">
                      <div className="flex flex-col gap-1 max-w-[200px]">
                        <p className="font-bold text-gray-900 text-xs">{customerName}</p>
                        
                        {customerPhone ? (
                          <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                            <span className="font-mono text-[11px] text-gray-600 font-semibold">{customerPhone}</span>
                            <div className="flex items-center gap-1 mt-1">
                              {/* Call Action */}
                              <a
                                href={`tel:${customerPhone}`}
                                title={`Call ${customerName}`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 rounded-lg text-[10px] font-bold transition-all"
                              >
                                <Phone size={10} />
                                <span>Call</span>
                              </a>
                              {/* WhatsApp Action */}
                              <a
                                href={`https://wa.me/${waPhone}?text=${waMessage}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Chat on WhatsApp"
                                className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 rounded-lg text-[10px] font-bold transition-all"
                              >
                                <MessageSquare size={10} className="fill-emerald-600/30" />
                                <span>WhatsApp</span>
                              </a>
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-gray-400 italic">No phone on file</span>
                        )}

                        {customer.email && (
                          <a
                            href={`mailto:${customer.email}?subject=Regarding Order ${o.orderNumber}`}
                            className="text-[10px] text-gray-400 hover:text-gray-700 flex items-center gap-1 truncate mt-0.5"
                            title={customer.email}
                          >
                            <Mail size={10} className="shrink-0" />
                            <span className="truncate">{customer.email}</span>
                          </a>
                        )}
                      </div>
                    </td>

                    {/* Product Details & Storefront Redirect Link */}
                    <td className="px-4 py-4 align-top">
                      <div className="space-y-2.5 max-w-[280px]">
                        {o.items && o.items.length > 0 ? (
                          o.items.map((item: any, idx: number) => {
                            const prod = item.product || {};
                            const prodId = item.productId || prod.id;
                            const prodImg = prod.images?.[0]?.url || item.image || '';
                            const prodTitle = item.name || prod.name || 'Product Item';

                            return (
                              <div key={idx} className="flex items-start gap-2.5 p-2 rounded-xl bg-gray-50/70 border border-gray-100 hover:bg-gray-100/60 transition-colors">
                                {prodImg ? (
                                  <img
                                    src={prodImg}
                                    alt={prodTitle}
                                    className="w-10 h-10 object-contain rounded-lg bg-white border border-gray-200 p-0.5 shrink-0"
                                  />
                                ) : (
                                  <div className="w-10 h-10 rounded-lg bg-white border border-gray-200 flex items-center justify-center text-gray-400 shrink-0 font-bold text-[10px]">
                                    ITEM
                                  </div>
                                )}
                                <div className="flex-1 min-w-0">
                                  <p className="font-bold text-gray-900 text-xs truncate" title={prodTitle}>
                                    {prodTitle}
                                  </p>
                                  <div className="flex items-center gap-2 text-[11px] text-gray-500 font-numbers mt-0.5">
                                    <span>Qty: <strong className="text-gray-800 font-bold">{item.quantity}</strong></span>
                                    <span>•</span>
                                    <span>₹{item.price} each</span>
                                  </div>

                                  {/* Storefront Redirect Link */}
                                  {prodId && (
                                    <a
                                      href={`/?productId=${prodId}#/detail`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-[10.5px] font-bold text-emerald-600 hover:text-emerald-700 hover:underline mt-1 cursor-pointer"
                                      title="Open product on storefront to see exact details"
                                    >
                                      <span>View Product</span>
                                      <ExternalLink size={10} />
                                    </a>
                                  )}
                                </div>
                              </div>
                            );
                          })
                        ) : (
                          <span className="text-gray-400 italic text-[11px]">No items listed</span>
                        )}

                        {/* 📄 Doctor's Prescription (Rx) Banner */}
                        {rx && (
                          <div className="mt-2.5 p-2.5 bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-200 rounded-xl space-y-1.5 shadow-xs">
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <div className="w-5 h-5 rounded-md bg-emerald-600 text-white flex items-center justify-center shrink-0">
                                  <FileCheck size={12} />
                                </div>
                                <span className="text-[11px] font-extrabold text-emerald-950 truncate">
                                  Doctor's Rx Attached
                                </span>
                              </div>
                              <button
                                onClick={() => setViewingPrescription({ ...rx, orderNumber: o.orderNumber })}
                                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-black rounded-lg shadow-xs flex items-center gap-1 cursor-pointer transition-all active:scale-95 shrink-0"
                                title="View patient prescription document"
                              >
                                <Eye size={11} />
                                <span>View Rx</span>
                              </button>
                            </div>
                            <div className="text-[10px] text-emerald-800 flex items-center gap-2 font-medium">
                              <span>Patient: <strong>{rx.patient}</strong></span>
                              {rx.age && <span>• Age: <strong>{rx.age}</strong></span>}
                            </div>
                            {rx.doctorNote && (
                              <p className="text-[9.5px] text-emerald-700 line-clamp-1 italic">
                                "{rx.doctorNote}"
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    </td>

                    {/* Item Total (Vendor Net Payout) */}
                    <td className="px-4 py-4 align-top font-numbers text-xs">
                      {(() => {
                        const vendorItemTotal = o.items && o.items.length > 0
                          ? o.items.reduce((sum: number, it: any) => sum + ((Number(it.price) || 0) * (Number(it.quantity) || 1)), 0)
                          : (o.total || 0);
                        return (
                          <div>
                            <span className="font-black text-gray-900 text-sm">
                              ₹{vendorItemTotal.toLocaleString('en-IN')}
                            </span>
                            <span className="block text-[10px] text-gray-400 font-normal mt-0.5">
                              Item price only
                            </span>
                          </div>
                        );
                      })()}
                    </td>

                    {/* Status */}
                    <td className="px-4 py-4 align-top">
                      <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full capitalize ${
                        o.status === 'delivered' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                        o.status === 'cancelled' || o.status === 'refunded' ? 'bg-red-50 text-red-700 border border-red-200' :
                        o.status === 'ready_to_ship' || o.status === 'shipped' ? 'bg-purple-50 text-purple-700 border border-purple-200' :
                        o.status === 'packing' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                        'bg-blue-50 text-blue-700 border border-blue-200'
                      }`}>
                        {o.status?.replace('_', ' ')}
                      </span>
                    </td>

                    {/* Fulfillment Actions */}
                    <td className="px-4 py-4 align-top">
                      <div className="flex flex-col gap-2">
                        {/* ⚡ Quick Commerce Pipeline */}
                        {o.type === 'quick_commerce' ? (
                          <div className="flex flex-col gap-2">
                            {/* Handshake / Pickup Code & Handover */}
                            {o.delivery?.riderProfile?.user ? (
                              <div className="p-2.5 bg-emerald-50/90 border border-emerald-200 rounded-xl text-xs space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    {o.delivery.riderProfile.photoUrl || o.delivery.riderProfile.user.avatar ? (
                                      <img
                                        src={o.delivery.riderProfile.photoUrl || o.delivery.riderProfile.user.avatar}
                                        alt={o.delivery.riderProfile.user.name}
                                        className="w-8 h-8 rounded-full object-cover border border-emerald-300 shrink-0"
                                      />
                                    ) : (
                                      <div className="p-1.5 bg-emerald-500 text-white rounded-lg">
                                        <Bike size={13} />
                                      </div>
                                    )}
                                    <div>
                                      <div className="font-bold text-slate-900 flex items-center gap-1.5">
                                        <span>{o.delivery.riderProfile.user.name}</span>
                                        <span className="text-[10px] font-semibold text-emerald-800 bg-emerald-100 px-1.5 py-0.2 rounded capitalize">
                                          {o.delivery.riderProfile.vehicleType || 'Bike'}
                                        </span>
                                      </div>
                                      {o.delivery.riderProfile.user.phone && (
                                        <a
                                          href={`tel:${o.delivery.riderProfile.user.phone}`}
                                          className="text-[11px] text-emerald-700 font-mono font-semibold hover:underline flex items-center gap-1 mt-0.5"
                                        >
                                          <Phone size={10} />
                                          <span>{o.delivery.riderProfile.user.phone}</span>
                                        </a>
                                      )}
                                    </div>
                                  </div>
                                  {o.status === 'delivered' || o.delivery?.status === 'delivered' ? (
                                    <span className="px-2 py-1 bg-emerald-100 text-emerald-800 rounded-lg text-[10px] font-bold flex items-center gap-1 whitespace-nowrap">
                                      <CheckCircle2 size={11} className="text-emerald-600" />
                                      <span>Delivered</span>
                                    </span>
                                  ) : (
                                    <button
                                      onClick={() => setTrackingOrderId(o.id)}
                                      className="px-2 py-1 bg-white hover:bg-emerald-100/50 text-emerald-900 border border-emerald-300 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                    >
                                      <Zap size={10} className="fill-emerald-500 text-emerald-500" />
                                      <span>Track</span>
                                    </button>
                                  )}
                                </div>

                                {/* Pickup Code Box & Confirm Handover Button */}
                                {(!o.delivery.vendorHandoverAt && o.delivery.status !== 'picked_up' && o.delivery.status !== 'arrived_customer' && o.delivery.status !== 'delivered' && o.status !== 'delivered') ? (
                                  <div className="bg-white p-2 rounded-lg border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                    <div>
                                      <span className="text-[10px] font-bold text-gray-500 uppercase block">Store Pickup Code</span>
                                      <span className="font-mono font-black text-emerald-700 text-sm tracking-wider">
                                        PK-{o.orderNumber?.slice(-4) || '0000'}
                                      </span>
                                    </div>
                                    <button
                                      disabled={actionLoadingId === o.id}
                                      onClick={() => handleConfirmHandover(o.id)}
                                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold shadow-sm transition-all cursor-pointer whitespace-nowrap flex items-center gap-1 active:scale-95 disabled:opacity-50"
                                      title="Confirm rider verified the items and picked up the order"
                                    >
                                      {actionLoadingId === o.id ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />}
                                      <span>🤝 Confirm Handover</span>
                                    </button>
                                  </div>
                                ) : (o.delivery.vendorHandoverAt || o.delivery.status === 'picked_up' || o.delivery.status === 'arrived_customer') ? (
                                  <div className="text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2.5 py-1.5 rounded-lg border border-emerald-200 flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-1.5">
                                      <CheckCircle2 size={13} className="text-emerald-600" />
                                      <span>Handed Over to Rider</span>
                                    </div>
                                    <span className="text-[10px] bg-emerald-100 text-emerald-900 px-2 py-0.5 rounded-md font-mono font-bold">
                                      PK-{o.orderNumber?.slice(-4) || '0000'}
                                    </span>
                                  </div>
                                ) : null}
                              </div>
                            ) : (
                              /* Broadcast / Searching Nearby Riders */
                              <div className="space-y-1.5">
                                {(o.status === 'confirmed' || o.status === 'packing' || o.status === 'placed') && (
                                  <button
                                    disabled={actionLoadingId === o.id}
                                    onClick={() => handleBroadcastToRiders(o.id)}
                                    className="w-full px-2.5 py-1.5 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-slate-950 font-extrabold rounded-lg text-xs transition-all cursor-pointer whitespace-nowrap shadow-sm flex items-center justify-center gap-1 active:scale-95"
                                  >
                                    <Bike size={13} className="stroke-[2.5]" />
                                    <span>🚀 Broadcast to Riders</span>
                                  </button>
                                )}
                                {o.delivery?.status === 'broadcasted' && (
                                  <div className="flex items-center gap-1.5 text-[11px] text-amber-800 bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200">
                                    <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />
                                    <span>Searching nearby riders (within 10 km)…</span>
                                  </div>
                                )}
                              </div>
                            )}

                            {o.status === 'delivered' && (
                              <span className="text-[11px] text-emerald-600 font-bold flex items-center gap-1">
                                <CheckCircle2 size={12} /> Delivered via Customer OTP
                              </span>
                            )}
                          </div>
                        ) : (
                          /* 🇮🇳 Traditional E-Commerce / Courier Pipeline */
                          <div className="flex flex-col gap-1.5">
                            {o.status === 'placed' && (
                              <button
                                disabled={actionLoadingId === o.id}
                                onClick={() => updateStatus(o.id, 'confirmed')}
                                className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap"
                              >
                                Confirm Order
                              </button>
                            )}
                            {o.status === 'confirmed' && (
                              <button
                                disabled={actionLoadingId === o.id}
                                onClick={() => updateStatus(o.id, 'packing')}
                                className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap"
                              >
                                Start Packing
                              </button>
                            )}
                            {(o.status === 'confirmed' || o.status === 'packing' || o.status === 'ready_to_ship' || o.status === 'placed') && (
                              <button
                                disabled={actionLoadingId === o.id}
                                onClick={() => handleShipViaShiprocket(o.id)}
                                className="px-2.5 py-1.5 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white font-extrabold rounded-lg text-xs transition-all cursor-pointer whitespace-nowrap shadow-sm flex items-center gap-1 active:scale-95"
                                title="Generate Shiprocket AWB tracking number & shipping label"
                              >
                                <Truck size={13} />
                                <span>📦 Ship via Shiprocket</span>
                              </button>
                            )}
                            {o.parcelWeightGrams && (
                              <div className="text-[10px] text-gray-500 bg-gray-50 border border-gray-200 rounded-lg px-2 py-1">
                                Parcel: <strong>{(o.parcelWeightGrams / 1000).toFixed(2)} kg</strong> {o.parcelDimensions ? `(${o.parcelDimensions})` : ''}
                                {o.courierName && <span className="block text-indigo-700 font-semibold">{o.courierName} {o.estimatedDeliveryDays ? `• ${o.estimatedDeliveryDays}d ETA` : ''}</span>}
                              </div>
                            )}
                            <div className="flex flex-wrap items-center gap-1.5">
                              {o.shiprocketShipment?.awbCode && (
                                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-200 flex items-center gap-1">
                                  <Box size={10} />
                                  <span>AWB: {o.shiprocketShipment.awbCode}</span>
                                </span>
                              )}
                              {o.type === 'traditional' && (
                                <button
                                  type="button"
                                  disabled={actionLoadingId === o.id}
                                  onClick={async () => {
                                    setActionLoadingId(o.id);
                                    try {
                                      const res = await api.get<any>(`/api/vendor/orders/${o.id}/shipping-label`);
                                      if (res?.label) printShopIndiaShippingLabel(res.label);
                                    } catch (err: any) {
                                      alert(err?.message || 'Failed to load shipping label');
                                    } finally {
                                      setActionLoadingId(null);
                                    }
                                  }}
                                  className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 inline-flex items-center gap-1 cursor-pointer"
                                  title="Print compact 4×6 inch label (1/4 A4) with live vendor pickup address"
                                >
                                  <FileText size={10} />
                                  <span>Print 4×6 Label</span>
                                </button>
                              )}
                              {o.shiprocketShipment?.labelUrl && (
                                <a
                                  href={o.shiprocketShipment.labelUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 inline-flex items-center gap-1"
                                >
                                  <Download size={10} />
                                  <span>Shiprocket PDF</span>
                                </a>
                              )}
                            </div>
                            {o.status === 'packing' && (
                              <button
                                disabled={actionLoadingId === o.id}
                                onClick={() => updateStatus(o.id, 'ready_to_ship')}
                                className="px-2.5 py-1 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap"
                              >
                                Mark Ready to Ship
                              </button>
                            )}
                            {o.status === 'ready_to_ship' && (
                              <button
                                disabled={actionLoadingId === o.id}
                                onClick={() => updateStatus(o.id, 'shipped')}
                                className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap"
                              >
                                Dispatch / Ship
                              </button>
                            )}
                            {o.status === 'shipped' && (
                              <button
                                disabled={actionLoadingId === o.id}
                                onClick={() => updateStatus(o.id, 'delivered')}
                                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shadow-xs"
                              >
                                Mark Delivered
                              </button>
                            )}
                            {o.status === 'delivered' && (
                              <span className="text-[11px] text-emerald-600 font-bold flex items-center gap-1">
                                <CheckCircle2 size={12} /> Completed
                              </span>
                            )}
                          </div>
                        )}

                        {/* Store Cancellation Button (Available before delivery) */}
                        {o.status !== 'delivered' && o.status !== 'cancelled' && o.status !== 'refunded' && (
                          <button
                            onClick={() => {
                              setCancelReason('');
                              setCancelModalOrder(o);
                            }}
                            className="px-2 py-1 text-red-600 hover:text-red-700 hover:bg-red-50 border border-red-200 rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center justify-center gap-1 mt-1"
                            title="Cancel order before handover / dispatch"
                          >
                            <X size={12} />
                            <span>Cancel Order</span>
                          </button>
                        )}
                      </div>
                    </td>

                    {/* Delete Option (with sticky confirmation) */}
                    <td className="px-4 py-4 align-top text-center">
                      <button
                        onClick={() => {
                          setDeleteError(null);
                          setOrderToDelete(o);
                        }}
                        className="p-2 text-red-500 hover:text-red-700 hover:bg-red-50 rounded-xl transition-colors cursor-pointer border border-transparent hover:border-red-200 inline-flex items-center justify-center gap-1 text-xs font-bold"
                        title="Delete Order Permanently"
                      >
                        <Trash2 size={14} />
                        <span className="hidden sm:inline">Delete</span>
                      </button>
                    </td>

                    {/* Invoice */}
                    <td className="px-4 py-4 align-top text-center">
                      <button
                        onClick={() => generateAndPrintInvoice(o)}
                        className="px-2.5 py-1.5 bg-gray-100 hover:bg-[#0F2C59] text-gray-700 hover:text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer mx-auto whitespace-nowrap"
                        title="Download or Print GST Tax Invoice"
                      >
                        <FileText size={13} />
                        <span>Invoice</span>
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile & Tablet Order Fulfillment Cards (< lg) */}
      <div className="lg:hidden">
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="bg-white rounded-2xl p-4 border border-gray-100 shadow-sm space-y-3">
                <div className="h-6 skeleton-shimmer rounded-lg w-2/3" />
                <div className="h-14 skeleton-shimmer rounded-xl" />
                <div className="h-10 skeleton-shimmer rounded-xl" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm text-center py-14 px-4 text-gray-400 font-medium">
            No matching orders found.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {paginatedOrders.map(o => {
              const customer = o.customer || {};
              const customerName = customer.name || 'Customer';
              const customerPhone = customer.phone || o.deliveryPhone || '';
              const cleanPhone = customerPhone.replace(/\D/g, '');
              const waPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
              const waMessage = encodeURIComponent(`Hello ${customerName}, this is regarding your ShopIndia order #${o.orderNumber}.`);
              const rx = isPharmacyOrder(o) ? parseOrderPrescription(o.notes) : null;
              const vendorItemTotal = o.items && o.items.length > 0
                ? o.items.reduce((sum: number, it: any) => sum + ((Number(it.price) || 0) * (Number(it.quantity) || 1)), 0)
                : (o.total || 0);

              return (
                <div key={`m-order-${o.id}`} className="bg-white rounded-2xl border border-gray-100 shadow-premium p-3.5 sm:p-4 flex flex-col gap-3 min-w-0">
                  {/* Card Header: Token + Order # + Copy + Status */}
                  <div className="flex flex-col gap-1.5 pb-2.5 border-b border-gray-100">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                        <span className="px-1.5 py-0.5 bg-orange-100 text-orange-900 border border-orange-300 font-black rounded text-[10px] font-mono shadow-2xs shrink-0">
                          Token: #{(o.orderNumber || '').replace(/^OD-/, '').slice(-4)}
                        </span>
                        <span className="font-mono font-black text-gray-900 text-xs tracking-tight break-all">{o.orderNumber}</span>
                        <button
                          type="button"
                          onClick={() => copyOrderNumber(o.orderNumber)}
                          className="text-gray-400 hover:text-gray-700 transition-colors p-0.5 rounded cursor-pointer shrink-0"
                          title="Copy Order ID"
                        >
                          {copiedId === o.orderNumber ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                        </button>
                      </div>
                      <span className={`text-[10.5px] font-bold px-2.5 py-0.5 rounded-full capitalize shrink-0 ${
                        o.status === 'delivered' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                        o.status === 'cancelled' || o.status === 'refunded' ? 'bg-red-50 text-red-700 border border-red-200' :
                        o.status === 'ready_to_ship' || o.status === 'shipped' ? 'bg-purple-50 text-purple-700 border border-purple-200' :
                        o.status === 'packing' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                        'bg-blue-50 text-blue-700 border border-blue-200'
                      }`}>
                        {o.status?.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap text-[10.5px] text-gray-400">
                      <span>
                        {o.createdAt ? new Date(o.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Recent'}
                      </span>
                      <span className="inline-block px-1.5 py-0.5 bg-gray-100 text-gray-600 text-[10px] font-bold rounded capitalize">
                        {o.type?.replace('_', ' ') || 'Traditional'}
                      </span>
                      {rx && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-emerald-100 text-emerald-800 border border-emerald-300 text-[9.5px] font-black rounded">
                          <FileCheck size={10} className="text-emerald-700" />
                          <span>Rx</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Customer Info & 1-Tap Actions */}
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-gray-900 text-xs truncate">{customerName}</p>
                        {customerPhone ? (
                          <span className="font-mono text-[11px] text-gray-600 font-semibold">{customerPhone}</span>
                        ) : (
                          <span className="text-[11px] text-gray-400 italic">No phone on file</span>
                        )}
                      </div>
                      {customerPhone && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <a
                            href={`tel:${customerPhone}`}
                            title={`Call ${customerName}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 rounded-lg text-[11px] font-bold transition-all"
                          >
                            <Phone size={11} />
                            <span>Call</span>
                          </a>
                          <a
                            href={`https://wa.me/${waPhone}?text=${waMessage}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Chat on WhatsApp"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 rounded-lg text-[11px] font-bold transition-all"
                          >
                            <MessageSquare size={11} className="fill-emerald-600/30" />
                            <span>WhatsApp</span>
                          </a>
                        </div>
                      )}
                    </div>
                    {customer.email && (
                      <a
                        href={`mailto:${customer.email}?subject=Regarding Order ${o.orderNumber}`}
                        className="text-[10.5px] text-gray-400 hover:text-gray-700 flex items-center gap-1 truncate"
                        title={customer.email}
                      >
                        <Mail size={10} className="shrink-0" />
                        <span className="truncate">{customer.email}</span>
                      </a>
                    )}
                  </div>

                  {/* Product Items & Prescription */}
                  <div className="space-y-2 min-w-0">
                    {o.items && o.items.length > 0 ? (
                      o.items.map((item: any, idx: number) => {
                        const prod = item.product || {};
                        const prodId = item.productId || prod.id;
                        const prodImg = prod.images?.[0]?.url || item.image || '';
                        const prodTitle = item.name || prod.name || 'Product Item';
                        return (
                          <div key={`m-it-${idx}`} className="flex items-start gap-2.5 p-2 rounded-xl bg-gray-50/80 border border-gray-100 min-w-0">
                            {prodImg ? (
                              <img
                                src={prodImg}
                                alt={prodTitle}
                                className="w-10 h-10 object-contain rounded-lg bg-white border border-gray-200 p-0.5 shrink-0"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-lg bg-white border border-gray-200 flex items-center justify-center text-gray-400 shrink-0 font-bold text-[10px]">
                                ITEM
                              </div>
                            )}
                            <div className="flex-1 min-w-0">
                              <p className="font-bold text-gray-900 text-xs truncate" title={prodTitle}>
                                {prodTitle}
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-gray-500 font-numbers mt-0.5">
                                <span>Qty: <strong className="text-gray-800 font-bold">{item.quantity}</strong></span>
                                <span>•</span>
                                <span>₹{item.price} each</span>
                              </div>
                              {prodId && (
                                <a
                                  href={`/?productId=${prodId}#/detail`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[10.5px] font-bold text-emerald-600 hover:text-emerald-700 hover:underline mt-0.5"
                                >
                                  <span>View Product</span>
                                  <ExternalLink size={10} />
                                </a>
                              )}
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <span className="text-gray-400 italic text-[11px]">No items listed</span>
                    )}

                    {rx && (
                      <div className="p-2.5 bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-200 rounded-xl space-y-1.5 shadow-xs">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <div className="w-5 h-5 rounded-md bg-emerald-600 text-white flex items-center justify-center shrink-0">
                              <FileCheck size={12} />
                            </div>
                            <span className="text-[11px] font-extrabold text-emerald-950 truncate">
                              Doctor&apos;s Rx Attached
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setViewingPrescription({ ...rx, orderNumber: o.orderNumber })}
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-black rounded-lg shadow-xs flex items-center gap-1 cursor-pointer transition-all active:scale-95 shrink-0"
                          >
                            <Eye size={11} />
                            <span>View Rx</span>
                          </button>
                        </div>
                        <div className="text-[10.5px] text-emerald-800 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-medium">
                          <span>Patient: <strong>{rx.patient}</strong></span>
                          {rx.age && <span>• Age: <strong>{rx.age}</strong></span>}
                        </div>
                        {rx.doctorNote && (
                          <p className="text-[10px] text-emerald-700 line-clamp-2 italic">&quot;{rx.doctorNote}&quot;</p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Highlighted Net Payout Strip */}
                  <div className="bg-emerald-50/70 border border-emerald-100 rounded-xl px-3 py-2 flex items-center justify-between gap-2 font-numbers">
                    <span className="text-[11px] font-bold text-emerald-900">Item Total (Payout)</span>
                    <div className="text-right">
                      <span className="font-black text-emerald-800 text-sm">₹{vendorItemTotal.toLocaleString('en-IN')}</span>
                      <span className="block text-[9.5px] text-emerald-700/75 font-sans">Item price only</span>
                    </div>
                  </div>

                  {/* Full-Width Fulfillment Actions */}
                  <div className="flex flex-col gap-2">
                    {o.type === 'quick_commerce' ? (
                      <div className="flex flex-col gap-2">
                        {o.delivery?.riderProfile?.user ? (
                          <div className="p-2.5 bg-emerald-50/90 border border-emerald-200 rounded-xl text-xs space-y-2">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-2 min-w-0">
                                {o.delivery.riderProfile.photoUrl || o.delivery.riderProfile.user.avatar ? (
                                  <img
                                    src={o.delivery.riderProfile.photoUrl || o.delivery.riderProfile.user.avatar}
                                    alt={o.delivery.riderProfile.user.name}
                                    className="w-8 h-8 rounded-full object-cover border border-emerald-300 shrink-0"
                                  />
                                ) : (
                                  <div className="p-1.5 bg-emerald-500 text-white rounded-lg shrink-0">
                                    <Bike size={13} />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                                    <span className="truncate">{o.delivery.riderProfile.user.name}</span>
                                    <span className="text-[10px] font-semibold text-emerald-800 bg-emerald-100 px-1.5 py-0.2 rounded capitalize shrink-0">
                                      {o.delivery.riderProfile.vehicleType || 'Bike'}
                                    </span>
                                  </div>
                                  {o.delivery.riderProfile.user.phone && (
                                    <a
                                      href={`tel:${o.delivery.riderProfile.user.phone}`}
                                      className="text-[11px] text-emerald-700 font-mono font-semibold hover:underline flex items-center gap-1 mt-0.5"
                                    >
                                      <Phone size={10} />
                                      <span>{o.delivery.riderProfile.user.phone}</span>
                                    </a>
                                  )}
                                </div>
                              </div>
                              {o.status === 'delivered' || o.delivery?.status === 'delivered' ? (
                                <span className="px-2 py-1 bg-emerald-100 text-emerald-800 rounded-lg text-[10px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0">
                                  <CheckCircle2 size={11} className="text-emerald-600" />
                                  <span>Delivered</span>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setTrackingOrderId(o.id)}
                                  className="px-2.5 py-1 bg-white hover:bg-emerald-100/50 text-emerald-900 border border-emerald-300 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  <Zap size={10} className="fill-emerald-500 text-emerald-500" />
                                  <span>Track</span>
                                </button>
                              )}
                            </div>

                            {(!o.delivery.vendorHandoverAt && o.delivery.status !== 'picked_up' && o.delivery.status !== 'arrived_customer' && o.delivery.status !== 'delivered' && o.status !== 'delivered') ? (
                              <div className="bg-white p-2.5 rounded-lg border border-emerald-200 flex flex-col gap-2">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[10px] font-bold text-gray-500 uppercase">Store Pickup Code</span>
                                  <span className="font-mono font-black text-emerald-700 text-sm tracking-wider">
                                    PK-{o.orderNumber?.slice(-4) || '0000'}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  disabled={actionLoadingId === o.id}
                                  onClick={() => handleConfirmHandover(o.id)}
                                  className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold shadow-sm transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 disabled:opacity-50"
                                >
                                  {actionLoadingId === o.id ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
                                  <span>🤝 Confirm Handover</span>
                                </button>
                              </div>
                            ) : (o.delivery.vendorHandoverAt || o.delivery.status === 'picked_up' || o.delivery.status === 'arrived_customer') ? (
                              <div className="text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2.5 py-1.5 rounded-lg border border-emerald-200 flex items-center justify-between gap-2 flex-wrap">
                                <div className="flex items-center gap-1.5">
                                  <CheckCircle2 size={13} className="text-emerald-600" />
                                  <span>Handed Over to Rider</span>
                                </div>
                                <span className="text-[10px] bg-emerald-100 text-emerald-900 px-2 py-0.5 rounded-md font-mono font-bold">
                                  PK-{o.orderNumber?.slice(-4) || '0000'}
                                </span>
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            {(o.status === 'confirmed' || o.status === 'packing' || o.status === 'placed') && (
                              <button
                                type="button"
                                disabled={actionLoadingId === o.id}
                                onClick={() => handleBroadcastToRiders(o.id)}
                                className="w-full py-2.5 px-3 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-slate-950 font-extrabold rounded-xl text-xs transition-all cursor-pointer shadow-sm flex items-center justify-center gap-1.5 active:scale-95"
                              >
                                <Bike size={14} className="stroke-[2.5]" />
                                <span>🚀 Broadcast to Riders</span>
                              </button>
                            )}
                            {o.delivery?.status === 'broadcasted' && (
                              <div className="flex items-center gap-1.5 text-[11px] text-amber-800 bg-amber-50 px-2.5 py-1.5 rounded-lg border border-amber-200">
                                <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping shrink-0" />
                                <span>Searching nearby riders (within 10 km)…</span>
                              </div>
                            )}
                          </div>
                        )}
                        {o.status === 'delivered' && (
                          <span className="text-[11px] text-emerald-600 font-bold flex items-center gap-1">
                            <CheckCircle2 size={12} /> Delivered via Customer OTP
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {o.status === 'placed' && (
                          <button
                            type="button"
                            disabled={actionLoadingId === o.id}
                            onClick={() => updateStatus(o.id, 'confirmed')}
                            className="w-full py-2 px-3 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold transition-all cursor-pointer"
                          >
                            Confirm Order
                          </button>
                        )}
                        {o.status === 'confirmed' && (
                          <button
                            type="button"
                            disabled={actionLoadingId === o.id}
                            onClick={() => updateStatus(o.id, 'packing')}
                            className="w-full py-2 px-3 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 rounded-xl text-xs font-bold transition-all cursor-pointer"
                          >
                            Start Packing
                          </button>
                        )}
                        {(o.status === 'confirmed' || o.status === 'packing' || o.status === 'ready_to_ship' || o.status === 'placed') && (
                          <button
                            type="button"
                            disabled={actionLoadingId === o.id}
                            onClick={() => handleShipViaShiprocket(o.id)}
                            className="w-full py-2.5 px-3 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white font-extrabold rounded-xl text-xs transition-all cursor-pointer shadow-sm flex items-center justify-center gap-1.5 active:scale-95"
                          >
                            <Truck size={14} />
                            <span>📦 Ship via Shiprocket</span>
                          </button>
                        )}
                        {o.parcelWeightGrams && (
                          <div className="text-[10.5px] text-gray-500 bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5">
                            Parcel: <strong>{(o.parcelWeightGrams / 1000).toFixed(2)} kg</strong> {o.parcelDimensions ? `(${o.parcelDimensions})` : ''}
                            {o.courierName && <span className="block text-indigo-700 font-semibold">{o.courierName} {o.estimatedDeliveryDays ? `• ${o.estimatedDeliveryDays}d ETA` : ''}</span>}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {o.shiprocketShipment?.awbCode && (
                            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-200 flex items-center gap-1">
                              <Box size={10} />
                              <span>AWB: {o.shiprocketShipment.awbCode}</span>
                            </span>
                          )}
                          {o.type === 'traditional' && (
                            <button
                              type="button"
                              disabled={actionLoadingId === o.id}
                              onClick={async () => {
                                setActionLoadingId(o.id);
                                try {
                                  const res = await api.get<any>(`/api/vendor/orders/${o.id}/shipping-label`);
                                  if (res?.label) printShopIndiaShippingLabel(res.label);
                                } catch (err: any) {
                                  alert(err?.message || 'Failed to load shipping label');
                                } finally {
                                  setActionLoadingId(null);
                                }
                              }}
                              className="text-[10.5px] font-bold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <FileText size={11} />
                              <span>Print 4×6 Label</span>
                            </button>
                          )}
                          {o.shiprocketShipment?.labelUrl && (
                            <a
                              href={o.shiprocketShipment.labelUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[10.5px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 inline-flex items-center gap-1"
                            >
                              <Download size={11} />
                              <span>Shiprocket PDF</span>
                            </a>
                          )}
                        </div>
                        {o.status === 'packing' && (
                          <button
                            type="button"
                            disabled={actionLoadingId === o.id}
                            onClick={() => updateStatus(o.id, 'ready_to_ship')}
                            className="w-full py-2 px-3 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 rounded-xl text-xs font-bold transition-all cursor-pointer"
                          >
                            Mark Ready to Ship
                          </button>
                        )}
                        {o.status === 'ready_to_ship' && (
                          <button
                            type="button"
                            disabled={actionLoadingId === o.id}
                            onClick={() => updateStatus(o.id, 'shipped')}
                            className="w-full py-2 px-3 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold transition-all cursor-pointer"
                          >
                            Dispatch / Ship
                          </button>
                        )}
                        {o.status === 'shipped' && (
                          <button
                            type="button"
                            disabled={actionLoadingId === o.id}
                            onClick={() => updateStatus(o.id, 'delivered')}
                            className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all cursor-pointer shadow-xs"
                          >
                            Mark Delivered
                          </button>
                        )}
                        {o.status === 'delivered' && (
                          <span className="text-[11px] text-emerald-600 font-bold flex items-center gap-1">
                            <CheckCircle2 size={12} /> Completed
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Secondary Actions Footer: Invoice | Cancel | Delete */}
                  <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-gray-100 mt-auto">
                    <button
                      type="button"
                      onClick={() => generateAndPrintInvoice(o)}
                      className="flex-1 min-w-[90px] min-h-[36px] px-2.5 py-1.5 bg-gray-100 hover:bg-[#0F2C59] text-gray-700 hover:text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <FileText size={13} />
                      <span>Invoice</span>
                    </button>
                    {o.status !== 'delivered' && o.status !== 'cancelled' && o.status !== 'refunded' && (
                      <button
                        type="button"
                        onClick={() => {
                          setCancelReason('');
                          setCancelModalOrder(o);
                        }}
                        className="flex-1 min-w-[90px] min-h-[36px] px-2.5 py-1.5 text-red-600 hover:text-red-700 hover:bg-red-50 border border-red-200 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1"
                      >
                        <X size={13} />
                        <span>Cancel</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteError(null);
                        setOrderToDelete(o);
                      }}
                      className="min-h-[36px] px-3 py-1.5 text-red-500 hover:text-red-700 bg-red-50/70 hover:bg-red-100 border border-red-100 rounded-xl transition-colors cursor-pointer inline-flex items-center justify-center gap-1 text-xs font-bold"
                      title="Delete Order Permanently"
                    >
                      <Trash2 size={14} />
                      <span className="sr-only sm:not-sr-only">Delete</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <PaginationBar
        currentPage={safePage}
        totalItems={filtered.length}
        pageSize={PAGE_SIZE}
        onPageChange={(pg) => {
          setCurrentPage(pg);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        itemLabel="orders"
      />

      {/* STICKY DELETE CONFIRMATION MODAL */}
      {orderToDelete && (
        <div
          className="fixed inset-0 bg-black/75 backdrop-blur-md z-50 flex items-center justify-center p-2.5 sm:p-4 animate-in fade-in duration-200"
          // Crucial: Backdrop click does NOTHING so the confirmation message STICKS to screen until user explicitly cancels or confirms!
          onClick={(e) => e.stopPropagation()}
        >
          <div className="bg-white rounded-2xl sm:rounded-3xl w-full max-w-lg max-h-[92dvh] overflow-y-auto shadow-2xl border border-red-100 animate-in zoom-in-95 duration-200">
            {/* Warning Header Banner */}
            <div className="bg-gradient-to-r from-red-600 to-rose-700 px-4 sm:px-6 py-4 sm:py-5 text-white flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center shrink-0 border border-white/30">
                <AlertTriangle className="w-5 h-5 text-white" />
              </div>
              <div>
                <h3 className="text-base font-black font-heading">Delete Order Permanently?</h3>
                <p className="text-xs text-white/80">Action required — this dialog stays until you confirm or cancel</p>
              </div>
            </div>

            {/* Body */}
            <div className="p-6 space-y-4">
              {deleteError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 font-semibold flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-500 shrink-0" />
                  <span>{deleteError}</span>
                </div>
              )}

              <p className="text-xs text-slate-600 leading-relaxed font-medium">
                Are you sure you want to permanently delete order <strong className="text-gray-900 font-bold font-mono">#{orderToDelete.orderNumber}</strong>?
              </p>

              {/* Scope Notice */}
              <div className="bg-amber-50/80 border border-amber-200/80 rounded-2xl p-4 text-xs text-amber-900 space-y-1.5">
                <p className="font-bold flex items-center gap-1.5 text-amber-950">
                  <AlertTriangle size={13} className="text-amber-600" />
                  Permanent Platform Deletion Impact:
                </p>
                <ul className="list-disc pl-4 space-y-1 text-[11px] text-amber-800">
                  <li>Deleted from <strong>Customer Account</strong> orders list</li>
                  <li>Removed from <strong>Vendor Wallet &amp; Payouts</strong> ledger</li>
                  <li>Excluded from <strong>Sales Analytics &amp; Revenue</strong> metrics</li>
                  <li>Removed from <strong>Admin Platform Monitoring</strong></li>
                </ul>
              </div>

              {/* Order Summary Snapshot */}
              <div className="bg-gray-50 rounded-2xl p-4 border border-gray-100 text-xs space-y-2">
                <div className="flex justify-between">
                  <span className="text-gray-500">Order ID:</span>
                  <span className="font-mono font-bold text-gray-900">#{orderToDelete.orderNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Customer:</span>
                  <span className="font-bold text-gray-900">{orderToDelete.customer?.name || 'Walk-in Customer'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Items:</span>
                  <span className="font-medium text-gray-800">{orderToDelete.items?.length || 1} product(s)</span>
                </div>
                <div className="flex justify-between border-t border-gray-200/60 pt-2 font-bold">
                  <span className="text-gray-700">Total Value:</span>
                  <span className="font-numbers text-gray-900">₹{orderToDelete.total?.toLocaleString('en-IN')}</span>
                </div>
              </div>

              {/* Actions: Cancel vs OK (Delete) */}
              <div className="grid grid-cols-2 gap-3 pt-2">
                <button
                  type="button"
                  disabled={deleteLoading}
                  onClick={() => setOrderToDelete(null)}
                  className="w-full py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs rounded-xl transition-all cursor-pointer"
                >
                  Cancel (Keep Order)
                </button>
                <button
                  type="button"
                  disabled={deleteLoading}
                  onClick={handleDeleteConfirm}
                  className="w-full py-3 bg-red-600 hover:bg-red-700 text-white font-bold text-xs rounded-xl shadow-lg shadow-red-500/25 flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60"
                >
                  {deleteLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Deleting…</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-4 h-4" />
                      <span>OK, Delete Order</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STICKY CANCEL ORDER MODAL */}
      {cancelModalOrder && (
        <div
          className="fixed inset-0 bg-black/75 backdrop-blur-md z-50 flex items-center justify-center p-2.5 sm:p-4 animate-in fade-in duration-200"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="bg-white rounded-2xl sm:rounded-3xl w-full max-w-lg max-h-[92dvh] overflow-y-auto shadow-2xl border border-red-100 animate-in zoom-in-95 duration-200">
            {/* Header */}
            <div className="bg-gradient-to-r from-red-600 to-rose-700 px-4 sm:px-6 py-4 sm:py-5 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center shrink-0 border border-white/30">
                  <X className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className="text-base font-black font-heading">Cancel Order #{cancelModalOrder.orderNumber}</h3>
                  <p className="text-xs text-white/80">Mandatory cancellation reason required</p>
                </div>
              </div>
              <button
                onClick={() => setCancelModalOrder(null)}
                className="text-white/80 hover:text-white p-1 rounded-lg"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 space-y-4">
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-900 space-y-1">
                <p className="font-bold flex items-center gap-1.5 text-amber-950">
                  <AlertTriangle size={13} className="text-amber-600" />
                  Store Cancellation Notice:
                </p>
                <p className="text-[11px] text-amber-800">
                  Cancelling will immediately restock inventory, notify the customer that prepaid funds will be refunded in 3–5 working days, and cancel any active rider dispatch.
                </p>
              </div>

              {/* Quick Preset Buttons */}
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                  Select common reason or type below:
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2.5">
                  {[
                    'Item out of stock / damaged',
                    'Store closed temporarily',
                    'Item specification mismatch',
                    'Customer requested cancellation',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCancelReason(preset)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all border cursor-pointer ${
                        cancelReason === preset
                          ? 'bg-red-50 text-red-700 border-red-300'
                          : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <textarea
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Enter detailed reason for cancellation (mandatory)..."
                  rows={3}
                  className="w-full p-3 border border-gray-300 rounded-xl text-xs focus:ring-2 focus:ring-red-500/20 focus:border-red-500 outline-none"
                />
              </div>

              {/* Action Buttons */}
              <div className="grid grid-cols-2 gap-3 pt-2">
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={() => setCancelModalOrder(null)}
                  className="w-full py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs rounded-xl transition-all cursor-pointer"
                >
                  Back (Keep Order)
                </button>
                <button
                  type="button"
                  disabled={isCancelling || !cancelReason.trim()}
                  onClick={handleExecuteCancel}
                  className="w-full py-3 bg-red-600 hover:bg-red-700 text-white font-bold text-xs rounded-xl shadow-lg shadow-red-500/25 flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
                >
                  {isCancelling ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Cancelling…</span>
                    </>
                  ) : (
                    <>
                      <X className="w-4 h-4" />
                      <span>Confirm Cancellation</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DOCTOR'S PRESCRIPTION REVIEW MODAL */}
      {viewingPrescription && (
        <div
          className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-3 sm:p-5 animate-in fade-in duration-200"
          onClick={() => setViewingPrescription(null)}
        >
          <div
            className="bg-white rounded-2xl sm:rounded-3xl w-full max-w-2xl max-h-[92dvh] shadow-2xl border border-emerald-100 overflow-hidden flex flex-col animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 px-4 sm:px-6 py-3.5 sm:py-4 text-white flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center shrink-0 border border-white/30">
                  <Stethoscope className="w-5 h-5 text-white" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-black font-heading flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <span>Doctor's Prescription Review</span>
                    <span className="text-[10px] bg-white/25 px-2 py-0.5 rounded-full font-mono uppercase">
                      #{viewingPrescription.orderNumber || 'ORDER'}
                    </span>
                  </h3>
                  <p className="text-xs text-white/80">
                    Verify doctor authorization &amp; dosage before dispensing pharmacy medicines
                  </p>
                </div>
              </div>
              <button
                onClick={() => setViewingPrescription(null)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 sm:p-6 overflow-y-auto space-y-4">
              {/* Patient & Prescription Details Card */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-2xl text-xs">
                <div>
                  <span className="text-[10px] uppercase font-bold text-emerald-800/80 block">Patient Name</span>
                  <span className="font-extrabold text-slate-900 text-sm">{viewingPrescription.patient || 'Customer'}</span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-emerald-800/80 block">Age</span>
                  <span className="font-extrabold text-slate-900 text-sm">{viewingPrescription.age ? `${viewingPrescription.age} Years` : 'Not Specified'}</span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-emerald-800/80 block">Dispense Status</span>
                  <span className="inline-flex items-center gap-1 font-bold text-emerald-700 text-xs mt-0.5">
                    <CheckCircle2 size={12} />
                    Verified Customer Rx
                  </span>
                </div>
                {viewingPrescription.doctorNote && (
                  <div className="sm:col-span-3 pt-2 border-t border-emerald-200/60">
                    <span className="text-[10px] uppercase font-bold text-emerald-800/80 block">Doctor / Customer Note</span>
                    <p className="text-xs text-slate-800 font-medium italic mt-0.5">
                      "{viewingPrescription.doctorNote}"
                    </p>
                  </div>
                )}
              </div>

              {/* Prescription Document Preview */}
              <div className="border border-gray-200 rounded-2xl bg-gray-50/80 p-2 sm:p-4 flex flex-col items-center justify-center min-h-[300px] overflow-hidden">
                {viewingPrescription.url?.toLowerCase().endsWith('.pdf') ? (
                  <div className="w-full h-[400px] flex flex-col items-center justify-center bg-white rounded-xl border border-gray-200 p-4">
                    <FileText size={48} className="text-red-500 mb-2" />
                    <span className="font-bold text-sm text-gray-900 mb-1">Prescription Document (PDF)</span>
                    <span className="text-xs text-gray-500 mb-4 max-w-sm text-center">
                      This doctor's prescription is uploaded in PDF format.
                    </span>
                    <a
                      href={viewingPrescription.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all"
                    >
                      <Download size={14} />
                      <span>Open / Download PDF in New Tab</span>
                    </a>
                  </div>
                ) : (
                  <div className="w-full flex flex-col items-center">
                    <div className="max-h-[480px] w-full flex items-center justify-center bg-white rounded-xl border border-gray-200 p-2 overflow-auto shadow-inner">
                      <img
                        src={viewingPrescription.url}
                        alt="Doctor's Prescription"
                        className="max-h-[460px] max-w-full object-contain rounded-lg"
                        onError={(e: any) => {
                          e.target.style.display = 'none';
                          const fallback = e.target.parentElement?.querySelector('.rx-fallback');
                          if (fallback) fallback.classList.remove('hidden');
                        }}
                      />
                      <div className="rx-fallback hidden flex-col items-center p-6 text-center">
                        <AlertTriangle size={32} className="text-amber-500 mb-2" />
                        <span className="text-xs text-gray-700 font-medium">Unable to preview image directly</span>
                        <a
                          href={viewingPrescription.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-2 text-xs font-bold text-emerald-600 underline"
                        >
                          Click to open link directly
                        </a>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-4 sm:px-6 py-3.5 bg-gray-50 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
              <a
                href={viewingPrescription.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-gray-100 text-gray-700 border border-gray-200 rounded-xl text-xs font-bold transition-all shadow-2xs"
              >
                <Download size={13} />
                <span>Open Original File</span>
                <ExternalLink size={11} className="text-gray-400" />
              </a>
              <button
                onClick={() => setViewingPrescription(null)}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer"
              >
                Close Viewer
              </button>
            </div>
          </div>
        </div>
      )}

      {trackingOrderId && (
        <LiveOrderTrackingModal
          orderId={trackingOrderId}
          onClose={() => setTrackingOrderId(null)}
          onOrderDelivered={() => {
            load();
          }}
          viewerRole="vendor"
        />
      )}
    </div>
  );
};
