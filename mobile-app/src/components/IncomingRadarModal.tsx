import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  Vibration,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import * as Speech from 'expo-speech';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  Lock,
  MapPin,
  Navigation,
  Package,
  Store,
  Wrench,
  X,
  Zap,
} from 'lucide-react-native';
import { useAuth } from '../context/AuthContext';
import { isScheduledServiceBroadcast, useRider } from '../context/RiderContext';
import { setRiderRadarModalAnnouncing } from '../context/NotificationContext';
import { COLORS } from '../constants/theme';

function calculateHaversineKm(
  lat1?: number | null,
  lon1?: number | null,
  lat2?: number | null,
  lon2?: number | null
): number | null {
  if (!lat1 || !lon1 || !lat2 || !lon2) return null;
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

function sanitizeSpeechText(raw?: string | null): string {
  if (!raw) return '';
  return String(raw)
    // Strip 4+ consecutive digits (pincodes like 500060, phone numbers, long order/ID codes)
    .replace(/\b\d{4,}\b/g, ' ')
    // Also break hyphenated/attached long digit runs like OD-1797670860981
    .replace(/\d{4,}/g, ' ')
    .replace(/[#,_\-\/]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function formatOrderSpokenDigits(orderNo?: string | null): string {
  if (!orderNo) return '';
  const digits = String(orderNo).replace(/\D/g, '');
  if (!digits) return '';
  return digits.slice(-4).split('').join(' ');
}

function formatCleanServiceSlot(raw?: string | null): string {
  if (!raw) return 'As per booking';
  const seen = new Set<string>();
  const parts = String(raw)
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)
    .filter((seg) => !/^(service\s*address|contact|whatsapp|site)\s*:/i.test(seg))
    .filter((seg) => {
      const key = seg.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  return parts.length > 0 ? parts.join(' • ') : 'As per booking';
}

function formatCleanAddress(raw?: string | null): string {
  if (!raw) return 'Customer Doorstep';
  return String(raw)
    .replace(/(-\s*\d{6})\s*,\s*\d{6}\b/g, '$1')
    .replace(/\b(\d{6})\s*,\s*\1\b/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function buildBroadcastSpeechPhrase(b: any, _idx: number, total: number): string {
  const ord = b?.order || {};
  const vendor = ord.vendor || {};
  const isSvc = ord.type === 'hvac_service';
  const earningRs = Math.round(Number(b?.deliveryFee || 50));
  const orderItems: any[] = Array.isArray(ord.items) ? ord.items : [];
  const itemCount = orderItems.reduce((s, it) => s + (Number(it.quantity) || 1), 0);
  const firstItemName = sanitizeSpeechText(orderItems[0]?.name ? String(orderItems[0].name) : '');
  const extraCount = orderItems.length > 1 ? ` and ${orderItems.length - 1} more` : '';
  const itemSummary =
    itemCount > 0
      ? `${itemCount} item${itemCount > 1 ? 's' : ''}${firstItemName ? `, ${firstItemName}${extraCount}` : ''}`
      : 'order package';
  const pickupPlace = sanitizeSpeechText(vendor.businessName || b?.pickupName) || 'store pickup';
  const dropPlace = sanitizeSpeechText(b?.dropoffName || b?.dropoffAddress || ord.deliveryLine1) || 'customer address';
  const spokenOrderSuffix = formatOrderSpokenDigits(ord.orderNumber || b?.id);
  const orderRef = spokenOrderSuffix ? `order ending in ${spokenOrderSuffix}.` : '';

  const countPrefix = total > 1 ? `You have ${total} new ride requests.` : '';

  if (isSvc) {
    return `${countPrefix} New service job alert. ${orderRef} Pay ${earningRs} rupees. Service ${sanitizeSpeechText(b?.pickupName) || 'appointment'}, at ${dropPlace}. Accept first to claim.`.replace(/\s{2,}/g, ' ').trim();
  }
  return `${countPrefix} New delivery order alert. ${orderRef} You earn ${earningRs} rupees. ${itemSummary}. Pickup from ${pickupPlace}, deliver to ${dropPlace}. Accept first to claim.`.replace(/\s{2,}/g, ' ').trim();
}

export const IncomingRadarModal: React.FC = () => {
  const navigation = useNavigation<any>();
  const { activePortal, user } = useAuth();
  const {
    incomingBroadcast,
    alertBroadcasts,
    activeDelivery,
    isOnline,
    missedOrderReason,
    profile,
    currentCoords,
    acceptOrder,
    declineOrder,
    clearMissedOrder,
  } = useRider();

  const [secondsLeft, setSecondsLeft] = useState(66);
  const [claiming, setClaiming] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [scheduledNotice, setScheduledNotice] = useState<string | null>(null);
  const [speakingOrderId, setSpeakingOrderId] = useState<string | null>(null);
  const [activeBroadcastIdx, setActiveBroadcastIdx] = useState(0);
  const missedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progressAnim = useRef(new Animated.Value(1)).current;
  const speechQueueRef = useRef<any[]>([]);
  const speechRunIdRef = useRef(0);
  const speechTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isStrictRider = activePortal === 'rider' && user?.role === 'rider';

  // Keep latest unclaimed, un-snoozed broadcasts ordered for scrollable switcher
  const queuedBroadcasts = useMemo(() => {
    const raw = Array.isArray(alertBroadcasts) ? alertBroadcasts : [];
    const list = activeDelivery ? raw.filter(isScheduledServiceBroadcast) : raw;
    if (incomingBroadcast && !list.some((b) => b.id === incomingBroadcast.id)) {
      return [incomingBroadcast, ...list];
    }
    return list;
  }, [alertBroadcasts, incomingBroadcast, activeDelivery]);
  speechQueueRef.current = queuedBroadcasts;

  const safeActiveIdx = queuedBroadcasts.length > 0 ? Math.min(activeBroadcastIdx, queuedBroadcasts.length - 1) : 0;
  useEffect(() => {
    if (activeBroadcastIdx !== safeActiveIdx) {
      setActiveBroadcastIdx(safeActiveIdx);
    }
  }, [activeBroadcastIdx, safeActiveIdx]);

  const focusedBroadcast = queuedBroadcasts[safeActiveIdx] || incomingBroadcast;

  const broadcastId = focusedBroadcast?.id;
  const ord = focusedBroadcast?.order || {};
  const vendor = ord.vendor || {};
  const isServiceJob = ord.type === 'hvac_service';
  const isUrgentReplacement = Boolean(focusedBroadcast?.pickupName?.includes('[URGENT REPLACEMENT]'));
  const slotTimeStr = formatCleanServiceSlot(ord.notes || focusedBroadcast?.pickupAddress || '');
  const cleanDropoffAddr = formatCleanAddress(focusedBroadcast?.dropoffAddress || ord.deliveryLine1 || 'Customer Doorstep');
  const isInstantMatch =
    isServiceJob &&
    (focusedBroadcast?.pickupName?.toLowerCase().includes('instant') ||
      slotTimeStr.toLowerCase().includes('instant'));
  const isScheduledServiceOffer = isServiceJob && !isInstantMatch;

  const canAnnounce = Boolean(
    broadcastId &&
      isStrictRider &&
      isOnline &&
      (!activeDelivery || isScheduledServiceOffer) &&
      !missedOrderReason &&
      !scheduledNotice &&
      queuedBroadcasts.length > 0
  );

  // Strictly isolated Rider-only Non-Overlapping Sequential + Repeating Voice & Rapido Vibration Loop
  useEffect(() => {
    let cancelled = false;
    speechRunIdRef.current += 1;
    const runId = speechRunIdRef.current;

    if (speechTimeoutRef.current) {
      clearTimeout(speechTimeoutRef.current);
      speechTimeoutRef.current = null;
    }
    Vibration.cancel();
    setSpeakingOrderId(null);
    setRiderRadarModalAnnouncing(canAnnounce);

    if (!canAnnounce) {
      Speech.stop().catch(() => {});
      return () => {
        setRiderRadarModalAnnouncing(false);
      };
    }

    // Start Rapido Captain repeating vibration pulse while broadcast alert is active
    Vibration.vibrate([0, 500, 250, 500], true);

    const speakFocused = (useDefaultLang = false) => {
      if (cancelled || speechRunIdRef.current !== runId) return;
      const q = speechQueueRef.current;
      if (!q || q.length === 0 || !focusedBroadcast?.id) return;

      setSpeakingOrderId(focusedBroadcast.id);
      const phrase = buildBroadcastSpeechPhrase(focusedBroadcast, safeActiveIdx, q.length);

      try {
        Speech.speak(phrase, {
          ...(useDefaultLang ? {} : { language: 'en-IN' }),
          pitch: 1.0,
          rate: 0.96,
          onDone: () => {
            if (cancelled || speechRunIdRef.current !== runId) return;
            speechTimeoutRef.current = setTimeout(() => {
              speakFocused(false);
            }, 5000);
          },
          onError: () => {
            if (cancelled || speechRunIdRef.current !== runId) return;
            if (!useDefaultLang) {
              speechTimeoutRef.current = setTimeout(() => {
                speakFocused(true);
              }, 200);
              return;
            }
            speechTimeoutRef.current = setTimeout(() => {
              speakFocused(false);
            }, 5000);
          },
        });
      } catch {
        if (!useDefaultLang && !cancelled && speechRunIdRef.current === runId) {
          speechTimeoutRef.current = setTimeout(() => {
            speakFocused(true);
          }, 250);
        }
      }
    };

    // Wait for native Android TTS stop() to finish + 150ms settle so new Speech.speak() is never cancelled
    Promise.resolve(Speech.stop())
      .catch(() => {})
      .finally(() => {
        if (cancelled || speechRunIdRef.current !== runId) return;
        speechTimeoutRef.current = setTimeout(() => {
          speakFocused(false);
        }, 150);
      });

    return () => {
      cancelled = true;
      speechRunIdRef.current += 1;
      setRiderRadarModalAnnouncing(false);
      if (speechTimeoutRef.current) {
        clearTimeout(speechTimeoutRef.current);
        speechTimeoutRef.current = null;
      }
      Vibration.cancel();
      Speech.stop().catch(() => {});
      setSpeakingOrderId(null);
    };
  }, [canAnnounce, broadcastId]);

  // 66-second countdown timer locked per unique broadcast ID
  useEffect(() => {
    if (!broadcastId) {
      setSecondsLeft(66);
      setClaimError(null);
      setScheduledNotice(null);
      setShowDetailsModal(false);
      progressAnim.setValue(1);
      return;
    }
    if (missedOrderReason || scheduledNotice) return;

    setSecondsLeft(66);
    progressAnim.setValue(1);
    Animated.timing(progressAnim, {
      toValue: 0,
      duration: 66000,
      useNativeDriver: false,
    }).start();

    const t = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(t);
          declineOrder(broadcastId);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [broadcastId, missedOrderReason, scheduledNotice, declineOrder, progressAnim]);

  // Auto-close "Missed Order" overlay after 3.2s just like website IncomingRadarModal
  useEffect(() => {
    if (!missedOrderReason || !broadcastId) return;
    if (missedTimerRef.current) clearTimeout(missedTimerRef.current);
    missedTimerRef.current = setTimeout(() => {
      clearMissedOrder(broadcastId);
    }, 3200);
    return () => {
      if (missedTimerRef.current) clearTimeout(missedTimerRef.current);
    };
  }, [missedOrderReason, broadcastId, clearMissedOrder]);

  const routeMetrics = useMemo(() => {
    if (!focusedBroadcast) return null;
    const riderLat = currentCoords?.lat ?? profile?.currentLat;
    const riderLng = currentCoords?.lng ?? profile?.currentLng;
    const pickupDist =
      calculateHaversineKm(
        riderLat,
        riderLng,
        focusedBroadcast.pickupLat ?? vendor.lat,
        focusedBroadcast.pickupLng ?? vendor.lng
      ) ?? 1.2;
    const dropDist =
      calculateHaversineKm(
        focusedBroadcast.pickupLat ?? vendor.lat,
        focusedBroadcast.pickupLng ?? vendor.lng,
        focusedBroadcast.dropoffLat,
        focusedBroadcast.dropoffLng
      ) ?? Number(focusedBroadcast.distanceKm || 3.2);
    const totalDist = Math.round((pickupDist + dropDist) * 10) / 10;
    const pickupMins = Math.max(2, Math.round((pickupDist / 22) * 60));
    const dropMins = Math.max(3, Math.round((dropDist / 22) * 60));
    return {
      pickupDist: pickupDist.toFixed(1),
      pickupMins,
      dropDist: dropDist.toFixed(1),
      dropMins,
      totalDist: totalDist.toFixed(1),
      totalMins: pickupMins + dropMins + 3,
    };
  }, [focusedBroadcast, currentCoords?.lat, currentCoords?.lng, profile?.currentLat, profile?.currentLng, vendor.lat, vendor.lng]);

  if (!focusedBroadcast || !routeMetrics) return null;

  const items: any[] = Array.isArray(ord.items) ? ord.items : [];
  const totalQty = items.reduce((s, it) => s + (Number(it.quantity) || 1), 0);
  const ordNo = ord.orderNumber || focusedBroadcast.id.slice(-6);
  const shortToken = String(ordNo).replace(/^OD-/, '').slice(-4) || '9786';

  const destLat = focusedBroadcast.dropoffLat || focusedBroadcast.pickupLat;
  const destLng = focusedBroadcast.dropoffLng || focusedBroadcast.pickupLng;
  const openMapsPreview = () => {
    if (destLat && destLng) {
      Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${destLat},${destLng}`);
    }
  };

  const stopVoiceAndVibrate = () => {
    speechRunIdRef.current += 1;
    if (speechTimeoutRef.current) {
      clearTimeout(speechTimeoutRef.current);
      speechTimeoutRef.current = null;
    }
    Vibration.cancel();
    Speech.stop();
    setSpeakingOrderId(null);
  };

  const handleDecline = () => {
    stopVoiceAndVibrate();
    declineOrder(focusedBroadcast.id);
  };

  const handleAccept = async () => {
    if (missedOrderReason || scheduledNotice) return;
    stopVoiceAndVibrate();
    setClaimError(null);
    setClaiming(true);
    const res = await acceptOrder(focusedBroadcast.id);
    setClaiming(false);
    if (!res.success) {
      setClaimError(res.error || 'Another nearby partner accepted this opportunity first.');
    } else if (res.isScheduled) {
      setScheduledNotice('Appointment reserved in your Scheduled Services roster! Redirecting...');
      setTimeout(() => {
        setScheduledNotice(null);
        clearMissedOrder(focusedBroadcast.id);
        navigation.navigate('Deliveries', { initialSubTab: 'scheduled_services' });
      }, 1400);
    }
  };

  const progressWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  const accentColor = isServiceJob ? '#0D9488' : '#F97316';

  return (
    <Modal visible transparent animationType="slide">
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { borderColor: accentColor }]}>
          {/* Top 66s Linear Countdown Bar */}
          <View style={styles.progressTrack}>
            <Animated.View
              style={[
                styles.progressFill,
                {
                  width: progressWidth,
                  backgroundColor: secondsLeft <= 12 ? COLORS.danger : accentColor,
                },
              ]}
            />
          </View>

          {/* Scrollable Multi-Ride Switcher Deck (When multiple rides arrive simultaneously) */}
          {queuedBroadcasts.length > 1 && (
            <View style={styles.queueBanner}>
              <Text style={styles.queueBannerTxt}>
                {queuedBroadcasts.length} live requests — scroll &amp; tap to view any ride
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.multiRideRow}
              >
                {queuedBroadcasts.map((item, idx) => {
                  const selected = idx === safeActiveIdx;
                  const itemOrd = item?.order || {};
                  const isSvc = itemOrd.type === 'hvac_service';
                  const pay = Math.round(Number(item?.deliveryFee || 50));
                  const label = itemOrd.vendor?.businessName || item?.pickupName || (isSvc ? 'Service' : 'Order');
                  return (
                    <TouchableOpacity
                      key={item.id || idx}
                      onPress={() => {
                        setClaimError(null);
                        setActiveBroadcastIdx(idx);
                      }}
                      style={[
                        styles.multiRideCard,
                        selected && { borderColor: isSvc ? '#0D9488' : '#F97316', backgroundColor: isSvc ? '#F0FDFA' : '#FFF7ED' },
                      ]}
                    >
                      <Text style={[styles.multiRideIdx, selected && { color: isSvc ? '#0F766E' : '#C2410C' }]}>
                        #{idx + 1} • ₹{pay}
                      </Text>
                      <Text style={styles.multiRideName} numberOfLines={1}>
                        {label}
                      </Text>
                      <Text style={styles.multiRideDrop} numberOfLines={1}>
                        {item?.dropoffName || item?.dropoffAddress || itemOrd.deliveryLine1 || 'Customer'}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          )}
          {isServiceJob && (
            <View
              style={[
                styles.svcModeBanner,
                { backgroundColor: isInstantMatch ? '#EA580C' : '#0F766E' },
              ]}
            >
              {isInstantMatch ? <Zap size={16} color={COLORS.white} /> : <Calendar size={16} color={COLORS.white} />}
              <View style={{ flex: 1 }}>
                <Text style={styles.svcModeKicker}>
                  {isInstantMatch ? '⚡ URGENT INSTANT MATCH' : '🗓️ ADVANCE SCHEDULED SERVICE'}
                </Text>
                <Text style={styles.svcModeSub} numberOfLines={1}>
                  {isInstantMatch
                    ? '15–30 Min Arrival • Start Navigation Upon Accept'
                    : slotTimeStr || 'Future Service Booking'}
                </Text>
              </View>
              <View style={styles.svcBadge}>
                <Text style={[styles.svcBadgeText, { color: isInstantMatch ? '#9A3412' : '#134E4A' }]}>
                  {isInstantMatch ? 'Emergency' : 'Roster'}
                </Text>
              </View>
            </View>
          )}

          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={[styles.liveDot, { backgroundColor: isUrgentReplacement ? '#EF4444' : accentColor }]} />
              {isServiceJob ? (
                <Wrench size={14} color={isUrgentReplacement ? '#B91C1C' : '#0F766E'} />
              ) : (
                <Zap size={14} color="#EA580C" />
              )}
              <Text style={[styles.headerTitle, { color: isServiceJob ? '#0F766E' : '#C2410C' }]}>
                {isServiceJob
                  ? isUrgentReplacement
                    ? 'URGENT REPLACEMENT NEEDED'
                    : 'SERVICE OPPORTUNITY'
                  : 'NEW DELIVERY OPPORTUNITY'}
              </Text>
            </View>
            <View style={styles.headerRight}>
              <View style={[styles.timerPill, secondsLeft <= 8 && styles.timerPillUrgent]}>
                <Clock size={12} color={secondsLeft <= 8 ? '#B91C1C' : '#B45309'} />
                <Text style={[styles.timerText, secondsLeft <= 8 && { color: '#B91C1C' }]}>
                  {secondsLeft}s left
                </Text>
              </View>
              <TouchableOpacity onPress={handleDecline} style={styles.closeBtn}>
                <X size={18} color={COLORS.slate} />
              </TouchableOpacity>
            </View>
          </View>

          <ScrollView style={styles.scrollBody} contentContainerStyle={{ gap: 12, paddingBottom: 8 }}>
            {/* Earnings & Trip Overview Dark Banner */}
            <View style={[styles.earnCard, { backgroundColor: isServiceJob ? '#042F2E' : '#0F172A' }]}>
              <View>
                <Text style={styles.earnLabel}>
                  {isServiceJob ? 'GUARANTEED TECHNICIAN PAY' : 'YOUR GUARANTEED EARNING'}
                </Text>
                <Text style={[styles.earnVal, { color: isServiceJob ? '#5EEAD4' : '#34D399' }]}>
                  ₹{Number(focusedBroadcast.deliveryFee || 50)}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.earnLabel}>
                  {isServiceJob ? 'SITE DISTANCE' : 'TOTAL ROUND TRIP'}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 }}>
                  <Navigation size={14} color={isServiceJob ? '#2DD4BF' : '#FB923C'} />
                  <Text style={styles.distVal}>
                    {routeMetrics.totalDist} km ({routeMetrics.totalMins} mins)
                  </Text>
                </View>
              </View>
            </View>

            {/* Service Card OR Rapido-Style 2-Leg Route Breakdown */}
            {isServiceJob ? (
              <View style={styles.svcCard}>
                <View style={styles.rowBetween}>
                  <Text style={styles.svcCardHead}>📅 SCHEDULED APPOINTMENT</Text>
                  <TouchableOpacity onPress={() => setShowDetailsModal(true)} style={styles.viewDetailsBtn}>
                    <Eye size={12} color={COLORS.white} />
                    <Text style={styles.viewDetailsTxt}>View Details</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.svcInnerCard}>
                  <Text style={styles.legName}>{focusedBroadcast.pickupName || 'Home Service'}</Text>
                  <Text style={styles.slotLine}>
                    Slot: {slotTimeStr || 'As per booking'}
                  </Text>
                  <Text style={styles.legAddr}>
                    {cleanDropoffAddr}
                  </Text>
                  <View style={styles.lockRow}>
                    <Lock size={12} color="#D97706" />
                    <Text style={styles.lockTxt}>Customer phone unlocked on acceptance</Text>
                    {destLat && destLng ? (
                      <TouchableOpacity onPress={openMapsPreview} style={styles.mapsPreviewPill}>
                        <Navigation size={11} color="#0F766E" />
                        <Text style={styles.mapsPreviewTxt}>Maps Preview</Text>
                        <ExternalLink size={10} color="#0F766E" />
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
                {!isInstantMatch && (
                  <View style={styles.advanceHint}>
                    <Text style={styles.advanceHintTxt}>
                      📌 Advance Booking: Reserving this adds it to your Scheduled Services tab. You do not need to travel immediately.
                    </Text>
                  </View>
                )}
              </View>
            ) : (
              <View style={styles.routeCard}>
                <View style={styles.rowBetween}>
                  <Text style={styles.routeKicker}>TRIP ROUTE BREAKDOWN (2-LEGS)</Text>
                  <Text style={styles.liveTag}>Live Distance</Text>
                </View>

                {/* Leg 1: Rider -> Store */}
                <View style={styles.legRow}>
                  <View style={styles.legBadge1}>
                    <Text style={styles.legNum1}>1</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.legType1}>PICKUP FROM MERCHANT</Text>
                      <Text style={styles.legDistBadge}>
                        {routeMetrics.pickupDist} km • ~{routeMetrics.pickupMins}m
                      </Text>
                    </View>
                    <Text style={styles.legName} numberOfLines={1}>
                      {vendor.businessName || focusedBroadcast.pickupName || 'Vendor Store'}
                    </Text>
                    <Text style={styles.legAddr} numberOfLines={2}>
                      {focusedBroadcast.pickupAddress || vendor.street || vendor.city || 'Store address'}
                    </Text>
                  </View>
                </View>

                <View style={styles.legConnector}>
                  <View style={styles.connectorLine} />
                  <ArrowRight size={12} color={COLORS.slate} />
                  <Text style={styles.connectorTxt}>Verify items by Order # & deliver to customer</Text>
                </View>

                {/* Leg 2: Store -> Customer */}
                <View style={styles.legRow}>
                  <View style={styles.legBadge2}>
                    <Text style={styles.legNum2}>2</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.legType2}>DELIVER TO CUSTOMER</Text>
                      <Text style={styles.legDistBadge}>
                        {routeMetrics.dropDist} km • ~{routeMetrics.dropMins}m
                      </Text>
                    </View>
                    <Text style={styles.legName} numberOfLines={1}>
                      {focusedBroadcast.dropoffName || 'Customer Doorstep'}
                    </Text>
                    <Text style={styles.legAddr} numberOfLines={2}>
                      {focusedBroadcast.dropoffAddress || ord.deliveryLine1 || 'Customer address'}
                    </Text>
                    <View style={styles.lockRow}>
                      <Lock size={11} color="#D97706" />
                      <Text style={styles.lockTxt}>Contact unlocked after acceptance</Text>
                      {destLat && destLng ? (
                        <TouchableOpacity onPress={openMapsPreview} style={styles.mapsPreviewPill}>
                          <Navigation size={11} color="#047857" />
                          <Text style={[styles.mapsPreviewTxt, { color: '#047857' }]}>Maps</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>
                </View>
              </View>
            )}

            {/* Package Contents & Token Card */}
            <View style={styles.pkgCard}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 6,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
                  <Package size={14} color="#B45309" />
                  <Text style={styles.pkgTitle} numberOfLines={1}>
                    Package Contents {totalQty > 0 ? `(${totalQty} items)` : ''}
                  </Text>
                </View>
                <View style={[styles.tokenPill, { maxWidth: '100%', flexShrink: 1 }]}>
                  <Text style={styles.tokenText} numberOfLines={1} ellipsizeMode="middle">
                    Token #{shortToken} • #{ordNo}
                  </Text>
                </View>
              </View>
              {items.length > 0 ? (
                <View style={styles.itemPillsWrap}>
                  {items.map((it, idx) => (
                    <View key={it.id || idx} style={styles.itemPill}>
                      <Text style={styles.itemPillTxt}>
                        <Text style={{ fontWeight: '900', color: '#B45309' }}>{it.quantity}x </Text>
                        {it.name}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={styles.pkgEmpty}>Prepared order ready at store counter.</Text>
              )}
            </View>

            {claimError ? <Text style={styles.errBox}>{claimError}</Text> : null}
          </ScrollView>

          {/* Pinned Sticky Action Footer */}
          <View style={styles.footer}>
            <TouchableOpacity
              disabled={claiming}
              onPress={handleDecline}
              style={styles.passBtn}
            >
              <Text style={styles.passTxt}>Pass Offer</Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={claiming}
              onPress={handleAccept}
              style={[
                styles.acceptBtn,
                { backgroundColor: isServiceJob ? '#0D9488' : COLORS.quickOrange },
              ]}
            >
              {claiming ? (
                <ActivityIndicator color={COLORS.white} />
              ) : (
                <>
                  <CheckCircle2 size={16} color={COLORS.white} />
                  <Text style={styles.acceptTxt}>
                    {isInstantMatch
                      ? `ACCEPT & START (+₹${focusedBroadcast.deliveryFee})`
                      : isServiceJob
                      ? `RESERVE APPOINTMENT (+₹${focusedBroadcast.deliveryFee})`
                      : `ACCEPT DELIVERY (+₹${focusedBroadcast.deliveryFee})`}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          {/* Advance Appointment Reserved Overlay */}
          {scheduledNotice && (
            <View style={styles.reservedOverlay}>
              <View style={styles.reservedIcon}>
                <CheckCircle2 size={32} color={COLORS.white} />
              </View>
              <Text style={styles.overlayTitle}>Appointment Reserved!</Text>
              <Text style={styles.overlaySub}>{scheduledNotice}</Text>
            </View>
          )}

          {/* Missed Order / Taken by Another Partner Overlay */}
          {missedOrderReason && (
            <View style={styles.missedOverlay}>
              <View style={styles.missedIcon}>
                <Clock size={32} color="#FBBF24" />
              </View>
              <View style={styles.missedPill}>
                <Text style={styles.missedPillTxt}>OPPORTUNITY TAKEN</Text>
              </View>
              <Text style={styles.overlayTitle}>You Missed This Order</Text>
              <Text style={styles.overlaySub}>{missedOrderReason}</Text>
              <TouchableOpacity
                onPress={() => clearMissedOrder(focusedBroadcast.id)}
                style={styles.missedBtn}
              >
                <Text style={styles.missedBtnTxt}>KEEP RADAR SCANNING</Text>
              </TouchableOpacity>
              <Text style={styles.autoCloseTxt}>Auto-closing in 3s...</Text>
            </View>
          )}
        </View>
      </View>

      {/* Service Preview Modal */}
      <Modal visible={showDetailsModal} transparent animationType="fade" onRequestClose={() => setShowDetailsModal(false)}>
        <View style={styles.detailBackdrop}>
          <View style={styles.detailCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.detailTitle}>Service Job Details</Text>
              <TouchableOpacity onPress={() => setShowDetailsModal(false)}>
                <X size={18} color={COLORS.slate} />
              </TouchableOpacity>
            </View>
            <Text style={styles.detailLbl}>SERVICE</Text>
            <Text style={styles.detailVal}>{focusedBroadcast.pickupName}</Text>
            <Text style={styles.detailLbl}>SLOT</Text>
            <Text style={styles.detailVal}>{slotTimeStr || 'As per booking'}</Text>
            <Text style={styles.detailLbl}>ADDRESS</Text>
            <Text style={styles.detailVal}>{cleanDropoffAddr}</Text>
            <TouchableOpacity onPress={() => setShowDetailsModal(false)} style={styles.detailCloseBtn}>
              <Text style={styles.detailCloseTxt}>Close Preview</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.78)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderWidth: 2,
    maxHeight: '92%',
    overflow: 'hidden',
  },
  progressTrack: { height: 6, width: '100%', backgroundColor: '#F1F5F9' },
  progressFill: { height: '100%' },
  svcModeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  svcModeKicker: { color: 'rgba(255,255,255,0.85)', fontSize: 10, fontWeight: '900' },
  svcModeSub: { color: COLORS.white, fontSize: 12, fontWeight: '800' },
  svcBadge: { backgroundColor: COLORS.white, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99 },
  svcBadgeText: { fontSize: 10, fontWeight: '900' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 },
  liveDot: { width: 9, height: 9, borderRadius: 5 },
  headerTitle: { fontSize: 11.5, fontWeight: '900', letterSpacing: 0.4 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  timerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
  },
  timerPillUrgent: { backgroundColor: '#FEF2F2', borderColor: '#FCA5A5' },
  timerText: { fontSize: 11.5, fontWeight: '900', color: '#B45309' },
  closeBtn: { padding: 4 },
  scrollBody: { paddingHorizontal: 14, paddingTop: 12 },
  earnCard: {
    borderRadius: 18,
    padding: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  earnLabel: { color: '#94A3B8', fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  earnVal: { fontSize: 28, fontWeight: '900', marginTop: 2 },
  distVal: { color: COLORS.white, fontSize: 13.5, fontWeight: '800' },
  routeCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 18,
    padding: 13,
    gap: 8,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  routeKicker: { fontSize: 10, fontWeight: '900', color: COLORS.slate, letterSpacing: 0.5 },
  liveTag: { fontSize: 10, fontWeight: '800', color: COLORS.quickOrange },
  legRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  legBadge1: {
    width: 28,
    height: 28,
    borderRadius: 9,
    backgroundColor: '#FFEDD5',
    borderWidth: 1,
    borderColor: '#FDBA74',
    alignItems: 'center',
    justifyContent: 'center',
  },
  legNum1: { fontSize: 12, fontWeight: '900', color: '#C2410C' },
  legBadge2: {
    width: 28,
    height: 28,
    borderRadius: 9,
    backgroundColor: '#D1FAE5',
    borderWidth: 1,
    borderColor: '#6EE7B7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  legNum2: { fontSize: 12, fontWeight: '900', color: '#047857' },
  legType1: { fontSize: 10, fontWeight: '900', color: '#C2410C' },
  legType2: { fontSize: 10, fontWeight: '900', color: '#047857' },
  legDistBadge: {
    fontSize: 10,
    fontWeight: '900',
    color: COLORS.graphite,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  legName: { fontSize: 13.5, fontWeight: '800', color: COLORS.graphite, marginTop: 2 },
  legAddr: { fontSize: 11.5, color: COLORS.slate, marginTop: 1 },
  legConnector: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 13 },
  connectorLine: { width: 2, height: 14, backgroundColor: '#CBD5E1', marginRight: 2 },
  connectorTxt: { fontSize: 10, color: COLORS.slate, fontStyle: 'italic' },
  lockRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 5, flexWrap: 'wrap' },
  lockTxt: { fontSize: 10, color: COLORS.slate, fontWeight: '600', flex: 1 },
  mapsPreviewPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#99F6E4',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 7,
  },
  mapsPreviewTxt: { fontSize: 10, fontWeight: '800', color: '#0F766E' },
  svcCard: {
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    borderRadius: 18,
    padding: 13,
    gap: 8,
  },
  svcCardHead: { fontSize: 10.5, fontWeight: '900', color: '#115E59' },
  viewDetailsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#0D9488',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  viewDetailsTxt: { color: COLORS.white, fontSize: 10.5, fontWeight: '800' },
  svcInnerCard: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 11,
    borderWidth: 1,
    borderColor: '#CCFBF1',
    gap: 4,
  },
  slotLine: { fontSize: 12, fontWeight: '800', color: '#0F766E' },
  advanceHint: {
    backgroundColor: '#D1FAE5',
    borderRadius: 10,
    padding: 9,
  },
  advanceHintTxt: { fontSize: 11, color: '#065F46', fontWeight: '600' },
  pkgCard: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 16,
    padding: 12,
    gap: 8,
  },
  pkgTitle: { fontSize: 12, fontWeight: '800', color: '#78350F' },
  tokenPill: {
    backgroundColor: '#FED7AA',
    borderWidth: 1,
    borderColor: '#FB923C',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 7,
  },
  tokenText: { fontSize: 10, fontWeight: '900', color: '#7C2D12' },
  itemPillsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  itemPill: {
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  itemPillTxt: { fontSize: 11, fontWeight: '700', color: COLORS.graphite },
  pkgEmpty: { fontSize: 11, color: COLORS.slate, fontStyle: 'italic' },
  errBox: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    color: '#B91C1C',
    padding: 10,
    borderRadius: 10,
    fontSize: 12,
    fontWeight: '700',
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    padding: 14,
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  passBtn: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  passTxt: { fontSize: 12.5, fontWeight: '800', color: COLORS.slate },
  acceptBtn: {
    flex: 2.2,
    borderRadius: 14,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  acceptTxt: { color: COLORS.white, fontSize: 12.5, fontWeight: '900' },
  reservedOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(19, 78, 74, 0.96)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 8,
  },
  reservedIcon: {
    width: 60,
    height: 60,
    borderRadius: 18,
    backgroundColor: '#10B981',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  missedOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(2, 6, 23, 0.96)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 8,
  },
  missedIcon: {
    width: 64,
    height: 64,
    borderRadius: 22,
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
    borderWidth: 1.5,
    borderColor: 'rgba(245, 158, 11, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  missedPill: {
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.45)',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 99,
  },
  missedPillTxt: { color: '#FCD34D', fontSize: 10.5, fontWeight: '900', letterSpacing: 0.6 },
  overlayTitle: { color: COLORS.white, fontSize: 20, fontWeight: '900', textAlign: 'center' },
  overlaySub: { color: '#CBD5E1', fontSize: 12.5, textAlign: 'center', lineHeight: 18 },
  missedBtn: {
    marginTop: 12,
    width: '100%',
    backgroundColor: COLORS.quickOrange,
    paddingVertical: 13,
    borderRadius: 13,
    alignItems: 'center',
  },
  missedBtnTxt: { color: COLORS.white, fontSize: 12.5, fontWeight: '900', letterSpacing: 0.5 },
  autoCloseTxt: { color: '#94A3B8', fontSize: 11 },
  detailBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    padding: 20,
  },
  detailCard: { backgroundColor: COLORS.white, borderRadius: 20, padding: 18, gap: 6 },
  detailTitle: { fontSize: 15, fontWeight: '900', color: COLORS.graphite },
  detailLbl: { fontSize: 10, fontWeight: '900', color: COLORS.slate, marginTop: 6 },
  detailVal: { fontSize: 13, fontWeight: '700', color: COLORS.graphite },
  detailCloseBtn: {
    marginTop: 12,
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  detailCloseTxt: { fontSize: 12.5, fontWeight: '800', color: COLORS.graphite },
  queueBanner: {
    backgroundColor: '#EFF6FF',
    borderBottomWidth: 1,
    borderBottomColor: '#BFDBFE',
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  queueBannerTxt: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#1E40AF',
    marginBottom: 6,
  },
  multiRideRow: { gap: 8, paddingBottom: 2 },
  multiRideCard: {
    width: 148,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    backgroundColor: COLORS.white,
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 1,
  },
  multiRideIdx: { fontSize: 11.5, fontWeight: '900', color: COLORS.graphite },
  multiRideName: { fontSize: 11, fontWeight: '700', color: COLORS.graphite },
  multiRideDrop: { fontSize: 10, color: COLORS.slate },
});
