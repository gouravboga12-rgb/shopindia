import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useAdminConfirm } from '../context/AdminConfirmContext';
import { Search, CheckCircle, Ban, Truck, Trash2, AlertTriangle, X, MapPin, Banknote, ShieldAlert, Wrench, Bike, RefreshCw, Download, ShieldCheck, FileText, ExternalLink, Copy, Check, CreditCard, Smartphone, CheckCircle2, XCircle } from 'lucide-react';

export const RidersPage: React.FC = () => {
  const { confirmAction } = useAdminConfirm();
  const [riders, setRiders] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [cityFilter, setCityFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [riderToDelete, setRiderToDelete] = useState<any | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Suspend / Reactivate confirmation modal state
  const [suspendTarget, setSuspendTarget] = useState<{ id: string; name: string; currentStatus: string } | null>(null);
  const [suspending, setSuspending] = useState(false);
  const [inspectRiderDocs, setInspectRiderDocs] = useState<any | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<{ title: string; url: string } | null>(null);
  const [payoutTarget, setPayoutTarget] = useState<any | null>(null);
  const [clearingDues, setClearingDues] = useState(false);
  const [payoutNote, setPayoutNote] = useState('');
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const load = () => {
    setLoading(true);
    api.get<{ riders: any[] }>('/api/admin/riders')
      .then(d => setRiders(d.riders || []))
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const showFeedback = (type: 'success' | 'error', text: string) => {
    setFeedbackMsg({ type, text });
    setTimeout(() => setFeedbackMsg(null), 4000);
  };

  const handleCopyDetail = async (field: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      showFeedback('error', 'Failed to copy to clipboard.');
    }
  };

  const handleToggleSuspend = async () => {
    if (!suspendTarget) return;
    setSuspending(true);
    const nextStatus = suspendTarget.currentStatus !== 'active' ? 'active' : 'suspended';
    try {
      await api.patch(`/api/admin/riders/${suspendTarget.id}`, {
        status: nextStatus,
      });
      showFeedback('success', `Rider ${suspendTarget.name} marked as ${nextStatus}.`);
      load();
    } catch (err: any) {
      showFeedback('error', err.message || 'Failed to update rider status.');
    } finally {
      setSuspending(false);
      setSuspendTarget(null);
    }
  };

  const handleApproveKyc = async (rider: any) => {
    const ok = await confirmAction({
      title: 'Approve Rider KYC',
      message: `Approve KYC & activate "${rider.name}" to receive delivery/service dispatches? This will clear them from the pending alert count.`,
      confirmText: 'OK, Approve KYC',
      tone: 'success',
      details: [
        { label: 'Partner', value: rider.name || '—' },
        { label: 'Phone', value: rider.phone || '—' },
        {
          label: 'Vehicle',
          value: `${rider.riderProfile?.vehicleType || 'Bike'}${rider.riderProfile?.vehicleNumber ? ` • ${rider.riderProfile.vehicleNumber}` : ''}`,
        },
      ],
    });
    if (!ok) return;
    try {
      await api.patch(`/api/admin/riders/${rider.id}`, {
        isApproved: true,
        isActive: true,
        status: 'active',
      });
      if (inspectRiderDocs?.id === rider.id) {
        setInspectRiderDocs(null);
      }
      showFeedback('success', `KYC approved for ${rider.name}.`);
      load();
    } catch (err: any) {
      showFeedback('error', err.message || 'Failed to approve rider KYC.');
    }
  };

  const handleRejectKyc = async (rider: any) => {
    const ok = await confirmAction({
      title: 'Reject Rider KYC',
      message: `Reject KYC application for "${rider.name}"? Their rider profile will be deactivated, account suspended, and removed from pending KYC alerts.`,
      confirmText: 'OK, Reject KYC',
      tone: 'danger',
      details: [
        { label: 'Partner', value: rider.name || '—' },
        { label: 'Phone', value: rider.phone || '—' },
        {
          label: 'Vehicle',
          value: `${rider.riderProfile?.vehicleType || 'Bike'}${rider.riderProfile?.vehicleNumber ? ` • ${rider.riderProfile.vehicleNumber}` : ''}`,
        },
      ],
    });
    if (!ok) return;
    try {
      await api.patch(`/api/admin/riders/${rider.id}`, {
        isApproved: false,
        isActive: false,
        status: 'suspended',
      });
      if (inspectRiderDocs?.id === rider.id) {
        setInspectRiderDocs(null);
      }
      showFeedback('success', `KYC rejected for ${rider.name}.`);
      load();
    } catch (err: any) {
      showFeedback('error', err.message || 'Failed to reject rider KYC.');
    }
  };

  const handleConfirmClearDues = async () => {
    if (!payoutTarget) return;
    const amount = Number(payoutTarget.riderProfile?.walletBalance || 0);
    if (amount <= 0) return;
    setClearingDues(true);
    try {
      await api.patch(`/api/admin/riders/${payoutTarget.id}`, {
        payoutAmount: amount,
        paymentRef: payoutNote.trim() || undefined,
      });
      showFeedback('success', `Cleared ₹${amount.toLocaleString('en-IN')} dues for ${payoutTarget.name}.`);
      setPayoutTarget(null);
      setPayoutNote('');
      load();
    } catch (err: any) {
      showFeedback('error', err.message || 'Failed to clear rider dues.');
    } finally {
      setClearingDues(false);
    }
  };

  const handleDeleteRider = async () => {
    if (!riderToDelete) return;
    try {
      setDeleting(true);
      await api.delete(`/api/admin/riders/${riderToDelete.id}`);
      setRiderToDelete(null);
      load();
    } catch (err: any) {
      alert(err.message || 'Failed to delete rider.');
    } finally {
      setDeleting(false);
    }
  };

  // Derive unique clean city names from rider data
  const IGNORED_CITY_TOKENS = new Set([
    'india', 'karnataka', 'telangana', 'andhra pradesh', 'maharashtra',
    'tamil nadu', 'kerala', 'delhi', 'gujarat', 'west bengal',
    'rajasthan', 'uttar pradesh', 'madhya pradesh', 'bihar', 'punjab',
  ]);
  const cities = Array.from(new Set(riders.map(r => {
    const branchCity = (r.branch?.city || r.riderProfile?.branch?.city || '').trim();
    if (branchCity) return branchCity;
    const rawAddr = (r.riderProfile?.address || '').trim();
    if (!rawAddr) return null;
    const cleanedParts = rawAddr
      .split(',')
      .map((s: string) => s.replace(/\s*-?\s*\b\d{6}\b\s*/g, '').trim())
      .filter((s: string) => s.length >= 3 && !/^\d+$/.test(s) && !IGNORED_CITY_TOKENS.has(s.toLowerCase()));
    return cleanedParts[cleanedParts.length - 1] || null;
  }).filter(Boolean))) as string[];

  const filtered = riders.filter(r => {
    const matchesQ = !q || r.name.toLowerCase().includes(q.toLowerCase()) || r.phone?.includes(q) || r.email?.toLowerCase().includes(q.toLowerCase());

    const rCity = (r.branch?.city || r.riderProfile?.branch?.city || r.riderProfile?.address || '').toLowerCase();
    const matchesCity = cityFilter === 'all' || rCity.includes(cityFilter.toLowerCase());

    const pType = r.riderProfile?.partnerType || 'delivery';
    const matchesRole = roleFilter === 'all' || pType === roleFilter;

    const rStatus = r.status || r.riderProfile?.status || 'active';
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'pending_kyc'
        ? (!r.riderProfile?.isApproved && r.riderProfile?.isActive !== false && rStatus === 'active')
        : statusFilter === 'rejected_kyc'
          ? (!r.riderProfile?.isApproved && (r.riderProfile?.isActive === false || rStatus === 'suspended'))
          : rStatus === statusFilter);

    return matchesQ && matchesCity && matchesRole && matchesStatus;
  });

  const handleExportCSV = () => {
    if (!filtered || filtered.length === 0) {
      alert('No rider records match current filters to export.');
      return;
    }
    const headers = ['Partner ID', 'Name', 'Phone', 'Email', 'City / Hub', 'Partner Role', 'Vehicle Type', 'Status', 'Online Radar', 'COD Float Held', 'Wallet Balance', 'Joined Date'];
    const rows = filtered.map(r => [
      `"${r.id || ''}"`,
      `"${(r.name || '').replace(/"/g, '""')}"`,
      `"${(r.phone || '').replace(/"/g, '""')}"`,
      `"${(r.email || '').replace(/"/g, '""')}"`,
      `"${(r.branch?.city || r.riderProfile?.branch?.city || r.riderProfile?.address || '').replace(/"/g, '""')}"`,
      `"${(r.riderProfile?.partnerType || 'delivery').toUpperCase()}"`,
      `"${(r.riderProfile?.vehicleType || 'Bike').toUpperCase()}"`,
      `"${(r.status || r.riderProfile?.status || 'ACTIVE').toUpperCase()}"`,
      `"${r.riderProfile?.isOnline ? 'ONLINE' : 'OFFLINE'}"`,
      `"${r.riderProfile?.codCashFloat || 0}"`,
      `"${r.riderProfile?.walletBalance || 0}"`,
      `"${r.createdAt ? new Date(r.createdAt).toLocaleDateString('en-IN') : ''}"`
    ]);
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `riders_export_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const totalCodHeld = riders.reduce((sum, r) => sum + (r.riderProfile?.codCashFloat || 0), 0);
  const onlineCount = riders.filter(r => r.riderProfile?.isOnline).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 font-heading">Delivery Rider Operations</h1>
          <p className="text-sm text-gray-500">Track operating cities, partner trade roles, live GPS, and COD cash float</p>
        </div>
        {feedbackMsg && (
          <div className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 border shadow-2xs ${
            feedbackMsg.type === 'success'
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-red-50 text-red-700 border-red-200'
          }`}>
            {feedbackMsg.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            <span>{feedbackMsg.text}</span>
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            onClick={handleExportCSV}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-white border border-gray-200 rounded-xl text-xs font-bold text-gray-700 hover:bg-gray-50 transition-colors shadow-2xs cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#0F2C59]" />
            <span>Export CSV</span>
          </button>
          <button
            onClick={load}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-white border border-gray-200 rounded-xl text-xs font-bold text-gray-700 hover:bg-gray-50 transition-colors shadow-2xs cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Riders</span>
          </button>
        </div>
      </div>

      {/* KPI Stats Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-premium">
          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block">Total Active Delivery Riders</span>
          <span className="text-xl font-black text-gray-900 font-numbers mt-1 block">{riders.length} Partners</span>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-premium">
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 block">Active On Radar Now</span>
          <span className="text-xl font-black text-emerald-700 font-numbers mt-1 flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
            {onlineCount} Online
          </span>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-premium">
          <span className="text-[10px] font-bold uppercase tracking-wider text-orange-600 block">Total Float Held in Field</span>
          <span className="text-xl font-black text-orange-700 font-numbers mt-1 block">₹{totalCodHeld.toLocaleString('en-IN')}</span>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-premium">
          <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 block">Operating Hubs / Cities</span>
          <span className="text-xl font-black text-indigo-700 font-numbers mt-1 block">{Math.max(1, cities.length)} Locations</span>
        </div>
      </div>

      {/* Filter Bar: Search, City Filter & Role Filter */}
      <div className="flex flex-wrap items-center gap-3 bg-white p-3.5 rounded-2xl border border-gray-100 shadow-premium">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Search riders by name, phone, email..."
            className="w-full pl-9 pr-4 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#0F2C59]/20"
          />
        </div>

        {/* City Filter */}
        <div className="flex items-center gap-1.5 min-w-[170px]">
          <MapPin className="w-4 h-4 text-gray-400 shrink-0" />
          <select
            value={cityFilter}
            onChange={e => setCityFilter(e.target.value)}
            className="w-full px-3 py-2 border border-gray-200 rounded-xl text-xs font-semibold bg-gray-50 focus:outline-none focus:ring-2 focus:ring-[#0F2C59]/20"
          >
            <option value="all">📍 All Cities & Hubs</option>
            {cities.map(c => (
              <option key={c} value={c}>📍 {c}</option>
            ))}
          </select>
        </div>

        {/* Role Filter */}
        <select
          value={roleFilter}
          onChange={e => setRoleFilter(e.target.value)}
          className="px-3 py-2 border border-gray-200 rounded-xl text-xs font-semibold bg-gray-50 focus:outline-none focus:ring-2 focus:ring-[#0F2C59]/20 cursor-pointer"
        >
          <option value="all">⚡ All Partner Roles</option>
          <option value="delivery">🚚 Quick Delivery Rider</option>
          <option value="service">🛠️ Service Technician</option>
          <option value="both">⚡ All-Rounder (Both)</option>
        </select>

        {/* Status Filter */}
        <select
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value)}
          className="px-3 py-2 border border-gray-200 rounded-xl text-xs font-semibold bg-gray-50 focus:outline-none focus:ring-2 focus:ring-[#0F2C59]/20 cursor-pointer"
        >
          <option value="all">🛡️ All Statuses</option>
          <option value="pending_kyc">KYC Pending</option>
          <option value="rejected_kyc">KYC Rejected</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </select>
      </div>

      {/* Riders Table */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-premium overflow-hidden">
        <table className="w-full text-sm text-left">
          <thead className="bg-gray-50 border-b border-gray-100 text-gray-600 text-xs uppercase tracking-wider font-semibold">
            <tr>
              <th className="px-5 py-3.5">Partner Details</th>
              <th className="px-5 py-3.5">Operating City / Hub</th>
              <th className="px-5 py-3.5">Role & Vehicle</th>
              <th className="px-5 py-3.5">COD Float Held</th>
              <th className="px-5 py-3.5">Wallet / Payout</th>
              <th className="px-5 py-3.5">Radar & Status</th>
              <th className="px-5 py-3.5">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {loading ? (
              <tr><td colSpan={7} className="px-5 py-12 text-center text-gray-400">Loading fleet data...</td></tr>
            ) : filtered.length === 0 ? (
              <tr><td colSpan={7} className="text-center py-12 text-gray-400">No riders match this filter.</td></tr>
            ) : filtered.map(r => {
              const profile = r.riderProfile;
              const cityName = r.branch?.city || profile?.branch?.city || profile?.address || 'Hyderabad';
              const partnerRole = profile?.partnerType || 'delivery';
              const codHeld = profile?.codCashFloat || 0;
              const codLimit = profile?.codFloatLimit || 3000;
              const isOverLimit = codHeld >= codLimit;

              return (
                <tr key={r.id || r._id} className="hover:bg-gray-50/50">
                  {/* Partner Details */}
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-2.5">
                      {profile?.photoUrl || r.avatar ? (
                        <button
                          type="button"
                          onClick={() => setPreviewPhoto({ title: `${r.name} • Profile Photo`, url: profile?.photoUrl || r.avatar })}
                          className="w-9 h-9 rounded-full overflow-hidden border border-orange-200 shrink-0 cursor-pointer hover:ring-2 hover:ring-orange-400 transition-all"
                          title="View rider photo"
                        >
                          <img src={profile?.photoUrl || r.avatar} alt={r.name} className="w-full h-full object-cover" />
                        </button>
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                          <Truck className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="font-bold text-gray-900 truncate">{r.name}</p>
                        <p className="text-xs text-gray-500 font-mono mt-0.5">{r.phone}</p>
                        {r.email && <p className="text-xs text-blue-600 font-mono truncate max-w-[170px]">{r.email}</p>}
                      </div>
                    </div>
                  </td>

                  {/* Operating City & Hub */}
                  <td className="px-5 py-4">
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-800 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200">
                      <MapPin className="w-3 h-3 text-red-500" />
                      <span>{cityName}</span>
                    </span>
                    <span className="text-[10px] text-gray-400 block mt-1">
                      Radius: {profile?.serviceRadiusKm || 25} km
                    </span>
                  </td>

                  {/* Role & Vehicle */}
                  <td className="px-5 py-4">
                    <span className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${partnerRole === 'service'
                        ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                        : partnerRole === 'both'
                          ? 'bg-purple-50 text-purple-700 border-purple-200'
                          : 'bg-orange-50 text-orange-700 border-orange-200'
                      }`}>
                      {partnerRole === 'service' ? <Wrench className="w-3 h-3" /> : <Bike className="w-3 h-3" />}
                      <span>{partnerRole === 'both' ? 'All-Rounder' : partnerRole}</span>
                    </span>
                    <p className="text-xs text-gray-600 capitalize mt-1">
                      {profile?.vehicleType || 'Bike'} {profile?.vehicleNumber ? `• ${profile.vehicleNumber}` : ''}
                    </p>
                  </td>

                  {/* COD Float Held */}
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-1 font-numbers font-black text-sm text-gray-900">
                      <Banknote className="w-4 h-4 text-orange-500" />
                      <span>₹{codHeld.toLocaleString('en-IN')}</span>
                    </div>
                    {isOverLimit ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-red-700 bg-red-100 border border-red-200 px-1.5 py-0.2 rounded-full mt-1">
                        <ShieldAlert className="w-3 h-3" /> Limit Exceeded
                      </span>
                    ) : (
                      <span className="text-[10px] text-gray-400 block mt-0.5">
                        Max ₹{codLimit.toLocaleString('en-IN')}
                      </span>
                    )}
                  </td>

                  {/* Wallet / Payout */}
                  <td className="px-5 py-4">
                    <p className="font-numbers font-bold text-gray-900">
                      {(profile?.walletBalance || 0) < 0 ? '-₹' : '₹'}{Math.abs(profile?.walletBalance || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                    </p>
                    {profile?.walletBalance > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setPayoutNote('');
                          setCopiedField(null);
                          setPayoutTarget(r);
                        }}
                        className="text-xs text-blue-600 font-semibold hover:underline mt-1 cursor-pointer block"
                      >
                        Clear Dues
                      </button>
                    )}
                  </td>

                  {/* Radar & Status */}
                  <td className="px-5 py-4">
                    <div className="space-y-1">
                      <span className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full border ${profile?.isOnline
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                          : 'bg-gray-100 text-gray-600 border-gray-200'
                        }`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${profile?.isOnline ? 'bg-emerald-500 animate-pulse' : 'bg-gray-400'}`} />
                        <span>{profile?.isOnline ? 'Online' : 'Offline'}</span>
                      </span>

                      <span className={`block text-[10px] font-semibold px-2 py-0.5 rounded capitalize ${r.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600'
                        }`}>
                        {r.status}
                      </span>

                      <span className={`block text-[10px] font-bold px-2 py-0.5 rounded border ${profile?.isApproved
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : (profile?.isActive === false || r.status === 'suspended')
                            ? 'bg-red-50 text-red-700 border-red-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}>
                        {profile?.isApproved
                          ? 'KYC Approved'
                          : (profile?.isActive === false || r.status === 'suspended')
                            ? 'KYC Rejected'
                            : 'KYC Pending'}
                      </span>
                    </div>
                  </td>

                  {/* Actions */}
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-1.5">
                      <button
                        title="View Rider KYC Documents (RC, Aadhaar, PAN, DL)"
                        onClick={() => setInspectRiderDocs(r)}
                        className={`p-1.5 rounded-lg border transition-colors cursor-pointer flex items-center gap-1 text-[11px] font-bold ${
                          profile?.rcUrl || profile?.aadhaarUrl
                            ? 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                            : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100'
                        }`}
                      >
                        <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
                        <span>KYC</span>
                      </button>

                      {!profile?.isApproved && profile?.isActive !== false && r.status === 'active' && (
                        <>
                          <button
                            type="button"
                            title="Approve Rider KYC"
                            onClick={() => handleApproveKyc(r)}
                            className="px-2 py-1.5 text-[11px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors cursor-pointer flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            title="Reject Rider KYC"
                            onClick={() => handleRejectKyc(r)}
                            className="px-2 py-1.5 text-[11px] font-bold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors cursor-pointer flex items-center gap-1"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                        </>
                      )}

                      {r.status !== 'active' && (
                        <button title="Activate Rider" onClick={() => setSuspendTarget({ id: r.id, name: r.name, currentStatus: r.status })} className="p-1.5 text-emerald-600 bg-emerald-50 rounded-lg hover:bg-emerald-100 transition-colors cursor-pointer">
                          <CheckCircle className="w-4 h-4" />
                        </button>
                      )}
                      {r.status !== 'suspended' && (
                        <button title="Suspend Rider" onClick={() => setSuspendTarget({ id: r.id, name: r.name, currentStatus: r.status })} className="p-1.5 text-amber-600 bg-amber-50 rounded-lg hover:bg-amber-100 transition-colors cursor-pointer">
                          <Ban className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        title="Permanently Delete Rider"
                        onClick={() => setRiderToDelete(r)}
                        className="p-1.5 text-red-600 bg-red-50 hover:bg-red-100 rounded-lg transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>


      {/* Suspend / Reactivate Rider Confirmation Modal */}
      {suspendTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-amber-100 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between">
              <div className={`p-2.5 rounded-2xl flex items-center gap-2 ${suspendTarget.currentStatus !== 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                {suspendTarget.currentStatus !== 'active'
                  ? <CheckCircle className="w-5 h-5 text-emerald-600" />
                  : <Ban className="w-5 h-5 text-amber-600" />}
                <span className="font-bold text-sm">
                  {suspendTarget.currentStatus !== 'active' ? 'Activate Rider Account' : 'Suspend Rider Account'}
                </span>
              </div>
              <button onClick={() => setSuspendTarget(null)} className="p-1.5 text-gray-400 hover:text-gray-600 rounded-lg cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm text-gray-600 leading-relaxed">
              {suspendTarget.currentStatus !== 'active' ? (
                <>Are you sure you want to <strong>activate</strong> rider <strong>"{suspendTarget.name}"</strong>? They will immediately appear on dispatch radar and can receive order assignments.</>
              ) : (
                <>Are you sure you want to <strong>suspend</strong> rider <strong>"{suspendTarget.name}"</strong>? They will be blocked from receiving orders and their app login will be restricted until reactivated.</>
              )}
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={suspending}
                onClick={() => setSuspendTarget(null)}
                className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={suspending}
                onClick={handleToggleSuspend}
                className={`px-5 py-2 text-xs font-bold text-white rounded-xl transition-colors cursor-pointer shadow-sm ${suspendTarget.currentStatus !== 'active'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-amber-600 hover:bg-amber-700'
                  }`}
              >
                {suspending ? 'Updating...' : suspendTarget.currentStatus !== 'active' ? 'Confirm Activation' : 'Confirm Suspension'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── Rider KYC Documents Inspector Modal ───────────────── */}
      {inspectRiderDocs && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-blue-100 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2.5">
                {inspectRiderDocs.riderProfile?.photoUrl || inspectRiderDocs.avatar ? (
                  <button
                    type="button"
                    onClick={() => setPreviewPhoto({ title: `${inspectRiderDocs.name} • Profile Photo`, url: inspectRiderDocs.riderProfile?.photoUrl || inspectRiderDocs.avatar })}
                    className="w-11 h-11 rounded-full overflow-hidden border-2 border-orange-200 shrink-0 cursor-pointer hover:ring-2 hover:ring-orange-400"
                    title="Click to enlarge photo"
                  >
                    <img
                      src={inspectRiderDocs.riderProfile?.photoUrl || inspectRiderDocs.avatar}
                      alt={inspectRiderDocs.name}
                      className="w-full h-full object-cover"
                    />
                  </button>
                ) : (
                  <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                )}
                <div>
                  <h3 className="font-bold text-gray-900 text-sm">Rider KYC & Vehicle Documents</h3>
                  <p className="text-xs text-gray-500">{inspectRiderDocs.name} • {inspectRiderDocs.phone || inspectRiderDocs.email}</p>
                </div>
              </div>
              <button
                onClick={() => setInspectRiderDocs(null)}
                className="p-1.5 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Document Details Grid */}
            <div className="space-y-3">
              {/* 1. Vehicle RC */}
              <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-blue-600" />
                    <span>Vehicle RC (Registration Certificate)</span>
                    <span className="text-[10px] font-bold text-red-600 bg-red-50 px-1.5 py-0.2 rounded border border-red-200">Mandatory</span>
                  </div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    Vehicle: {inspectRiderDocs.riderProfile?.vehicleType?.toUpperCase() || 'BIKE'} • {inspectRiderDocs.riderProfile?.vehicleNumber || 'No plate entered'}
                  </div>
                </div>
                {inspectRiderDocs.riderProfile?.rcUrl ? (
                  <a
                    href={inspectRiderDocs.riderProfile.rcUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0F2C59] text-white text-xs font-bold rounded-lg hover:bg-[#1a3d73] transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> View RC
                  </a>
                ) : (
                  <span className="text-xs font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                    Not Attached
                  </span>
                )}
              </div>

              {/* 2. Aadhaar Card */}
              <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-emerald-600" />
                    <span>Aadhaar Card Document</span>
                    <span className="text-[10px] font-bold text-red-600 bg-red-50 px-1.5 py-0.2 rounded border border-red-200">Mandatory</span>
                  </div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    UID: {inspectRiderDocs.riderProfile?.aadhaarNumber || 'Not entered'}
                  </div>
                </div>
                {inspectRiderDocs.riderProfile?.aadhaarUrl ? (
                  <a
                    href={inspectRiderDocs.riderProfile.aadhaarUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0F2C59] text-white text-xs font-bold rounded-lg hover:bg-[#1a3d73] transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> View Aadhaar
                  </a>
                ) : (
                  <span className="text-xs font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                    Not Attached
                  </span>
                )}
              </div>

              {/* 3. PAN Card */}
              <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-purple-600" />
                    <span>PAN Card Document</span>
                    <span className="text-[10px] font-medium text-gray-500 bg-gray-100 px-1.5 py-0.2 rounded border border-gray-200">Optional</span>
                  </div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    PAN: {inspectRiderDocs.riderProfile?.panNumber || 'Not entered'}
                  </div>
                </div>
                {inspectRiderDocs.riderProfile?.panUrl ? (
                  <a
                    href={inspectRiderDocs.riderProfile.panUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0F2C59] text-white text-xs font-bold rounded-lg hover:bg-[#1a3d73] transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> View PAN
                  </a>
                ) : (
                  <span className="text-xs text-gray-400">Not Provided</span>
                )}
              </div>

              {/* 4. Driving License */}
              <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-orange-600" />
                    <span>Driving License (DL)</span>
                  </div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    DL No: {inspectRiderDocs.riderProfile?.licenseNumber || 'Not entered'}
                  </div>
                </div>
                {inspectRiderDocs.riderProfile?.licenseUrl ? (
                  <a
                    href={inspectRiderDocs.riderProfile.licenseUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0F2C59] text-white text-xs font-bold rounded-lg hover:bg-[#1a3d73] transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> View DL
                  </a>
                ) : (
                  <span className="text-xs text-gray-400">Not Provided</span>
                )}
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2">
              {!inspectRiderDocs.riderProfile?.isApproved && inspectRiderDocs.riderProfile?.isActive !== false && inspectRiderDocs.status === 'active' && (
                <button
                  type="button"
                  onClick={() => handleRejectKyc(inspectRiderDocs)}
                  className="px-4 py-2 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <XCircle className="w-4 h-4" />
                  <span>Reject KYC</span>
                </button>
              )}
              {!inspectRiderDocs.riderProfile?.isApproved && (
                <button
                  type="button"
                  onClick={() => handleApproveKyc(inspectRiderDocs)}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 shadow-sm"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Approve KYC</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setInspectRiderDocs(null)}
                className="px-4 py-2 border border-gray-200 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-100 transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Rider Confirmation Modal */}
      {riderToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-red-100 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between">
              <div className="p-2.5 bg-red-50 text-red-600 rounded-2xl flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-red-600" />
                <span className="font-bold text-sm text-red-700">Permanent Rider Deletion</span>
              </div>
              <button onClick={() => setRiderToDelete(null)} className="p-1.5 text-gray-400 hover:text-gray-600 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-sm text-gray-700 font-medium">
                Are you sure you want to permanently delete this rider and user account?
              </p>
              <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 text-xs text-gray-600 space-y-1">
                <div><span className="font-semibold text-gray-800">Name:</span> {riderToDelete.name}</div>
                <div><span className="font-semibold text-gray-800">Email:</span> {riderToDelete.email}</div>
                <div><span className="font-semibold text-gray-800">Phone:</span> {riderToDelete.phone}</div>
                <div><span className="font-semibold text-gray-800">Vehicle:</span> {riderToDelete.riderProfile?.vehicleType || 'Unassigned'} ({riderToDelete.riderProfile?.vehicleNumber || 'No number'})</div>
              </div>
              <p className="text-xs text-red-600 bg-red-50/70 p-2.5 rounded-xl border border-red-200">
                ⚠️ This action will completely erase the rider profile, vehicle records, KYC documents, and user login credentials from the database. The phone and email will be freed up for fresh registration.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setRiderToDelete(null)}
                className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDeleteRider}
                className="px-5 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl transition-colors cursor-pointer shadow-sm flex items-center gap-1.5"
              >
                {deleting ? 'Deleting...' : 'Yes, Delete Rider'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Clear Dues & Rider Payout Confirmation Modal */}
      {payoutTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={() => !clearingDues && setPayoutTarget(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-blue-100 space-y-4 animate-in fade-in zoom-in-95"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2.5">
                {payoutTarget.riderProfile?.photoUrl || payoutTarget.avatar ? (
                  <img
                    src={payoutTarget.riderProfile?.photoUrl || payoutTarget.avatar}
                    alt={payoutTarget.name}
                    className="w-11 h-11 rounded-full object-cover border-2 border-blue-200 shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-blue-50 text-blue-700 flex items-center justify-center font-bold text-sm shrink-0">
                    <Banknote className="w-5 h-5 text-blue-600" />
                  </div>
                )}
                <div>
                  <h3 className="font-bold text-gray-900 text-sm">Confirm Rider Payout & Clear Dues</h3>
                  <p className="text-xs text-gray-500">
                    {payoutTarget.name} • {payoutTarget.phone || payoutTarget.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={clearingDues}
                onClick={() => setPayoutTarget(null)}
                className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Highlighted Amount */}
            <div className="p-4 rounded-2xl bg-blue-50/70 border border-blue-200 flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700 block">
                  Payable Dues Amount
                </span>
                <span className="text-xs text-slate-600">
                  Wallet balance will be settled to ₹0 on confirmation
                </span>
              </div>
              <span className="text-2xl font-black font-numbers text-[#0F2C59]">
                ₹{Number(payoutTarget.riderProfile?.walletBalance || 0).toLocaleString('en-IN')}
              </span>
            </div>

            {/* Banking & UPI Details */}
            {(() => {
              const rp = payoutTarget.riderProfile || {};
              const hasUpi = Boolean(rp.upiId && String(rp.upiId).trim());
              const hasBank = Boolean(rp.accountNumber && String(rp.accountNumber).trim());
              return (
                <div className="space-y-3">
                  <div className="text-xs font-bold text-gray-800 uppercase tracking-wider">
                    Rider Banking &amp; UPI Details
                  </div>

                  {!hasUpi && !hasBank ? (
                    <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        This rider has not added UPI or Bank Account details yet. Please verify payment manually before clearing dues.
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {hasUpi && (
                        <div className="p-3 rounded-2xl bg-gray-50 border border-gray-200 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                              <Smartphone className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <span className="text-[10px] font-bold uppercase text-gray-500 block">UPI ID</span>
                              <span className="text-xs font-bold font-mono text-gray-900 break-all">{rp.upiId}</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCopyDetail('upi', rp.upiId)}
                            className="px-2.5 py-1.5 rounded-lg bg-white border border-gray-200 hover:bg-gray-100 text-[11px] font-bold text-gray-700 flex items-center gap-1 shrink-0 cursor-pointer"
                          >
                            {copiedField === 'upi' ? <><Check className="w-3 h-3 text-emerald-600" /> Copied</> : <><Copy className="w-3 h-3" /> Copy</>}
                          </button>
                        </div>
                      )}

                      {hasBank && (
                        <div className="p-3.5 rounded-2xl bg-gray-50 border border-gray-200 space-y-2 text-xs">
                          <div className="flex items-center gap-2 text-gray-800 font-bold pb-1.5 border-b border-gray-200/80">
                            <CreditCard className="w-4 h-4 text-[#0F2C59]" />
                            <span>Bank Account Transfer Details</span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <span className="text-[10px] text-gray-500 uppercase font-semibold block">Account Holder</span>
                              <span className="font-bold text-gray-900">{rp.accountHolder || payoutTarget.name}</span>
                            </div>
                            <div>
                              <span className="text-[10px] text-gray-500 uppercase font-semibold block">Bank Name</span>
                              <span className="font-bold text-gray-900">{rp.bankName || 'Not provided'}</span>
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <div>
                              <span className="text-[10px] text-gray-500 uppercase font-semibold block">Account Number</span>
                              <span className="font-bold font-mono text-gray-900">{rp.accountNumber}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopyDetail('acc', rp.accountNumber)}
                              className="px-2.5 py-1 rounded-lg bg-white border border-gray-200 hover:bg-gray-100 text-[11px] font-bold text-gray-700 flex items-center gap-1 shrink-0 cursor-pointer"
                            >
                              {copiedField === 'acc' ? <><Check className="w-3 h-3 text-emerald-600" /> Copied</> : <><Copy className="w-3 h-3" /> Copy</>}
                            </button>
                          </div>
                          {rp.ifsc && (
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <span className="text-[10px] text-gray-500 uppercase font-semibold block">IFSC Code</span>
                                <span className="font-bold font-mono text-gray-900 uppercase">{rp.ifsc}</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleCopyDetail('ifsc', rp.ifsc)}
                                className="px-2.5 py-1 rounded-lg bg-white border border-gray-200 hover:bg-gray-100 text-[11px] font-bold text-gray-700 flex items-center gap-1 shrink-0 cursor-pointer"
                              >
                                {copiedField === 'ifsc' ? <><Check className="w-3 h-3 text-emerald-600" /> Copied</> : <><Copy className="w-3 h-3" /> Copy</>}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Transaction / UTR Reference <span className="text-gray-400 font-normal">(Optional)</span>
              </label>
              <input
                type="text"
                value={payoutNote}
                onChange={(e) => setPayoutNote(e.target.value)}
                placeholder="e.g. UTR412987654321 or Paid via GPay"
                className="w-full px-3.5 py-2 text-xs border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-blue-500 font-mono"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-gray-100">
              <button
                type="button"
                disabled={clearingDues}
                onClick={() => setPayoutTarget(null)}
                className="px-4 py-2 text-xs font-semibold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearingDues}
                onClick={handleConfirmClearDues}
                className="px-5 py-2 text-xs font-bold text-white bg-[#0F2C59] hover:bg-[#1a3d73] rounded-xl transition-colors cursor-pointer shadow-sm flex items-center gap-1.5 disabled:opacity-60"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{clearingDues ? 'Clearing Dues...' : 'Confirm & Clear Dues'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rider Photo Lightbox Modal */}
      {previewPhoto && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setPreviewPhoto(null)}>
          <div className="bg-white rounded-3xl max-w-md w-full overflow-hidden shadow-2xl border border-gray-200" onClick={e => e.stopPropagation()}>
            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between bg-gray-50">
              <h3 className="font-bold text-sm text-gray-900 truncate">{previewPhoto.title}</h3>
              <button type="button" onClick={() => setPreviewPhoto(null)} className="p-1.5 text-gray-400 hover:text-gray-700 rounded-lg cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 bg-slate-950 flex items-center justify-center">
              <img src={previewPhoto.url} alt={previewPhoto.title} className="max-h-[65vh] max-w-full object-contain rounded-2xl shadow-lg" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

