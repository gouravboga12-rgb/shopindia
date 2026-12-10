import React, { useCallback, useEffect, useState } from 'react';
import {
  AppState,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { ArrowRight, Clock, Moon, X } from 'lucide-react-native';
import { api } from '../api/client';
import { COLORS } from '../constants/theme';

export interface OperatingStatus {
  serverIstTime?: string;
  midnightBlackout?: {
    isEnabled?: boolean;
    isActive?: boolean;
    remainingSeconds?: number;
    title?: string;
    message?: string;
    resumeTime?: string;
    verticals?: string;
    start?: string;
    end?: string;
    formattedStart?: string;
    formattedEnd?: string;
  };
  fridayBreak?: {
    isEnabled?: boolean;
    isActive?: boolean;
    remainingSeconds?: number;
    title?: string;
    subtitle?: string;
    message?: string;
    resumeTime?: string;
    verticals?: string;
    start?: string;
    end?: string;
    formattedStart?: string;
    formattedEnd?: string;
  };
}

export function useOperatingStatus() {
  const [operatingStatus, setOperatingStatus] = useState<OperatingStatus | null>(null);

  const refreshOperatingStatus = useCallback(() => {
    api
      .get<any>('/api/orders/pricing-config')
      .then((res) => {
        if (res?.operatingStatus) {
          setOperatingStatus(res.operatingStatus);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    refreshOperatingStatus();
    const timer = setInterval(refreshOperatingStatus, 30000);
    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshOperatingStatus();
    });
    return () => {
      clearInterval(timer);
      appSub.remove();
    };
  }, [refreshOperatingStatus]);

  useFocusEffect(
    useCallback(() => {
      refreshOperatingStatus();
    }, [refreshOperatingStatus])
  );

  return { operatingStatus, refreshOperatingStatus };
}

export function targetsVertical(ruleVerticals: string | undefined, target: 'quick' | 'services') {
  const v = String(ruleVerticals || 'both').toLowerCase();
  return v === 'both' || v === target;
}

export function getActiveBreakState(
  status: OperatingStatus | null,
  vertical: 'quick' | 'services'
) {
  const fridayActive = Boolean(
    status?.fridayBreak?.isActive && targetsVertical(status.fridayBreak.verticals, vertical)
  );
  const midnightActive = Boolean(
    !fridayActive &&
      status?.midnightBlackout?.isActive &&
      targetsVertical(status.midnightBlackout.verticals, vertical)
  );
  return {
    isShuttersDown: fridayActive || midnightActive,
    isFridayBreak: fridayActive,
    isMidnight: midnightActive,
  };
}

function parseTimeRangeToMinutes(slotLabel: string): { startMin: number; endMin: number } | null {
  const part = String(slotLabel || '').split('-')[0]?.trim();
  const match = part?.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!match) return null;
  let h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  const period = match[3].toUpperCase();
  if (period === 'PM' && h < 12) h += 12;
  if (period === 'AM' && h === 12) h = 0;
  const startMin = h * 60 + m;
  return { startMin, endMin: startMin + 60 };
}

function isSelectedDayFriday(dayLabel: string): boolean {
  const d = new Date();
  const lower = String(dayLabel || '').toLowerCase();
  if (lower.includes('tomorrow')) {
    d.setDate(d.getDate() + 1);
  } else if (lower.includes('2 days')) {
    d.setDate(d.getDate() + 2);
  }
  return d.getDay() === 5;
}

/**
 * Validates whether a requested service day & time slot overlaps Friday Break or Midnight Blackout.
 */
export function getServiceSlotConflict(
  status: OperatingStatus | null,
  dayLabel: string,
  slotLabel: string
): { hasConflict: boolean; reason: string; windowLabel: string } {
  if (!status) return { hasConflict: false, reason: '', windowLabel: '' };
  const parsed = parseTimeRangeToMinutes(slotLabel);
  if (!parsed) return { hasConflict: false, reason: '', windowLabel: '' };

  if (
    status.fridayBreak?.isEnabled &&
    targetsVertical(status.fridayBreak.verticals, 'services') &&
    isSelectedDayFriday(dayLabel)
  ) {
    const [fsH, fsM] = (status.fridayBreak.start || '12:00').split(':').map(Number);
    const [feH, feM] = (status.fridayBreak.end || '14:00').split(':').map(Number);
    const fStart = (fsH || 12) * 60 + (fsM || 0);
    const fEnd = (feH || 14) * 60 + (feM || 0);
    if (parsed.startMin >= fStart && parsed.startMin < fEnd) {
      return {
        hasConflict: true,
        reason: status.fridayBreak.title || 'Friday Prayer Break',
        windowLabel: `${status.fridayBreak.formattedStart || '12:00 PM'} – ${status.fridayBreak.formattedEnd || '2:00 PM'}`,
      };
    }
  }

  if (
    status.midnightBlackout?.isEnabled &&
    targetsVertical(status.midnightBlackout.verticals, 'services')
  ) {
    const [msH, msM] = (status.midnightBlackout.start || '23:00').split(':').map(Number);
    const [meH, meM] = (status.midnightBlackout.end || '07:00').split(':').map(Number);
    const mStart = (msH || 23) * 60 + (msM || 0);
    const mEnd = (meH || 7) * 60 + (meM || 0);
    const inBlackout =
      mStart > mEnd
        ? parsed.startMin >= mStart || parsed.startMin < mEnd
        : parsed.startMin >= mStart && parsed.startMin < mEnd;
    if (inBlackout) {
      return {
        hasConflict: true,
        reason: status.midnightBlackout.title || 'Overnight Closure',
        windowLabel: `${status.midnightBlackout.formattedStart || '11:00 PM'} – ${status.midnightBlackout.formattedEnd || '7:00 AM'}`,
      };
    }
  }

  return { hasConflict: false, reason: '', windowLabel: '' };
}

export const OperatingShuttersBanner: React.FC<{
  status: OperatingStatus | null;
  vertical: 'quick' | 'services';
  onPress: () => void;
}> = ({ status, vertical, onPress }) => {
  const { isShuttersDown, isFridayBreak } = getActiveBreakState(status, vertical);
  if (!isShuttersDown) return null;

  const title = isFridayBreak
    ? status?.fridayBreak?.title || 'Friday Prayer Break'
    : status?.midnightBlackout?.title || 'Closed for the day!';

  return (
    <TouchableOpacity activeOpacity={0.9} onPress={onPress} style={styles.banner}>
      <View style={styles.bannerIcon}>
        <Text style={{ fontSize: 18 }}>{isFridayBreak ? '🕌' : '🔒'}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <View style={styles.bannerTag}>
          <Text style={styles.bannerTagTxt}>
            {isFridayBreak ? 'FRIDAY BREAK' : 'CLOSED FOR THE NIGHT'}
          </Text>
        </View>
        <Text style={styles.bannerTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.bannerSub} numberOfLines={1}>
          Ordering paused • Tap to see reopening time
        </Text>
      </View>
      <ArrowRight size={16} color="#FBBF24" />
    </TouchableOpacity>
  );
};

export const OperatingHoursModal: React.FC<{
  visible: boolean;
  onClose: () => void;
  status: OperatingStatus | null;
  vertical?: 'quick' | 'services';
}> = ({ visible, onClose, status, vertical = 'quick' }) => {
  const { isFridayBreak, isMidnight } = getActiveBreakState(status, vertical);
  const initialSeconds = isFridayBreak
    ? Number(status?.fridayBreak?.remainingSeconds || 0)
    : Number(status?.midnightBlackout?.remainingSeconds || 0);

  const [secondsLeft, setSecondsLeft] = useState(Math.max(0, initialSeconds));

  useEffect(() => {
    setSecondsLeft(Math.max(0, initialSeconds));
  }, [initialSeconds, isFridayBreak, visible]);

  useEffect(() => {
    if (!visible || secondsLeft <= 0) return;
    const t = setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [visible, secondsLeft]);

  if (!visible || !status || (!isFridayBreak && !isMidnight)) return null;

  const pad = (n: number) => String(n).padStart(2, '0');
  const hh = Math.floor(secondsLeft / 3600);
  const mm = Math.floor((secondsLeft % 3600) / 60);
  const ss = secondsLeft % 60;
  const countdown = `${pad(hh)}:${pad(mm)}:${pad(ss)}`;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.card,
            {
              backgroundColor: isFridayBreak ? '#064E3B' : '#0F172A',
              borderColor: isFridayBreak ? '#047857' : '#334155',
            },
          ]}
        >
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <X size={18} color="#E2E8F0" />
          </TouchableOpacity>

          <View
            style={[
              styles.emblem,
              {
                backgroundColor: isFridayBreak ? '#022C22' : '#1E1B4B',
                borderColor: isFridayBreak ? '#FBBF24' : '#4338CA',
              },
            ]}
          >
            <Text style={{ fontSize: 32 }}>{isFridayBreak ? '🕌' : '🔒'}</Text>
          </View>

          <View
            style={[
              styles.badgePill,
              {
                backgroundColor: isFridayBreak ? 'rgba(251,191,36,0.18)' : 'rgba(99,102,241,0.2)',
                borderColor: isFridayBreak ? 'rgba(251,191,36,0.4)' : 'rgba(129,140,248,0.35)',
              },
            ]}
          >
            <Text style={[styles.badgeTxt, { color: isFridayBreak ? '#FCD34D' : '#A5B4FC' }]}>
              {isFridayBreak ? 'WEEKLY PRAYER OBSERVANCE' : 'NIGHT HOURS PAUSE'}
            </Text>
          </View>

          <Text style={styles.modalTitle}>
            {isFridayBreak
              ? status.fridayBreak?.title || 'Friday Prayer Break'
              : status.midnightBlackout?.title || "Closed for the day! We'll be back at 7 AM"}
          </Text>

          {isFridayBreak && (
            <Text style={styles.modalSubtitle}>
              {status.fridayBreak?.subtitle || 'Jummah Mubarak! Services temporarily paused.'}
            </Text>
          )}

          {secondsLeft > 0 && (
            <View style={styles.timerBox}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Clock size={12} color="#FBBF24" />
                <Text style={styles.timerLabel}>SERVICES RESUME IN</Text>
              </View>
              <Text style={styles.timerValue}>{countdown}</Text>
              <Text style={styles.timerResume}>
                Reopening at{' '}
                {isFridayBreak
                  ? status.fridayBreak?.resumeTime || status.fridayBreak?.formattedEnd
                  : status.midnightBlackout?.resumeTime || status.midnightBlackout?.formattedEnd}{' '}
                IST
              </Text>
            </View>
          )}

          {!secondsLeft && (
            <View style={styles.reopenPill}>
              <Moon size={13} color="#FBBF24" />
              <Text style={styles.reopenTxt}>
                Ordering reopens at{' '}
                {isFridayBreak
                  ? status.fridayBreak?.resumeTime || status.fridayBreak?.formattedEnd || '2:00 PM'
                  : status.midnightBlackout?.resumeTime || status.midnightBlackout?.formattedEnd || '6:00 AM'}{' '}
                IST
              </Text>
            </View>
          )}

          <Text style={styles.modalMsg}>
            {isFridayBreak
              ? status.fridayBreak?.message ||
                'Our deliveries and field services are on a brief pause for Friday prayers. You may continue to browse.'
              : status.midnightBlackout?.message ||
                'Our midnight operations are temporarily closed so riders and technicians can rest. Ordering reopens in the morning.'}
          </Text>

          <TouchableOpacity
            onPress={onClose}
            style={[
              styles.ctaBtn,
              { backgroundColor: isFridayBreak ? '#FBBF24' : '#4F46E5' },
            ]}
          >
            <Text style={[styles.ctaTxt, { color: isFridayBreak ? '#064E3B' : COLORS.white }]}>
              Browse Catalog & Prepare Cart
            </Text>
            <ArrowRight size={15} color={isFridayBreak ? '#064E3B' : COLORS.white} />
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.45)',
    borderRadius: 16,
    padding: 12,
  },
  bannerIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: 'rgba(245,158,11,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerTag: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(245,158,11,0.2)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    marginBottom: 2,
  },
  bannerTagTxt: { color: '#FCD34D', fontSize: 9, fontWeight: '900', letterSpacing: 0.6 },
  bannerTitle: { color: COLORS.white, fontSize: 12.5, fontWeight: '900' },
  bannerSub: { color: '#CBD5E1', fontSize: 10.5, marginTop: 1 },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    borderRadius: 24,
    padding: 22,
    alignItems: 'center',
    borderWidth: 1,
    gap: 10,
  },
  closeBtn: {
    position: 'absolute',
    top: 14,
    right: 14,
    padding: 6,
    borderRadius: 99,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  emblem: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  badgePill: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 99,
    borderWidth: 1,
  },
  badgeTxt: { fontSize: 10, fontWeight: '900', letterSpacing: 0.8 },
  modalTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: COLORS.white,
    textAlign: 'center',
  },
  modalSubtitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FCD34D',
    textAlign: 'center',
  },
  timerBox: {
    width: '100%',
    backgroundColor: 'rgba(0,0,0,0.38)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
    gap: 4,
  },
  timerLabel: { color: '#A7F3D0', fontSize: 10, fontWeight: '900', letterSpacing: 0.8 },
  timerValue: {
    color: '#FCD34D',
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: 2,
  },
  timerResume: { color: '#CBD5E1', fontSize: 11 },
  reopenPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(67,56,202,0.38)',
    borderWidth: 1,
    borderColor: 'rgba(129,140,248,0.4)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 99,
  },
  reopenTxt: { color: '#E0E7FF', fontSize: 12, fontWeight: '700' },
  modalMsg: {
    color: '#E2E8F0',
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
    marginVertical: 4,
  },
  ctaBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 14,
    paddingVertical: 13,
    marginTop: 4,
  },
  ctaTxt: { fontSize: 13, fontWeight: '900' },
});
