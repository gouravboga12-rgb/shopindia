import React from 'react';
import { Truck } from 'lucide-react';

export interface FreeDeliveryProgressBarProps {
  enabled: boolean;
  threshold: number;
  currentSubtotal: number;
  verticalLabel?: string;
  compact?: boolean;
}

export const FreeDeliveryProgressBar: React.FC<FreeDeliveryProgressBarProps> = ({
  enabled,
  threshold,
  currentSubtotal,
  verticalLabel,
  compact = false,
}) => {
  if (!enabled || !threshold || threshold <= 0 || currentSubtotal <= 0) {
    return null;
  }

  const unlocked = currentSubtotal >= threshold;
  const remaining = Math.max(0, Math.ceil(threshold - currentSubtotal));
  const pct = Math.min(100, Math.max(4, Math.round((currentSubtotal / threshold) * 100)));
  const labelPrefix = verticalLabel ? `${verticalLabel} ` : '';

  return (
    <div
      className={`w-full rounded-2xl border shadow-md transition-all select-none ${
        compact ? 'px-3.5 py-3' : 'px-4 py-3.5'
      } ${
        unlocked
          ? 'bg-gradient-to-r from-[#0F241A] to-[#132E21] border-emerald-500/35 text-white'
          : 'bg-[#15181C] border-white/10 text-white'
      }`}
    >
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Truck
            size={compact ? 14 : 16}
            className={`shrink-0 ${unlocked ? 'text-emerald-400' : 'text-amber-400'}`}
          />
          <span className={`${compact ? 'text-[11.5px]' : 'text-xs'} font-bold leading-snug`}>
            {unlocked
              ? `🎉 Free ${labelPrefix}delivery unlocked!`
              : `Add ₹${remaining.toLocaleString('en-IN')} more to unlock free ${labelPrefix}delivery`}
          </span>
        </div>

        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-black font-numbers border ${
            unlocked
              ? 'bg-emerald-400/20 border-emerald-400/40 text-emerald-300'
              : 'bg-amber-400/15 border-amber-400/35 text-amber-300'
          }`}
        >
          {unlocked ? 'FREE' : `₹${Math.round(threshold).toLocaleString('en-IN')}`}
        </span>
      </div>

      <div className="mt-2.5 h-2 w-full rounded-full bg-white/10 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-500 ${
            unlocked
              ? 'bg-gradient-to-r from-emerald-400 to-teal-300'
              : 'bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-300'
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
};
