import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { AlertTriangle, CheckCircle2, Info, ShieldAlert, X } from 'lucide-react';

export interface AdminConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  tone?: 'primary' | 'success' | 'warning' | 'danger';
  details?: Array<{ label: string; value: string }>;
}

interface AdminConfirmContextType {
  confirmAction: (options: AdminConfirmOptions) => Promise<boolean>;
}

const AdminConfirmContext = createContext<AdminConfirmContextType | undefined>(undefined);

export const AdminConfirmProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [options, setOptions] = useState<AdminConfirmOptions | null>(null);
  const resolverRef = useRef<((value: boolean) => void) | null>(null);

  const settle = useCallback((result: boolean) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setOptions(null);
    if (resolve) resolve(result);
  }, []);

  const confirmAction = useCallback((opts: AdminConfirmOptions): Promise<boolean> => {
    if (resolverRef.current) {
      resolverRef.current(false);
      resolverRef.current = null;
    }
    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
      setOptions(opts);
    });
  }, []);

  useEffect(() => {
    if (!options) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        settle(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [options, settle]);

  useEffect(() => {
    return () => {
      if (resolverRef.current) {
        resolverRef.current(false);
        resolverRef.current = null;
      }
    };
  }, []);

  const tone = options?.tone || 'primary';

  const toneConfig = {
    primary: {
      border: 'border-blue-100',
      badge: 'bg-blue-50 text-blue-700',
      icon: <Info className="w-5 h-5 text-blue-600 shrink-0" />,
      btn: 'bg-[#0F2C59] hover:bg-[#1a3d73] text-white',
    },
    success: {
      border: 'border-emerald-100',
      badge: 'bg-emerald-50 text-emerald-700',
      icon: <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />,
      btn: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    },
    warning: {
      border: 'border-amber-100',
      badge: 'bg-amber-50 text-amber-700',
      icon: <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0" />,
      btn: 'bg-amber-600 hover:bg-amber-700 text-white',
    },
    danger: {
      border: 'border-red-100',
      badge: 'bg-red-50 text-red-700',
      icon: <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />,
      btn: 'bg-red-600 hover:bg-red-700 text-white',
    },
  }[tone];

  return (
    <AdminConfirmContext.Provider value={{ confirmAction }}>
      {children}

      {options && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150"
          onClick={() => settle(false)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className={`bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border ${toneConfig.border} space-y-4 animate-in fade-in zoom-in-95 duration-150`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div className={`px-3 py-2 rounded-2xl flex items-center gap-2 ${toneConfig.badge}`}>
                {toneConfig.icon}
                <span className="font-bold text-sm">{options.title}</span>
              </div>
              <button
                type="button"
                onClick={() => settle(false)}
                className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer"
                aria-label="Close confirmation dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm text-gray-600 leading-relaxed whitespace-pre-line">
              {options.message}
            </p>

            {options.details && options.details.length > 0 && (
              <div className="p-3 bg-gray-50 rounded-2xl border border-gray-200 space-y-1.5 text-xs">
                {options.details.map((row, idx) => (
                  <div key={idx} className="flex items-center justify-between gap-3">
                    <span className="text-gray-500 font-medium shrink-0">{row.label}</span>
                    <span className="text-gray-900 font-bold text-right break-all">{row.value}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => settle(false)}
                className="px-4 py-2 text-xs font-semibold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-xl transition-colors cursor-pointer"
              >
                {options.cancelText || 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => settle(true)}
                className={`px-5 py-2 text-xs font-bold rounded-xl transition-colors cursor-pointer shadow-sm ${toneConfig.btn}`}
              >
                {options.confirmText || 'OK, Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminConfirmContext.Provider>
  );
};

export const useAdminConfirm = (): AdminConfirmContextType => {
  const ctx = useContext(AdminConfirmContext);
  if (!ctx) {
    throw new Error('useAdminConfirm must be used within AdminConfirmProvider');
  }
  return ctx;
};
