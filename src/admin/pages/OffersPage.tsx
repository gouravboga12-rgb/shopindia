import React, { useState, useEffect } from 'react';
import { Tag, Plus, Edit3, Trash2, CheckCircle2, XCircle, Loader2, X, Users, Calendar, ShieldCheck } from 'lucide-react';
import { api } from '../../lib/api';
import { useAdminConfirm } from '../context/AdminConfirmContext';

interface CouponItem {
  id: string;
  title?: string | null;
  code: string;
  discountType: 'PERCENTAGE' | 'FLAT';
  discountValue: number;
  minOrderValue: number;
  maxDiscount?: number | null;
  validUntil: string;
  usageLimit: number;
  usedCount: number;
  isActive: boolean;
  vertical?: string | null;
}

const DEFAULT_FORM = {
  title: '',
  code: '',
  discountType: 'PERCENTAGE' as 'PERCENTAGE' | 'FLAT',
  discountValue: '10',
  minOrderValue: '0',
  maxDiscount: '',
  vertical: 'both' as 'shop' | 'quick' | 'both',
  usageLimit: '0',
  validUntil: new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
};

export const OffersPage: React.FC = () => {
  const { confirmAction } = useAdminConfirm();
  const [coupons, setCoupons] = useState<CouponItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<CouponItem | null>(null);
  const [form, setForm] = useState(DEFAULT_FORM);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [verticalFilter, setVerticalFilter] = useState<'all' | 'shop' | 'quick' | 'both'>('all');

  const fetchCoupons = async () => {
    setLoading(true);
    try {
      const d = await api.get<{ coupons: CouponItem[] }>('/api/admin/offers');
      setCoupons(d.coupons || []);
    } catch (e: any) {
      setErrorMsg(e?.message || 'Failed to load coupons');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCoupons();
  }, []);

  const openCreateModal = () => {
    setEditingCoupon(null);
    setForm(DEFAULT_FORM);
    setErrorMsg(null);
    setShowModal(true);
  };

  const openEditModal = (c: CouponItem) => {
    setEditingCoupon(c);
    setForm({
      title: c.title || '',
      code: c.code,
      discountType: c.discountType === 'FLAT' ? 'FLAT' : 'PERCENTAGE',
      discountValue: String(c.discountValue),
      minOrderValue: String(c.minOrderValue || 0),
      maxDiscount: c.maxDiscount != null ? String(c.maxDiscount) : '',
      vertical: (c.vertical === 'shop' || c.vertical === 'quick') ? c.vertical : 'both',
      usageLimit: String(c.usageLimit || 0),
      validUntil: c.validUntil ? new Date(c.validUntil).toISOString().split('T')[0] : DEFAULT_FORM.validUntil,
    });
    setErrorMsg(null);
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      const payload = {
        title: form.title.trim() || null,
        code: form.code.trim().toUpperCase(),
        discountType: form.discountType,
        discountValue: Number(form.discountValue),
        minOrderValue: Number(form.minOrderValue || 0),
        maxDiscount: form.maxDiscount ? Number(form.maxDiscount) : null,
        vertical: form.vertical,
        usageLimit: Number(form.usageLimit || 0),
        validUntil: new Date(`${form.validUntil}T23:59:59`).toISOString(),
      };

      if (editingCoupon) {
        await api.put(`/api/admin/offers/${editingCoupon.id}`, payload);
      } else {
        await api.post('/api/admin/offers', payload);
      }
      setShowModal(false);
      await fetchCoupons();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save coupon');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (id: string) => {
    const target = coupons.find((c) => c.id === id);
    const nextAction = target?.isActive ? 'disable' : 'enable';
    const ok = await confirmAction({
      title: `${target?.isActive ? 'Disable' : 'Enable'} Coupon`,
      message: `Are you sure you want to ${nextAction} coupon "${target?.code || ''}"?`,
      confirmText: `OK, ${target?.isActive ? 'Disable' : 'Enable'}`,
      tone: target?.isActive ? 'warning' : 'success',
    });
    if (!ok) return;
    try {
      await api.patch(`/api/admin/offers/${id}/toggle`, {});
      await fetchCoupons();
    } catch (err: any) {
      alert(err?.message || 'Failed to toggle coupon');
    }
  };

  const handleDelete = async (c: CouponItem) => {
    const ok = await confirmAction({
      title: 'Delete Coupon',
      message: `Delete coupon "${c.code}"? This cannot be undone.`,
      confirmText: 'Yes, Delete',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await api.delete(`/api/admin/offers/${c.id}`);
      await fetchCoupons();
    } catch (err: any) {
      alert(err?.message || 'Could not delete coupon');
    }
  };

  const getScopeBadge = (v?: string | null) => {
    if (v === 'shop') return { label: 'Shop India Only', cls: 'bg-blue-50 text-blue-700 border-blue-200' };
    if (v === 'quick') return { label: 'Quick Commerce Only', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    return { label: 'Shop India + Quick', cls: 'bg-purple-50 text-purple-700 border-purple-200' };
  };

  const filtered = coupons.filter((c) => {
    if (verticalFilter === 'all') return true;
    const norm = c.vertical === 'shop' || c.vertical === 'quick' ? c.vertical : 'both';
    return norm === verticalFilter;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Coupons & Festival Offers</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Create dynamic discount coupons scoped to Shop India, Quick Commerce, or Both — automatically shown on customer Checkout.
          </p>
        </div>
        <button
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0F2C59] hover:bg-blue-900 text-white rounded-xl text-sm font-bold shadow-sm transition-colors cursor-pointer"
        >
          <Plus size={18} />
          <span>Create Coupon</span>
        </button>
      </div>

      {/* Scope Filter Tabs */}
      <div className="flex items-center gap-2 flex-wrap">
        {[
          { id: 'all', label: `All Coupons (${coupons.length})` },
          { id: 'both', label: 'Shop India + Quick' },
          { id: 'shop', label: 'Shop India Only' },
          { id: 'quick', label: 'Quick Commerce Only' },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setVerticalFilter(t.id as any)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
              verticalFilter === t.id
                ? 'bg-[#0F2C59] text-white border-[#0F2C59]'
                : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Coupons List */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-12 flex items-center justify-center text-gray-400 gap-2 text-sm">
            <Loader2 size={18} className="animate-spin" />
            <span>Loading coupons...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center">
            <Tag size={36} className="mx-auto text-gray-300 mb-3" />
            <h3 className="text-sm font-bold text-gray-800">No coupons configured yet</h3>
            <p className="text-xs text-gray-500 mt-1">Click "Create Coupon" to add a festival or promotional offer.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200 text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                  <th className="px-5 py-3.5">Offer & Code</th>
                  <th className="px-5 py-3.5">Discount</th>
                  <th className="px-5 py-3.5">Vertical Scope</th>
                  <th className="px-5 py-3.5">Min Order & Usage</th>
                  <th className="px-5 py-3.5">Valid Until</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-sm">
                {filtered.map((c) => {
                  const scope = getScopeBadge(c.vertical);
                  const isExpired = new Date(c.validUntil) < new Date();
                  return (
                    <tr key={c.id} className="hover:bg-gray-50/70 transition-colors">
                      <td className="px-5 py-4">
                        <div className="font-bold text-gray-900">{c.title || 'Promotional Offer'}</div>
                        <span className="inline-block mt-1 px-2.5 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 font-mono text-xs font-extrabold tracking-wider">
                          {c.code}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <div className="font-extrabold text-gray-900">
                          {c.discountType === 'PERCENTAGE' ? `${c.discountValue}% OFF` : `₹${c.discountValue} OFF`}
                        </div>
                        {c.maxDiscount && c.discountType === 'PERCENTAGE' && (
                          <div className="text-[11px] text-gray-500">Up to ₹{c.maxDiscount}</div>
                        )}
                      </td>
                      <td className="px-5 py-4">
                        <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border ${scope.cls}`}>
                          <ShieldCheck size={12} />
                          {scope.label}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-xs text-gray-600 space-y-1">
                        <div>Min Order: <strong className="text-gray-900">₹{c.minOrderValue || 0}</strong></div>
                        <div className="flex items-center gap-1">
                          <Users size={12} className="text-gray-400" />
                          <span>
                            Used: <strong className="text-gray-900">{c.usedCount}</strong>
                            {c.usageLimit > 0 ? ` / ${c.usageLimit}` : ' (Unlimited)'}
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-4 text-xs text-gray-600">
                        <div className="flex items-center gap-1.5">
                          <Calendar size={12} className="text-gray-400" />
                          <span>{new Date(c.validUntil).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                        </div>
                        {isExpired && (
                          <span className="inline-block mt-1 text-[10px] font-bold text-red-600 bg-red-50 px-2 py-0.5 rounded">Expired</span>
                        )}
                      </td>
                      <td className="px-5 py-4">
                        <button
                          onClick={() => handleToggle(c.id)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer transition-colors ${
                            c.isActive
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                              : 'bg-gray-100 text-gray-600 border-gray-200 hover:bg-gray-200'
                          }`}
                        >
                          {c.isActive ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                          <span>{c.isActive ? 'Active' : 'Paused'}</span>
                        </button>
                      </td>
                      <td className="px-5 py-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => openEditModal(c)}
                            className="p-2 rounded-lg text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                            title="Edit Coupon"
                          >
                            <Edit3 size={15} />
                          </button>
                          <button
                            onClick={() => handleDelete(c)}
                            className="p-2 rounded-lg text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                            title="Delete Coupon"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Coupon Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 bg-[#0F2C59] text-white flex items-center justify-between">
              <h2 className="text-base font-bold">{editingCoupon ? `Edit Coupon (${editingCoupon.code})` : 'Create Festival / Offer Coupon'}</h2>
              <button onClick={() => setShowModal(false)} className="p-1 rounded-lg hover:bg-white/10 cursor-pointer">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4 text-sm">
              {errorMsg && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Offer / Festival Title</label>
                  <input
                    type="text"
                    placeholder="e.g. Diwali Mega Sale"
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Coupon Code *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. DIWALI20"
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase().replace(/\s+/g, '') })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm font-mono font-bold uppercase focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Discount Type</label>
                  <select
                    value={form.discountType}
                    onChange={(e) => setForm({ ...form, discountType: e.target.value as 'PERCENTAGE' | 'FLAT' })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm bg-white focus:ring-2 focus:ring-blue-500 outline-none"
                  >
                    <option value="PERCENTAGE">Percentage (%)</option>
                    <option value="FLAT">Flat Amount (₹)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    {form.discountType === 'PERCENTAGE' ? 'Discount % *' : 'Discount ₹ *'}
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    max={form.discountType === 'PERCENTAGE' ? '100' : undefined}
                    value={form.discountValue}
                    onChange={(e) => setForm({ ...form, discountValue: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm font-bold focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Max Discount Cap (₹)</label>
                  <input
                    type="number"
                    min="0"
                    placeholder="Optional"
                    disabled={form.discountType === 'FLAT'}
                    value={form.discountType === 'FLAT' ? '' : form.maxDiscount}
                    onChange={(e) => setForm({ ...form, maxDiscount: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm disabled:bg-gray-100 focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Applicable Vertical *</label>
                <select
                  value={form.vertical}
                  onChange={(e) => setForm({ ...form, vertical: e.target.value as 'shop' | 'quick' | 'both' })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm font-semibold bg-white focus:ring-2 focus:ring-blue-500 outline-none"
                >
                  <option value="both">Both (Shop India + Quick Commerce)</option>
                  <option value="shop">Shop India Only</option>
                  <option value="quick">Quick Commerce Only</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Min Order Amount (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={form.minOrderValue}
                    onChange={(e) => setForm({ ...form, minOrderValue: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Usage Limit (0 = Unlim.)</label>
                  <input
                    type="number"
                    min="0"
                    value={form.usageLimit}
                    onChange={(e) => setForm({ ...form, usageLimit: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Valid Until *</label>
                  <input
                    type="date"
                    required
                    value={form.validUntil}
                    onChange={(e) => setForm({ ...form, validUntil: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-xl border border-gray-200 text-xs font-bold text-gray-600 hover:bg-gray-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-[#0F2C59] hover:bg-blue-900 text-white text-xs font-bold shadow-sm disabled:opacity-50 cursor-pointer inline-flex items-center gap-2"
                >
                  {saving && <Loader2 size={14} className="animate-spin" />}
                  <span>{editingCoupon ? 'Update Coupon' : 'Create Coupon'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
