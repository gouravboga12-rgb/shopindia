import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useAdminConfirm } from '../context/AdminConfirmContext';
import { Search, UserX, Ban, CheckCircle, Download, Trash2, AlertTriangle, Loader2, Smartphone, Monitor, Globe } from 'lucide-react';

const ROLES = ['all', 'customer', 'vendor', 'rider', 'branch_manager', 'regional_admin', 'super_admin'];

const DEVICE_META: Record<string, { label: string; badgeClass: string }> = {
  android_app: { label: 'Android App', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  ios_app: { label: 'iOS App', badgeClass: 'bg-slate-100 text-slate-800 border-slate-300' },
  web_mobile: { label: 'Mobile Web', badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  web_desktop: { label: 'Desktop Web', badgeClass: 'bg-sky-50 text-sky-700 border-sky-200' },
  unknown: { label: 'Not Recorded', badgeClass: 'bg-gray-50 text-gray-500 border-gray-200' },
};

export const UsersPage: React.FC = () => {
  const { confirmAction } = useAdminConfirm();
  const [users, setUsers] = useState<any[]>([]);
  const [role, setRole] = useState('all');
  const [device, setDevice] = useState('all');
  const [deviceCounts, setDeviceCounts] = useState<Record<string, number>>({});
  const [exporting, setExporting] = useState(false);
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(50);
  const [loading, setLoading] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string; email: string; role?: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setDebouncedQ(q.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const load = (targetPage = page, targetLimit = limit) => {
    setLoading(true);
    const params = new URLSearchParams();
    params.set('page', String(targetPage));
    params.set('limit', String(targetLimit));
    if (role !== 'all') params.set('role', role);
    if (device !== 'all') params.set('device', device);
    if (debouncedQ) params.set('q', debouncedQ);
    api.get<{ users: any[]; total?: number; page?: number; pages?: number; deviceCounts?: Record<string, number> }>(`/api/admin/users?${params.toString()}`)
      .then(d => {
        setUsers(Array.isArray(d.users) ? d.users : []);
        setTotal(Number(d.total ?? d.users?.length ?? 0));
        setPage(Number(d.page ?? targetPage));
        setPages(Math.max(1, Number(d.pages ?? 1)));
        if (d.deviceCounts) setDeviceCounts(d.deviceCounts);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load(page, limit);
  }, [role, device, debouncedQ, page, limit]);

  const updateStatus = async (id: string, newStatus: string) => {
    const targetUser = users.find((u) => (u.id || u._id) === id);
    const label = newStatus === 'active' ? 'Activate' : newStatus === 'suspended' ? 'Suspend' : 'Block';
    const ok = await confirmAction({
      title: `${label} User Account`,
      message: `Are you sure you want to ${label.toLowerCase()} "${targetUser?.name || targetUser?.email || 'this user'}"?`,
      confirmText: `OK, ${label}`,
      tone: newStatus === 'active' ? 'success' : newStatus === 'suspended' ? 'warning' : 'danger',
      details: targetUser
        ? [
            { label: 'Name', value: targetUser.name || '—' },
            { label: 'Email', value: targetUser.email || '—' },
            { label: 'New Status', value: newStatus.toUpperCase() },
          ]
        : undefined,
    });
    if (!ok) return;
    try {
      await api.patch(`/api/admin/users/${id}/status`, { status: newStatus });
      load();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/api/admin/users/${deleteTarget.id}`);
      setUsers(prev => prev.filter(u => (u.id || u._id) !== deleteTarget.id));
      setDeleteTarget(null);
    } catch (err: any) {
      alert(err.message || 'Failed to delete user.');
    } finally {
      setDeleting(false);
    }
  };

  const filtered = users.filter(u =>
    (role === 'all' || u.role === role) &&
    (!q.trim() ||
      (u.name || '').toLowerCase().includes(q.trim().toLowerCase()) ||
      (u.email || '').toLowerCase().includes(q.trim().toLowerCase()) ||
      (u.phone || '').toLowerCase().includes(q.trim().toLowerCase()))
  );

  const renderProfileDetail = (u: any): string => {
    if (u.vendor?.businessName) {
      return `Store: ${u.vendor.businessName}${u.vendor.city ? ` (${u.vendor.city})` : ''}`;
    }
    if (u.riderProfile) {
      const pType = String(u.riderProfile.partnerType || 'delivery').toUpperCase();
      return `${pType}${u.riderProfile.address ? ` • ${u.riderProfile.address}` : ''}`;
    }
    if (u.regionalAdminProfile?.regionName) {
      return `Region: ${u.regionalAdminProfile.regionName}`;
    }
    if (u.branch?.name) {
      return `Branch: ${u.branch.name}`;
    }
    if (u.role === 'customer' && typeof u._count?.orders === 'number') {
      return `${u._count.orders} order${u._count.orders === 1 ? '' : 's'}`;
    }
    return '';
  };

  const csvCell = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;

  const renderDeviceBadge = (platform?: string | null) => {
    const key = platform && DEVICE_META[platform] ? platform : 'unknown';
    const meta = DEVICE_META[key];
    const Icon = key === 'android_app' || key === 'ios_app' || key === 'web_mobile'
      ? Smartphone
      : key === 'web_desktop'
      ? Monitor
      : Globe;
    return (
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${meta.badgeClass}`}>
        <Icon className="w-3 h-3 shrink-0" />
        <span>{meta.label}</span>
      </span>
    );
  };

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      let exportRows = filtered;
      if (total > filtered.length) {
        const params = new URLSearchParams();
        params.set('page', '1');
        params.set('limit', '5000');
        if (role !== 'all') params.set('role', role);
        if (device !== 'all') params.set('device', device);
        if (q.trim()) params.set('q', q.trim());
        const res = await api.get<{ users: any[] }>(`/api/admin/users?${params.toString()}`);
        exportRows = Array.isArray(res.users) ? res.users : filtered;
      }

      if (!exportRows || exportRows.length === 0) {
        alert('No user records match current filters to export.');
        return;
      }

      const headers = [
        'User ID',
        'Name',
        'Email',
        'Phone',
        'Role',
        'Profile Details',
        'Device',
        'Status',
        'Registered Date',
        'Last Login',
      ];
      const rows = exportRows.map(u => {
        const deviceKey = u.lastDevicePlatform && DEVICE_META[u.lastDevicePlatform] ? u.lastDevicePlatform : 'unknown';
        return [
          csvCell(u.id || ''),
          csvCell(u.name || ''),
          csvCell(u.email || ''),
          csvCell(u.phone || ''),
          csvCell(String(u.role || '').toUpperCase()),
          csvCell(renderProfileDetail(u)),
          csvCell(DEVICE_META[deviceKey].label),
          csvCell(String(u.status || 'ACTIVE').toUpperCase()),
          csvCell(u.createdAt ? new Date(u.createdAt).toLocaleDateString('en-IN') : ''),
          csvCell(u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString('en-IN') : ''),
        ].join(',');
      });

      const csvContent = '\uFEFF' + [headers.map(csvCell).join(','), ...rows].join('\r\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `users_export_${role}_${device}_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      alert(err?.message || 'Failed to export users.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-gray-900 font-heading">User Management</h1>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-50 text-[#0F2C59] border border-blue-100">
              Showing {filtered.length} of {total} users
            </span>
          </div>
          <p className="text-sm text-gray-500">View and manage customers, staff, riders, vendors, and regional admins</p>
        </div>
        <div className="flex items-center gap-2">
          {total > limit && (
            <button
              onClick={() => { setPage(1); setLimit(500); }}
              className="px-3.5 py-2 bg-white border border-gray-200 text-[#0F2C59] rounded-xl text-xs font-bold hover:bg-blue-50 shadow-2xs transition-all cursor-pointer"
            >
              Show All ({total})
            </button>
          )}
          <button
            onClick={handleExportExcel}
            disabled={exporting}
            className="px-3.5 py-2 bg-white border border-gray-200 text-gray-700 rounded-xl text-xs font-bold flex items-center gap-1.5 hover:bg-gray-50 shadow-2xs transition-all cursor-pointer disabled:opacity-50"
          >
            {exporting ? <Loader2 className="w-4 h-4 text-[#0F2C59] animate-spin" /> : <Download className="w-4 h-4 text-[#0F2C59]" />}
            <span>{exporting ? 'Exporting...' : 'Export Excel (.csv)'}</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-3 items-center justify-between">
        <div className="flex flex-wrap gap-2.5 items-center flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder="Search by name, email, or phone..."
              className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#0F2C59]/20"
            />
          </div>

          <select
            value={device}
            onChange={e => { setPage(1); setDevice(e.target.value); }}
            aria-label="Filter users by device"
            className="px-3 py-2.5 border border-gray-200 rounded-xl text-xs font-bold bg-white text-gray-700 focus:outline-none focus:ring-2 focus:ring-[#0F2C59]/20 cursor-pointer"
          >
            <option value="all">All Devices</option>
            <option value="mobile_app">
              Mobile Apps ({(deviceCounts.android_app || 0) + (deviceCounts.ios_app || 0)})
            </option>
            <option value="android_app">Android App ({deviceCounts.android_app || 0})</option>
            <option value="ios_app">iOS App ({deviceCounts.ios_app || 0})</option>
            <option value="web">
              Web ({(deviceCounts.web_mobile || 0) + (deviceCounts.web_desktop || 0)})
            </option>
            <option value="web_mobile">Mobile Web ({deviceCounts.web_mobile || 0})</option>
            <option value="web_desktop">Desktop Web ({deviceCounts.web_desktop || 0})</option>
            <option value="unknown">Not Recorded ({deviceCounts.unknown || 0})</option>
          </select>
        </div>

        <div className="flex gap-1 bg-gray-100 rounded-xl p-1 overflow-x-auto">
          {ROLES.map(r => (
            <button
              key={r}
              onClick={() => { setPage(1); setRole(r); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-all ${
                role === r ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              {r.replace('_', ' ').toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-premium overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-100 text-gray-600">
                <th className="text-left px-5 py-3.5 font-semibold">User</th>
                <th className="text-left px-5 py-3.5 font-semibold">Phone</th>
                <th className="text-left px-5 py-3.5 font-semibold">Role</th>
                <th className="text-left px-5 py-3.5 font-semibold">Device</th>
                <th className="text-left px-5 py-3.5 font-semibold">Status</th>
                <th className="text-left px-5 py-3.5 font-semibold">Registered</th>
                <th className="text-left px-5 py-3.5 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {loading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i}><td colSpan={7} className="px-5 py-4"><div className="h-4 skeleton-shimmer rounded" /></td></tr>
                ))
              ) : filtered.length === 0 ? (
                <tr><td colSpan={7} className="text-center py-12 text-gray-400">No users found.</td></tr>
              ) : (
                filtered.map(u => (
                  <tr key={u.id || u._id} className="hover:bg-gray-50/50">
                    <td className="px-5 py-4">
                      <p className="font-semibold text-gray-900">{u.name || '—'}</p>
                      <p className="text-xs text-gray-400">{u.email || '—'}</p>
                    </td>
                    <td className="px-5 py-4 text-gray-600">{u.phone || '—'}</td>
                    <td className="px-5 py-4">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-100">
                        {u.role}
                      </span>
                      {renderProfileDetail(u) && (
                        <p className="text-[11px] text-gray-500 mt-1 font-medium">{renderProfileDetail(u)}</p>
                      )}
                    </td>
                    <td className="px-5 py-4">
                      {renderDeviceBadge(u.lastDevicePlatform)}
                      {u.lastLoginAt && (
                        <p className="text-[10px] text-gray-400 mt-1 whitespace-nowrap">
                          Last login: {String(u.lastLoginAt).slice(0, 10)}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-4">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                        u.status === 'active' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                        u.status === 'suspended' ? 'bg-amber-50 text-amber-700 border-amber-200' :
                        'bg-red-50 text-red-700 border-red-200'
                      }`}>
                        {u.status}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-xs text-gray-400">{u.createdAt?.slice(0, 10)}</td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-1.5">
                        {u.status !== 'active' && (
                          <button
                            onClick={() => updateStatus(u.id || u._id, 'active')}
                            className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600 hover:bg-emerald-100 transition-colors cursor-pointer"
                            title="Activate User"
                          >
                            <CheckCircle className="w-4 h-4" />
                          </button>
                        )}
                        {u.status !== 'suspended' && (
                          <button
                            onClick={() => updateStatus(u.id || u._id, 'suspended')}
                            className="p-1.5 rounded-lg bg-amber-50 text-amber-600 hover:bg-amber-100 transition-colors cursor-pointer"
                            title="Suspend User"
                          >
                            <UserX className="w-4 h-4" />
                          </button>
                        )}
                        {u.status !== 'blocked' && (
                          <button
                            onClick={() => updateStatus(u.id || u._id, 'blocked')}
                            className="p-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 transition-colors cursor-pointer"
                            title="Block User"
                          >
                            <Ban className="w-4 h-4" />
                          </button>
                        )}

                        {/* Permanent Delete Button with Professional In-Page Confirmation */}
                        {u.email !== 'admin@shopindia.in' && (
                          <button
                            onClick={() => setDeleteTarget({ id: u.id || u._id, name: u.name, email: u.email, role: u.role })}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            title="Permanently Delete User Account"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {pages > 1 && (
          <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-100 flex items-center justify-between text-xs">
            <span className="text-gray-500 font-medium">
              Page <strong className="text-gray-900">{page}</strong> of <strong className="text-gray-900">{pages}</strong> ({total} total users)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage(p => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white font-bold text-gray-700 hover:bg-gray-100 disabled:opacity-40 cursor-pointer"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= pages}
                onClick={() => setPage(p => Math.min(pages, p + 1))}
                className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white font-bold text-gray-700 hover:bg-gray-100 disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ─── Professional In-Page Delete Confirmation Modal ─── */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl p-6 sm:p-7 w-full max-w-md shadow-2xl border border-gray-100 space-y-5 animate-in zoom-in-95 duration-150">
            {/* Header Icon & Title */}
            <div className="text-center space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto shadow-xs">
                <AlertTriangle className="w-7 h-7" />
              </div>
              <h3 className="text-xl font-extrabold text-gray-900 tracking-tight">
                Permanently Delete User?
              </h3>
              <p className="text-xs text-gray-500 max-w-sm mx-auto leading-relaxed">
                This will permanently purge this user's account and all linked records from the database. This action <strong className="text-rose-600 font-bold">cannot be undone</strong>.
              </p>
            </div>

            {/* Target Account Summary Card */}
            <div className="bg-gray-50 border border-gray-200/80 rounded-2xl p-4 text-xs space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-gray-500 font-medium">User Name:</span>
                <span className="font-extrabold text-gray-900">{deleteTarget.name}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-500 font-medium">Email:</span>
                <span className="font-mono text-gray-800 font-bold">{deleteTarget.email}</span>
              </div>
              {deleteTarget.role && (
                <div className="flex justify-between items-center">
                  <span className="text-gray-500 font-medium">Assigned Role:</span>
                  <span className="font-bold uppercase text-[10px] px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-100">
                    {deleteTarget.role}
                  </span>
                </div>
              )}
            </div>

            {/* Modal Actions */}
            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="flex-1 py-2.5 px-4 bg-white border border-gray-200 text-gray-700 font-bold text-xs rounded-xl hover:bg-gray-50 transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={confirmDelete}
                className="flex-1 py-2.5 px-4 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 active:scale-95"
              >
                {deleting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4" />
                    <span>Delete Permanently</span>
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
