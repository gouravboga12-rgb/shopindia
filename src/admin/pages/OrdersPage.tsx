import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useSocketEvent } from '../../lib/socket';
import { useAdminConfirm } from '../context/AdminConfirmContext';
import { Search, RefreshCw, Eye, Download, Calendar, Trash2 } from 'lucide-react';
import { OrderDetailsModal } from '../components/OrderDetailsModal';
import { generateAndPrintInvoice } from '../../utils/invoiceGenerator';
import { PaginationBar } from '../../components/common/PaginationBar';

export const OrdersPage: React.FC = () => {
  const { confirmAction } = useAdminConfirm();
  const [orders, setOrders] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dateRange, setDateRange] = useState<'all' | 'today' | 'yesterday' | '7d' | '30d' | 'custom'>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState<any | null>(null);
  const [refundModal, setRefundModal] = useState<any | null>(null);
  const [refundAmount, setRefundAmount] = useState<number>(0);
  const [refundReason, setRefundReason] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [deleteModal, setDeleteModal] = useState<any | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  const load = () => {
    setLoading(true);
    api.get<{ orders: any[] }>('/api/admin/orders?limit=500')
      .then(d => setOrders(d.orders || []))
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  // Real-time updates on incoming orders, status changes, and deletions
  useSocketEvent('order:created', () => {
    load();
  });

  useSocketEvent('order:status_changed', () => {
    load();
  });

  useSocketEvent('order:deleted', (data: any) => {
    if (data?.orderId) {
      setOrders(prev => prev.filter(o => o.id !== data.orderId && o._id !== data.orderId));
    } else {
      load();
    }
  });

  const handleStatusChange = async (orderId: string, newStatus: string) => {
    const targetOrder = orders.find((o) => o.id === orderId || o._id === orderId);
    const ok = await confirmAction({
      title: 'Update Order Status',
      message: `Change status for order ${targetOrder?.orderNumber ? `#${targetOrder.orderNumber}` : ''} to "${newStatus.replace(/_/g, ' ')}"?`,
      confirmText: 'OK, Update Status',
      tone: 'primary',
      details: targetOrder
        ? [
            { label: 'Order', value: targetOrder.orderNumber || orderId },
            { label: 'Current Status', value: String(targetOrder.status || '').replace(/_/g, ' ').toUpperCase() },
            { label: 'New Status', value: newStatus.replace(/_/g, ' ').toUpperCase() },
          ]
        : undefined,
    });
    if (!ok) return;
    setUpdatingId(orderId);
    try {
      await api.patch(`/api/admin/orders/${orderId}/status`, { status: newStatus });
      setOrders(prev => prev.map(o => (o.id === orderId || o._id === orderId) ? { ...o, status: newStatus } : o));
      if (selectedOrder && (selectedOrder.id === orderId || selectedOrder._id === orderId)) {
        setSelectedOrder((prev: any) => ({ ...prev, status: newStatus }));
      }
    } catch (err: any) {
      alert(err.message || 'Failed to update order status');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDeleteOrder = async () => {
    if (!deleteModal) return;
    setDeleting(true);
    const targetId = deleteModal.id || deleteModal._id;
    try {
      await api.delete(`/api/admin/orders/${targetId}`);
      setOrders(prev => prev.filter(o => o.id !== targetId && o._id !== targetId));
      setDeleteModal(null);
    } catch (err: any) {
      alert(err.message || 'Failed to delete order.');
    } finally {
      setDeleting(false);
    }
  };

  const processRefund = async () => {
    if (!refundModal) return;
    try {
      await api.post(`/api/admin/orders/${refundModal._id || refundModal.id}/refund`, { refundAmount, refundReason });
      load();
      setRefundModal(null);
    } catch (err: any) {
      alert(err.message);
    }
  };

  const filtered = orders.filter(o => {
    const matchesQuery = !q ||
      o.orderNumber?.toLowerCase().includes(q.toLowerCase()) ||
      o.masterOrderNumber?.toLowerCase().includes(q.toLowerCase()) ||
      o.id?.toLowerCase().includes(q.toLowerCase()) ||
      o.customer?.name?.toLowerCase().includes(q.toLowerCase()) ||
      o.customerId?.name?.toLowerCase().includes(q.toLowerCase()) ||
      o.vendor?.businessName?.toLowerCase().includes(q.toLowerCase()) ||
      o.items?.some((item: any) => item.name?.toLowerCase().includes(q.toLowerCase()) || item.product?.vendor?.businessName?.toLowerCase().includes(q.toLowerCase()));

    const matchesStatus = statusFilter === 'all' || o.status === statusFilter;

    let matchesDate = true;
    if (dateRange !== 'all') {
      const orderDate = new Date(o.createdAt || o.date);
      const now = new Date();
      if (dateRange === 'today') {
        const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        matchesDate = orderDate >= start;
      } else if (dateRange === 'yesterday') {
        const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
        const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        matchesDate = orderDate >= start && orderDate < end;
      } else if (dateRange === '7d') {
        const start = new Date(now.getTime() - 7 * 86400000);
        matchesDate = orderDate >= start;
      } else if (dateRange === '30d') {
        const start = new Date(now.getTime() - 30 * 86400000);
        matchesDate = orderDate >= start;
      } else if (dateRange === 'custom') {
        if (startDate) {
          matchesDate = matchesDate && orderDate >= new Date(startDate);
        }
        if (endDate) {
          const end = new Date(endDate);
          end.setHours(23, 59, 59, 999);
          matchesDate = matchesDate && orderDate <= end;
        }
      }
    }

    return matchesQuery && matchesStatus && matchesDate;
  });

  const PAGE_SIZE = 15;
  const [currentPage, setCurrentPage] = useState(1);
  useEffect(() => {
    setCurrentPage(1);
  }, [q, statusFilter, dateRange, startDate, endDate]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedOrders = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <div className="space-y-6">
      {/* Title & Stats */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-gray-900 font-heading">Order Management &amp; Monitoring</h1>
          <p className="text-xs text-gray-500">Track live orders, update statuses, view customer details, and process refunds</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={load}
            className="px-3.5 py-2 bg-white border border-gray-200 text-gray-700 rounded-xl text-xs font-bold hover:bg-gray-50 flex items-center gap-2 shadow-sm transition-all"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Filter Tabs & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          {[
            { id: 'all', label: 'All Orders' },
            { id: 'placed', label: 'Placed' },
            { id: 'confirmed', label: 'Confirmed' },
            { id: 'processing', label: 'Processing' },
            { id: 'shipped', label: 'Shipped' },
            { id: 'delivered', label: 'Delivered' },
            { id: 'cancelled', label: 'Cancelled' },
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                statusFilter === tab.id
                  ? 'bg-[#0F2C59] text-white shadow-sm'
                  : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Search order #, customer, item..."
            className="w-full pl-9 pr-4 py-2 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#0F2C59]/20 bg-white"
          />
        </div>
      </div>

      {/* Date-Wise Filter Toolbar */}
      <div className="bg-white p-3 rounded-2xl border border-gray-100 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-bold text-gray-500 flex items-center gap-1 mr-1">
            <Calendar className="w-3.5 h-3.5 text-indigo-600" />
            <span>Date Range:</span>
          </span>
          {[
            { id: 'all', label: 'All Time' },
            { id: 'today', label: 'Today' },
            { id: 'yesterday', label: 'Yesterday' },
            { id: '7d', label: '7 Days' },
            { id: '30d', label: '30 Days' },
            { id: 'custom', label: 'Custom' },
          ].map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setDateRange(d.id as any)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                dateRange === d.id
                  ? 'bg-indigo-600 text-white font-bold shadow-xs'
                  : 'bg-gray-50 text-gray-600 hover:bg-gray-100 border border-gray-200'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>

        {dateRange === 'custom' && (
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-2.5 py-1 border border-gray-200 rounded-lg text-xs bg-gray-50 font-medium"
            />
            <span className="text-xs text-gray-400 font-bold">to</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-2.5 py-1 border border-gray-200 rounded-lg text-xs bg-gray-50 font-medium"
            />
          </div>
        )}
      </div>

      {/* Orders Table */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-premium overflow-hidden">
        <div className="overflow-x-auto w-full">
          <table className="min-w-[1150px] w-full text-xs text-left">
            <thead className="bg-gray-50/80 border-b border-gray-100 text-gray-500 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="px-5 py-3.5 font-bold min-w-[200px]">Order ID</th>
                <th className="px-5 py-3.5 font-bold min-w-[190px]">Customer</th>
                <th className="px-5 py-3.5 font-bold min-w-[190px]">Vendor</th>
                <th className="px-5 py-3.5 font-bold min-w-[120px]">Type</th>
                <th className="px-5 py-3.5 font-bold min-w-[110px]">Total</th>
                <th className="px-5 py-3.5 font-bold min-w-[150px]">Status</th>
                <th className="px-5 py-3.5 font-bold min-w-[110px]">Date</th>
                <th className="px-5 py-3.5 font-bold min-w-[180px] text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {loading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i}><td colSpan={8} className="px-5 py-5"><div className="h-4 skeleton-shimmer rounded" /></td></tr>
                ))
              ) : filtered.length === 0 ? (
                <tr><td colSpan={8} className="text-center py-14 text-gray-400 font-medium">No orders found matching filters.</td></tr>
              ) : (
                paginatedOrders.map(o => {
                  const customer = o.customer || o.customerId;
                  const vendor = o.vendor || o.items?.[0]?.product?.vendor;
                  const orderId = o.id || o._id;
                  const itemsCount = o.items?.length || 1;
                  const firstItemName = o.items?.[0]?.name || o.items?.[0]?.title;

                  return (
                    <tr key={orderId} className="hover:bg-gray-50/50 transition-colors">
                      {/* Order ID Column */}
                      <td className="px-5 py-4 min-w-[200px]">
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono font-black text-gray-900 text-xs tracking-tight whitespace-nowrap">{o.orderNumber}</span>
                            {o.masterOrderNumber && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                                Master: {o.masterOrderNumber}
                              </span>
                            )}
                          </div>
                          {firstItemName && (
                            <span className="text-[11px] text-gray-400 truncate max-w-[220px]" title={firstItemName}>
                              {firstItemName} {itemsCount > 1 ? `+${itemsCount - 1} more` : ''}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Customer */}
                      <td className="px-5 py-4 min-w-[190px]">
                        <p className="font-bold text-gray-900">{customer?.name || 'Customer'}</p>
                        <p className="text-[11px] text-gray-400">{customer?.email}</p>
                        {customer?.phone && <p className="text-[10px] text-gray-400 font-mono">{customer?.phone}</p>}
                      </td>

                      {/* Vendor */}
                      <td className="px-5 py-4 min-w-[190px]">
                        {vendor?.businessName ? (
                          <div className="flex flex-col">
                            <span className="font-bold text-gray-900 text-xs">{vendor.businessName}</span>
                            {vendor.phone && (
                              <span className="text-[11px] text-gray-500 font-mono">{vendor.phone}</span>
                            )}
                            {vendor.email && (
                              <span className="text-[10px] text-gray-400 truncate max-w-[160px]">{vendor.email}</span>
                            )}
                          </div>
                        ) : (
                          <span className="text-gray-400 italic text-[11px] px-2 py-0.5 rounded bg-gray-50 border border-gray-100">
                            ShopIndia Direct
                          </span>
                        )}
                      </td>

                      {/* Type */}
                      <td className="px-5 py-4 min-w-[120px]">
                        <span className="capitalize text-[11px] font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700 whitespace-nowrap">
                          {o.type?.replace('_', ' ')}
                        </span>
                      </td>

                      {/* Total */}
                      <td className="px-5 py-4 min-w-[140px] font-numbers font-bold text-gray-900 text-xs whitespace-nowrap">
                        <div>₹{o.total?.toLocaleString('en-IN')}</div>
                        {(() => {
                          const actualDel = Number(o.actualDeliveryCost || 0) || (o.type === 'quick_commerce' ? Number(o.delivery?.deliveryFee || 0) : 0);
                          const subsidy = Number(o.deliverySubsidy || 0) || (Number(o.shippingFee || 0) === 0 ? actualDel : 0);
                          if (subsidy > 0 && o.type !== 'hvac_service' && o.status !== 'cancelled' && o.status !== 'refunded') {
                            return (
                              <span className="inline-block mt-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
                                FREE DEL · Subsidy ₹{subsidy.toLocaleString('en-IN')}
                              </span>
                            );
                          }
                          return null;
                        })()}
                      </td>

                      {/* Status with Inline Dropdown */}
                      <td className="px-5 py-4 min-w-[150px]">
                        <div className="flex items-center gap-1.5">
                          <select
                            disabled={updatingId === orderId}
                            value={o.status}
                            onChange={(e) => handleStatusChange(orderId, e.target.value)}
                            className={`text-xs font-bold px-2.5 py-1 rounded-xl border focus:outline-none cursor-pointer transition-all ${
                              o.status === 'delivered' ? 'bg-emerald-50 border-emerald-200 text-emerald-700' :
                              o.status === 'cancelled' || o.status === 'refunded' ? 'bg-red-50 border-red-200 text-red-700' :
                              'bg-amber-50 border-amber-200 text-amber-700'
                            }`}
                          >
                            <option value="placed">Placed</option>
                            <option value="confirmed">Confirmed</option>
                            <option value="processing">Processing</option>
                            <option value="shipped">Shipped</option>
                            <option value="out_for_delivery">Out for Delivery</option>
                            <option value="delivered">Delivered</option>
                            <option value="cancelled">Cancelled</option>
                            <option value="refunded">Refunded</option>
                          </select>
                        </div>
                      </td>

                      {/* Date */}
                      <td className="px-5 py-4 min-w-[110px] text-gray-400 text-[11px] whitespace-nowrap">{o.createdAt?.slice(0, 10)}</td>

                      {/* Actions */}
                      <td className="px-5 py-4 min-w-[180px] text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => setSelectedOrder(o)}
                            className="px-2.5 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                            title="View Details"
                          >
                            <Eye size={12} />
                            <span>Details</span>
                          </button>

                          <button
                            onClick={() => generateAndPrintInvoice(o)}
                            className="p-1.5 rounded-lg text-gray-500 hover:text-gray-900 hover:bg-gray-100 transition-colors cursor-pointer"
                            title="Print Invoice"
                          >
                            <Download size={13} />
                          </button>

                          {o.status !== 'refunded' && o.status !== 'cancelled' && (
                            <button
                              onClick={() => { setRefundModal(o); setRefundAmount(o.total); }}
                              className="px-2 py-1 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                              title="Refund"
                            >
                              <RefreshCw size={11} /> Refund
                            </button>
                          )}

                          {/* Super Admin Permanent Delete */}
                          <button
                            onClick={() => setDeleteModal(o)}
                            className="p-1.5 rounded-lg text-red-600 hover:text-white hover:bg-red-600 bg-red-50 transition-colors cursor-pointer"
                            title="Permanently Delete Order from Database"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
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

      {/* Order Details Modal */}
      <OrderDetailsModal
        order={selectedOrder}
        onClose={() => setSelectedOrder(null)}
        onStatusChange={(newStatus) => {
          if (selectedOrder) {
            handleStatusChange(selectedOrder.id || selectedOrder._id, newStatus);
          }
        }}
      />

      {/* Refund Modal */}
      {refundModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-3xl p-6 w-full max-w-sm shadow-2xl space-y-4">
            <h3 className="font-bold text-gray-900 text-base">Process Refund</h3>
            <p className="text-xs text-gray-500">Order: <span className="font-mono font-bold text-gray-800">{refundModal.orderNumber}</span></p>
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">Refund Amount (₹)</label>
              <input
                type="number"
                value={refundAmount}
                onChange={e => setRefundAmount(Number(e.target.value))}
                className="w-full px-3 py-2 border rounded-xl text-xs font-numbers font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">Reason</label>
              <textarea
                value={refundReason}
                onChange={e => setRefundReason(e.target.value)}
                placeholder="Reason for refund..."
                className="w-full px-3 py-2 border rounded-xl text-xs resize-none"
                rows={2}
              />
            </div>
            <div className="flex gap-2 pt-2">
              <button onClick={() => setRefundModal(null)} className="flex-1 py-2.5 border rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-50 cursor-pointer">Cancel</button>
              <button onClick={processRefund} className="flex-1 py-2.5 bg-red-600 text-white rounded-xl text-xs font-bold hover:bg-red-700 shadow-md cursor-pointer">Confirm Refund</button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl p-6 w-full max-w-sm shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                <Trash2 size={20} />
              </div>
              <div>
                <h3 className="font-bold text-gray-900 text-base">Permanently Delete Order</h3>
                <p className="text-xs text-gray-500">Order: <span className="font-mono font-bold text-gray-800">{deleteModal.orderNumber}</span></p>
              </div>
            </div>

            <p className="text-xs text-red-600 bg-red-50 p-3 rounded-xl border border-red-100 font-medium leading-relaxed">
              <strong>Warning:</strong> This will permanently erase this order and its tracking, items, and linked records from the database. Any delivered partner earnings will be reverted.
            </p>

            <div className="flex gap-2 pt-2">
              <button
                disabled={deleting}
                onClick={() => setDeleteModal(null)}
                className="flex-1 py-2.5 border rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-50 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                disabled={deleting}
                onClick={handleDeleteOrder}
                className="flex-1 py-2.5 bg-red-600 text-white rounded-xl text-xs font-bold hover:bg-red-700 shadow-md flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {deleting ? (
                  <>
                    <RefreshCw size={13} className="animate-spin" /> Deleting...
                  </>
                ) : (
                  <>
                    <Trash2 size={13} /> Confirm Delete
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
