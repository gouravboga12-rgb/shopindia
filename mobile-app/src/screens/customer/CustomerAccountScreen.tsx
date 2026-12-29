import React, { useState, useEffect, useCallback } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import { API_BASE, api, getStoredToken } from '../../api/client';
import { pickImageWithFallback } from '../../utils/imagePicker';
import {
  Bell,
  LogOut,
  MapPin,
  Plus,
  Headphones,
  Check,
  Heart,
  UserCheck,
  Trash2,
  LayoutDashboard,
  Lock,
  Camera,
  Package,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Edit3,
  Send,
  MessageSquare,
  HelpCircle,
  Navigation,
  Search,
  X,
  Bot,
  Clock,
} from 'lucide-react-native';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { useCart } from '../../context/CartContext';
import { resolveImageUrl } from '../../components/ProductDetailModal';
import { SwipeableNotificationRow } from '../../components/SwipeableNotificationRow';
import { isValidPhone } from '../../utils/phone';
import { COLORS } from '../../constants/theme';

type AccountSection = 'profile' | 'overview' | 'wishlist' | 'addresses' | 'notifications' | 'support';

export const CustomerAccountScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { user, isAuthenticated, isGuest, logout, updateAuthUser } = useAuth();
  const {
    notifications,
    serverNotifications,
    unreadCount,
    markAllRead,
    deleteNotification,
    clearAllNotifications,
    refreshNotifications,
    showInAppBanner,
  } = useNotifications();
  const { addToCart, clearCart } = useCart();

  const handleSignOut = () => {
    clearCart();
    logout();
  };

  const [section, setSection] = useState<AccountSection>(
    route.params?.initialSection || 'profile'
  );
  const [serverNotifs, setServerNotifs] = useState<any[]>([]);
  const [addresses, setAddresses] = useState<any[]>([]);
  const [wishlist, setWishlist] = useState<any[]>([]);
  const [recentOrders, setRecentOrders] = useState<any[]>([]);
  const [ordersCount, setOrdersCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  // Profile form (collapsed view-first matching website ProfileSettings.tsx)
  const [profName, setProfName] = useState(user?.name || '');
  const [profPhone, setProfPhone] = useState(user?.phone || '');
  const [profAvatar, setProfAvatar] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [isEditingProfile, setIsEditingProfile] = useState(false);

  // Password form (collapsed until Change tapped)
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [isEditingPassword, setIsEditingPassword] = useState(false);

  // Add address modal
  const [addrModal, setAddrModal] = useState(false);
  const [label, setLabel] = useState('Home');
  const [line1, setLine1] = useState('');
  const [city, setCity] = useState('Hyderabad');
  const [stateName, setStateName] = useState('Telangana');
  const [pincode, setPincode] = useState('500060');
  const [addrLat, setAddrLat] = useState<number | null>(null);
  const [addrLng, setAddrLng] = useState<number | null>(null);
  const [detectingAddrGps, setDetectingAddrGps] = useState(false);
  const { detectGpsLocation, applyAddressLocation } = useCart();
  const [addrSearchQuery, setAddrSearchQuery] = useState('');
  const [addrSearchResults, setAddrSearchResults] = useState<any[]>([]);
  const [addrSearching, setAddrSearching] = useState(false);
  const [settingDefaultId, setSettingDefaultId] = useState<string | null>(null);

  useEffect(() => {
    if (!addrModal || addrSearchQuery.trim().length < 2) {
      setAddrSearchResults([]);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const t = setTimeout(async () => {
      setAddrSearching(true);
      try {
        const res = await api.get<{ results?: any[] }>(
          `/api/tracking/search-address?q=${encodeURIComponent(addrSearchQuery.trim())}`,
          { signal: controller.signal }
        );
        if (!cancelled) setAddrSearchResults(Array.isArray(res?.results) ? res.results : []);
      } catch (err: any) {
        if (!cancelled && err?.name !== 'AbortError') setAddrSearchResults([]);
      } finally {
        if (!cancelled) setAddrSearching(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
      controller.abort();
    };
  }, [addrModal, addrSearchQuery]);

  const handleSetDefaultAddress = async (addr: any) => {
    setSettingDefaultId(addr.id);
    try {
      const res = await api.put<{ ok?: boolean; address?: any; addresses?: any[] }>(
        `/api/customer/addresses/${addr.id}/default`,
        {}
      );
      if (Array.isArray(res?.addresses)) {
        setAddresses(res.addresses);
      } else {
        setAddresses((prev) => prev.map((x) => ({ ...x, isDefault: x.id === addr.id })));
      }
      const chosen = res?.address || addr;
      applyAddressLocation({
        area: chosen.line2 || chosen.line1 || chosen.city,
        city: chosen.city,
        pincode: chosen.pincode,
        latitude: chosen.latitude,
        longitude: chosen.longitude,
      });
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not update default address.');
    } finally {
      setSettingDefaultId(null);
    }
  };

  // Support Center (Full Website Support.tsx Clone incl. Chatbot)
  const [supportView, setSupportView] = useState<'chat' | 'tickets' | 'new' | 'faqs'>('chat');
  const [tickets, setTickets] = useState<any[]>([]);
  const [activeTicket, setActiveTicket] = useState<any | null>(null);
  const [ticketReply, setTicketReply] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [faqs, setFaqs] = useState<any[]>([]);
  const [expandedFaqId, setExpandedFaqId] = useState<string | null>(null);
  const [ticketCategory, setTicketCategory] = useState<string>('order_issue');
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sendingTicket, setSendingTicket] = useState(false);

  // Support Chatbot state (synced with /api/support/chat & /api/support/chat/history)
  const defaultWelcomeChat = {
    id: 'welcome',
    from: 'agent',
    senderLabel: 'ShopIndia Assistant',
    text: 'Hi! 👋 Welcome to ShopIndia Support Chat.\n\nSelect any common question below regarding Shop India (2–5 day delivery), Quick Shopping (10–20 min delivery), Services (30-day guarantee), or Refunds (2–4 business days), or ask anything directly.',
  };
  const [chatMessages, setChatMessages] = useState<
    { id?: string; from: string; senderLabel?: string; text: string; time?: string }[]
  >([defaultWelcomeChat]);
  const [chatInput, setChatInput] = useState('');
  const [chatTyping, setChatTyping] = useState(false);
  const [chatAgentConnected, setChatAgentConnected] = useState(false);
  const [chatAgentName, setChatAgentName] = useState<string | null>(null);
  const [chatSessionNumber, setChatSessionNumber] = useState<string | null>(null);
  const [selectedFaqCat, setSelectedFaqCat] = useState<string>('All');
  const chatScrollRef = React.useRef<ScrollView>(null);

  const FALLBACK_CHAT_FAQS = [
    {
      id: 'fb_shop',
      question: 'When will my Shop India order be delivered?',
      answer:
        'Standard Shop India orders are dispatched via our verified logistics partners and delivered within 2 to 5 business working days depending on your pin code.',
      category: 'Shop India',
    },
    {
      id: 'fb_quick',
      question: 'How fast is Quick Shopping delivery?',
      answer:
        'Quick Shopping grocery and food orders are delivered within 10 to 20 minutes from our nearest local dark stores and vendor hubs by dedicated express riders.',
      category: 'Quick Shopping',
    },
    {
      id: 'fb_services',
      question: 'Is there a warranty on Services repairs?',
      answer:
        'Yes! All appliance and home services booked on ShopIndia include a 30-Day Guarantee with free technician revisit for complete peace of mind.',
      category: 'Services',
    },
    {
      id: 'fb_refund',
      question: 'How long does a refund take?',
      answer:
        'Once approved, refunds are credited back to your original payment method (UPI / Cards / Netbanking) within 2 to 4 business working days.',
      category: 'Refunds & Payments',
      canRaiseTicket: true,
    },
    {
      id: 'fb_escalate',
      question: 'How do I escalate an issue?',
      answer:
        'Submit your complaint using the "+ Raise Ticket" tab. Higher-level support executives review all escalated tickets and resolve them within 2 to 4 business working days.',
      category: 'Superiors & Tickets',
      canRaiseTicket: true,
    },
  ];

  useEffect(() => {
    setProfAvatar('');
    setProfName('');
    setProfPhone('');
    setAddresses([]);
    setWishlist([]);
    setServerNotifs([]);
    setTickets([]);
    setActiveTicket(null);
    setChatMessages([defaultWelcomeChat]);
    setChatAgentConnected(false);
    setChatAgentName(null);
    setChatSessionNumber(null);
  }, [user?.id]);

  useEffect(() => {
    if (route.params?.initialSection) {
      setSection(route.params.initialSection);
    }
  }, [route.params?.initialSection]);

  const loadAccount = useCallback(async () => {
    if (!isAuthenticated || isGuest) {
      setServerNotifs([]);
      setAddresses([]);
      setWishlist([]);
      setRecentOrders([]);
      setOrdersCount(0);
      try {
        const faqsRes = await api.get<any>('/api/support/faqs').catch(() => ({ faqs: [] }));
        const rawFaqs = Array.isArray(faqsRes?.faqs) ? faqsRes.faqs : [];
        setFaqs(
          rawFaqs.map((f: any) => ({
            ...f,
            category: f.category
              ? String(f.category).replace(/glacons\s*services/gi, 'Services').replace(/glacons/gi, 'Services')
              : f.category,
            question: f.question ? String(f.question).replace(/glacons/gi, 'Services') : f.question,
            answer: f.answer ? String(f.answer).replace(/glacons/gi, 'Services') : f.answer,
          }))
        );
      } finally {
        setRefreshing(false);
      }
      return;
    }
    try {
      const [profRes, notifRes, addrRes, wishRes, ordersRes, ticketsRes, faqsRes, chatHistRes] = await Promise.all([
        api.get<any>('/api/customer/profile').catch(() => null),
        api.get<any>('/api/customer/notifications').catch(() => ({ notifications: [] })),
        api.get<any>('/api/customer/addresses').catch(() => ({ addresses: [] })),
        api.get<any>('/api/customer/wishlist').catch(() => ({ wishlist: [] })),
        api.get<any[]>('/api/orders').catch(() => []),
        api.get<any>('/api/support/tickets').catch(() => ({ tickets: [] })),
        api.get<any>('/api/support/faqs').catch(() => ({ faqs: [] })),
        api.get<any>('/api/support/chat/history').catch(() => null),
      ]);

      if (profRes?.user) {
        if (profRes.user.name) setProfName(profRes.user.name);
        if (profRes.user.phone !== undefined) setProfPhone(profRes.user.phone || '');
        if (profRes.user.avatar) setProfAvatar(profRes.user.avatar);
      }

      setServerNotifs(notifRes?.notifications || []);
      setAddresses(addrRes?.addresses || []);
      setTickets(Array.isArray(ticketsRes?.tickets) ? ticketsRes.tickets : []);
      const rawFaqs = Array.isArray(faqsRes?.faqs) ? faqsRes.faqs : [];
      const cleanedFaqs = rawFaqs.map((f: any) => ({
        ...f,
        category: f.category
          ? String(f.category).replace(/glacons\s*services/gi, 'Services').replace(/glacons/gi, 'Services')
          : f.category,
        question: f.question ? String(f.question).replace(/glacons/gi, 'Services') : f.question,
        answer: f.answer ? String(f.answer).replace(/glacons/gi, 'Services') : f.answer,
      }));
      setFaqs(cleanedFaqs);

      if (chatHistRes && Array.isArray(chatHistRes.messages) && chatHistRes.messages.length > 0) {
        setChatMessages(chatHistRes.messages);
      }
      if (chatHistRes?.isAgentConnected) {
        setChatAgentConnected(true);
        setChatAgentName(chatHistRes.agentName || 'Support Specialist');
      }
      if (chatHistRes?.sessionNumber) {
        setChatSessionNumber(chatHistRes.sessionNumber);
      }
      const wList = Array.isArray(wishRes?.wishlist)
        ? wishRes.wishlist
        : Array.isArray(wishRes)
        ? wishRes
        : [];
      setWishlist(wList);

      const ordList = Array.isArray(ordersRes)
        ? ordersRes
        : Array.isArray((ordersRes as any)?.orders)
        ? (ordersRes as any).orders
        : [];
      setOrdersCount(ordList.length);
      setRecentOrders(ordList.slice(0, 3));
    } finally {
      setRefreshing(false);
    }
  }, [isAuthenticated, isGuest]);

  useEffect(() => {
    loadAccount();
  }, [loadAccount]);

  useEffect(() => {
    if (section === 'support' && supportView === 'chat') {
      const t = setTimeout(() => chatScrollRef.current?.scrollToEnd({ animated: false }), 120);
      return () => clearTimeout(t);
    }
  }, [section, supportView]);

  const launchAvatarPicker = async (source: 'camera' | 'gallery') => {
    if (isGuest || !isAuthenticated) return;
    try {
      const asset = await pickImageWithFallback(source, {
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.45,
        base64: true,
      });
      if (!asset) return;

      const prevAvatar = profAvatar;
      if (asset.base64) {
        const dataUri = `data:${asset.mimeType || 'image/jpeg'};base64,${asset.base64}`;
        setProfAvatar(dataUri);
        const res = await api.put<{ user?: { avatar?: string } }>('/api/customer/profile', { avatar: dataUri });
        if (res?.user?.avatar) setProfAvatar(res.user.avatar);
      } else {
        setProfAvatar(asset.uri);
        const token = await getStoredToken();
        const form = new FormData();
        form.append('file', {
          uri: asset.uri,
          name: asset.fileName || `avatar_${Date.now()}.jpg`,
          type: asset.mimeType || 'image/jpeg',
        } as any);
        const upRes = await fetch(`${API_BASE}/api/customer/profile/avatar`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: form,
        });
        const json = await upRes.json().catch(() => ({}));
        if (!upRes.ok || (!json?.url && !json?.user?.avatar)) {
          setProfAvatar(prevAvatar);
          throw new Error(json?.error || `Upload failed (${upRes.status})`);
        }
        setProfAvatar(json.user?.avatar || json.url);
      }
      showInAppBanner({ title: 'Avatar Updated', body: 'Your profile photo has been saved.' });
    } catch (err: any) {
      Alert.alert('Upload Error', err?.message || 'Could not update profile photo.');
    }
  };

  const handlePickAvatar = () => {
    if (isGuest || !isAuthenticated) return;
    Alert.alert('Update Profile Photo', 'Choose photo source:', [
      { text: 'Take Photo (Camera)', onPress: () => void launchAvatarPicker('camera') },
      { text: 'Choose from Gallery', onPress: () => void launchAvatarPicker('gallery') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const handleMarkAllRead = async () => {
    markAllRead();
    if (isAuthenticated && !isGuest) {
      await api.post('/api/customer/notifications/read-all', {}).catch(() => {});
      await refreshNotifications();
      loadAccount();
    }
  };

  const handleDeleteAddress = (addrId: string) => {
    Alert.alert('Delete Address?', 'Remove this saved delivery address?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setAddresses((prev) => prev.filter((a) => a.id !== addrId));
          await api.delete(`/api/customer/addresses/${addrId}`).catch(() => {});
        },
      },
    ]);
  };

  const handleAutoPinAddress = async () => {
    setDetectingAddrGps(true);
    try {
      const loc = await detectGpsLocation();
      if (loc?.lat && loc?.lng) {
        setAddrLat(loc.lat);
        setAddrLng(loc.lng);
        const rev = await api
          .get<any>(`/api/tracking/reverse-geocode?lat=${loc.lat}&lng=${loc.lng}`)
          .catch(() => null);
        if (rev?.line1) setLine1([rev.line1, rev.line2].filter(Boolean).join(', '));
        if (rev?.city) setCity(rev.city);
        else if (loc.city) setCity(loc.city);
        if (rev?.state) setStateName(rev.state);
        if (rev?.pincode && /^\d{6}$/.test(String(rev.pincode))) setPincode(String(rev.pincode));
        else if (loc.pincode) setPincode(loc.pincode);
      } else {
        Alert.alert('GPS Unavailable', 'Enable Location Services to pin exact coordinates.');
      }
    } finally {
      setDetectingAddrGps(false);
    }
  };

  const handleSaveAddress = async () => {
    if (!line1.trim() || pincode.trim().length !== 6) {
      Alert.alert('Invalid Address', 'Please enter house/street address and a 6-digit pincode.');
      return;
    }
    try {
      await api.post('/api/customer/addresses', {
        label,
        fullName: profName || user?.name || 'Customer',
        mobile: profPhone || user?.phone || '9999999999',
        line1: line1.trim(),
        city: city.trim(),
        state: stateName.trim(),
        pincode: pincode.trim(),
        latitude: addrLat ?? undefined,
        longitude: addrLng ?? undefined,
      });
      setAddrModal(false);
      setLine1('');
      setAddrSearchQuery('');
      setAddrSearchResults([]);
      setAddrLat(null);
      setAddrLng(null);
      loadAccount();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not save address.');
    }
  };

  const handleRemoveWishlist = async (productId: string) => {
    setWishlist((prev) =>
      prev.filter((it) => (it.productId || it.product?.id || it.id) !== productId)
    );
    await api.delete(`/api/customer/wishlist/${productId}`).catch(() => {});
  };

  const handleSaveProfile = async () => {
    if (!profName.trim()) {
      Alert.alert('Required', 'Full name cannot be empty.');
      return;
    }
    if (profPhone.trim() && !isValidPhone(profPhone.trim())) {
      Alert.alert('Invalid Phone Number', 'Please enter a valid 10-digit mobile number.');
      return;
    }
    setSavingProfile(true);
    try {
      await api.put('/api/customer/profile', {
        name: profName.trim(),
        phone: profPhone.trim(),
      });
      await updateAuthUser({
        name: profName.trim(),
        phone: profPhone.trim(),
      });
      showInAppBanner({ title: 'Profile Updated', body: 'Your personal details have been saved.' });
      setIsEditingProfile(false);
      loadAccount();
    } catch (err: any) {
      Alert.alert('Profile Error', err?.message || 'Could not save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async () => {
    if (!currentPassword || newPassword.length < 6) {
      Alert.alert('Invalid Password', 'Enter current password and a new password (min 6 chars).');
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('Mismatch', 'New passwords do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      await api.post('/api/customer/profile/change-password', {
        currentPassword,
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setIsEditingPassword(false);
      showInAppBanner({ title: 'Password Updated', body: 'Your password was changed cleanly.' });
    } catch (err: any) {
      Alert.alert('Password Error', err?.message || 'Current password incorrect.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSendTicket = async () => {
    if (!subject.trim() || !message.trim()) {
      Alert.alert('Required', 'Please enter both issue subject and details.');
      return;
    }
    setSendingTicket(true);
    try {
      const payload: any = {
        subject: subject.trim(),
        category: ticketCategory,
        priority: 'medium',
        message: message.trim(),
        name: profName || user?.name,
        email: user?.email,
        phone: profPhone || user?.phone,
      };
      if (selectedOrderId) payload.orderId = selectedOrderId;

      const res = await api.post<any>('/api/support/ticket', payload);
      setSubject('');
      setMessage('');
      setSelectedOrderId('');
      showInAppBanner({
        title: `Ticket #${res?.ticket?.ticketNumber || ''} Raised`,
        body: 'Our support team received your inquiry.',
      });
      await loadAccount();
      if (res?.ticket) {
        setActiveTicket(res.ticket);
      }
      setSupportView('tickets');
    } catch (err: any) {
      Alert.alert('Support Error', err?.message || 'Could not submit ticket.');
    } finally {
      setSendingTicket(false);
    }
  };

  const handleSendSupportChat = async (
    directQuery?: string,
    instantAnswer?: string,
    canRaiseTicket?: boolean,
    _ticketSubject?: string
  ) => {
    const q = (directQuery ?? chatInput).trim();
    if (!q) return;

    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setChatMessages((prev) => [...prev, { id: `u-${Date.now()}`, from: 'me', text: q, time }]);
    if (!directQuery) setChatInput('');
    setTimeout(() => chatScrollRef.current?.scrollToEnd({ animated: true }), 80);

    if (instantAnswer) {
      let fullAnswer = instantAnswer;
      if (canRaiseTicket && !fullAnswer.includes('Raise a Support Ticket') && !fullAnswer.includes('Raise Ticket')) {
        fullAnswer += '\n\nNeed further assistance? Use the "+ Raise Ticket" tab and our team will resolve it within 2 to 4 business working days.';
      }
      setChatMessages((prev) => [
        ...prev,
        { id: `b-${Date.now()}`, from: 'agent', senderLabel: 'ShopIndia Assistant', text: fullAnswer, time },
      ]);
      setTimeout(() => chatScrollRef.current?.scrollToEnd({ animated: true }), 120);
      api.post('/api/support/chat', { query: q }).catch(() => {});
      return;
    }

    setChatTyping(true);
    try {
      const res = await api.post<any>('/api/support/chat', { query: q });
      setChatTyping(false);
      setChatMessages((prev) => [
        ...prev,
        {
          id: `b-${Date.now()}`,
          from: 'agent',
          senderLabel: res?.isEscalated ? 'Support Desk' : 'ShopIndia Assistant',
          text:
            res?.answer ||
            'Thank you for contacting ShopIndia Support. Select any common question below or raise a support ticket.',
          time: res?.time || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
      if (res?.isEscalated) {
        setChatAgentConnected(true);
        setChatAgentName('Support Specialist (Queued)');
      }
      if (res?.sessionNumber) {
        setChatSessionNumber(res.sessionNumber);
      }
    } catch {
      setChatTyping(false);
      setChatMessages((prev) => [
        ...prev,
        {
          id: `b-${Date.now()}`,
          from: 'agent',
          senderLabel: 'ShopIndia Assistant',
          text: 'Thanks for reaching out! You can choose any topic chip below or submit a ticket in the "+ Raise Ticket" tab (SLA: 2–4 business working days).',
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setTimeout(() => chatScrollRef.current?.scrollToEnd({ animated: true }), 120);
    }
  };

  const faqCategoryList = React.useMemo(() => {
    const src = faqs.length > 0 ? faqs : FALLBACK_CHAT_FAQS;
    const cats = Array.from(new Set(src.map((f: any) => f.category).filter(Boolean)));
    return ['All', ...cats];
  }, [faqs]);

  const handleOpenTicket = async (ticket: any) => {
    setActiveTicket(ticket);
    try {
      const res = await api.get<any>(`/api/support/tickets/${ticket.id || ticket.ticketNumber}`);
      if (res?.ticket) setActiveTicket(res.ticket);
    } catch {}
  };

  const handleSendTicketReply = async () => {
    if (!ticketReply.trim() || !activeTicket) return;
    const text = ticketReply.trim();
    setTicketReply('');
    setSendingReply(true);
    try {
      const res = await api.post<any>(
        `/api/support/tickets/${activeTicket.id || activeTicket.ticketNumber}/reply`,
        { text }
      );
      if (res?.ticket) {
        setActiveTicket(res.ticket);
      }
      loadAccount();
    } catch (err: any) {
      Alert.alert('Reply Error', err?.message || 'Could not send reply.');
    } finally {
      setSendingReply(false);
    }
  };

  const MENU_TABS: Array<{ id: AccountSection; label: string; icon: React.ComponentType<any> }> = [
    { id: 'profile', label: 'Profile', icon: UserCheck },
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'wishlist', label: `Wishlist (${wishlist.length})`, icon: Heart },
    { id: 'addresses', label: `Addresses (${addresses.length})`, icon: MapPin },
    { id: 'notifications', label: `Alerts (${unreadCount})`, icon: Bell },
    { id: 'support', label: 'Support', icon: Headphones },
  ];

  const effectiveServerNotifs = serverNotifs.length > 0 ? serverNotifs : serverNotifications;
  const allAlerts = [...notifications, ...effectiveServerNotifs];
  const displayName = isGuest ? 'Guest Shopper' : profName || user?.name || 'Customer';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Profile Identity Top Header matching Website DashboardSidebar + ProfileSettings */}
      <View style={styles.topBar}>
        <TouchableOpacity onPress={handlePickAvatar} style={styles.avatarWrap}>
          {profAvatar ? (
            <Image source={{ uri: profAvatar }} style={styles.avatarImg} />
          ) : (
            <Text style={styles.avatarInitial}>
              {displayName.charAt(0).toUpperCase()}
            </Text>
          )}
          {!isGuest && (
            <View style={styles.camBadge}>
              <Camera size={10} color={COLORS.white} />
            </View>
          )}
        </TouchableOpacity>

        <View style={{ flex: 1 }}>
          <Text style={styles.name} numberOfLines={1}>
            {displayName}
          </Text>
          <Text style={styles.sub} numberOfLines={1}>
            {isGuest
              ? 'Sign in for full orders & profile settings'
              : `${user?.email || ''}${profPhone ? ` • ${profPhone}` : ''}`}
          </Text>
        </View>

        <TouchableOpacity onPress={handleSignOut} style={styles.logoutBtn}>
          <LogOut size={14} color={COLORS.danger} />
          <Text style={styles.logoutText}>{isGuest ? 'Sign In' : 'Logout'}</Text>
        </TouchableOpacity>
      </View>

      {/* Website Dashboard Menu Strip */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.menuBar}
        contentContainerStyle={styles.menuRow}
      >
        {MENU_TABS.map((t) => {
          const Icon = t.icon;
          const active = section === t.id;
          return (
            <TouchableOpacity
              key={t.id}
              onPress={() => setSection(t.id)}
              style={[styles.menuPill, active && styles.menuPillActive]}
            >
              <Icon size={14} color={active ? COLORS.white : COLORS.navy} />
              <Text style={[styles.menuText, active && { color: COLORS.white }]}>{t.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadAccount();
            }}
          />
        }
      >
        {/* PROFILE TAB (Default) */}
        {section === 'profile' && (
          isGuest || !isAuthenticated ? (
            <>
              <TouchableOpacity
                activeOpacity={0.9}
                onPress={() => {
                  setSupportView('chat');
                  setSection('support');
                }}
                style={styles.supportShortcutBanner}
              >
                <View style={styles.supportShortcutLeft}>
                  <View style={styles.supportShortcutIcon}>
                    <Bot size={20} color={COLORS.white} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.supportShortcutTitle}>Contact Support &amp; Chatbot</Text>
                    <Text style={styles.supportShortcutSub}>
                      Instant AI answers, FAQs &amp; 24×7 help
                    </Text>
                  </View>
                </View>
                <View style={styles.supportShortcutCta}>
                  <Text style={styles.supportShortcutCtaTxt}>Open Chat →</Text>
                </View>
              </TouchableOpacity>

              <View style={styles.card}>
                <Text style={styles.cardTitle}>Sign In to Manage Profile</Text>
                <Text style={styles.emptyMini}>
                  Access your saved addresses, wishlist, password security, and orders.
                </Text>
                <TouchableOpacity onPress={logout} style={[styles.primaryBtn, { marginTop: 12 }]}>
                  <Text style={styles.primaryBtnText}>Sign In / Create Account</Text>
                </TouchableOpacity>
              </View>
            </>
          ) : (
            <>
              <TouchableOpacity
                activeOpacity={0.9}
                onPress={() => {
                  setSupportView('chat');
                  setSection('support');
                }}
                style={styles.supportShortcutBanner}
              >
                <View style={styles.supportShortcutLeft}>
                  <View style={styles.supportShortcutIcon}>
                    <Bot size={20} color={COLORS.white} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.supportShortcutTitle}>Contact Support &amp; Chatbot</Text>
                    <Text style={styles.supportShortcutSub}>
                      Instant AI answers, live tickets &amp; 24×7 help
                    </Text>
                  </View>
                </View>
                <View style={styles.supportShortcutCta}>
                  <Text style={styles.supportShortcutCtaTxt}>Open Chat →</Text>
                </View>
              </TouchableOpacity>

              <View style={styles.statsRow}>
                <TouchableOpacity onPress={() => navigation.navigate('Orders')} style={styles.statCard}>
                  <Text style={styles.statNum}>{ordersCount}</Text>
                  <Text style={styles.statLbl}>Orders</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setSection('wishlist')} style={styles.statCard}>
                  <Text style={styles.statNum}>{wishlist.length}</Text>
                  <Text style={styles.statLbl}>Wishlist</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setSection('addresses')} style={styles.statCard}>
                  <Text style={styles.statNum}>{addresses.length}</Text>
                  <Text style={styles.statLbl}>Addresses</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.card}>
                <View style={styles.cardHead}>
                  <View style={styles.rowTitle}>
                    <UserCheck size={16} color={COLORS.shopBlue} />
                    <Text style={styles.cardTitle}>Personal Information</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => {
                      if (isEditingProfile) {
                        setProfName(user?.name || '');
                        setProfPhone(user?.phone || '');
                      }
                      setIsEditingProfile((v) => !v);
                    }}
                    style={styles.pillEditBtn}
                  >
                    <Edit3 size={12} color={COLORS.shopBlue} />
                    <Text style={styles.pillEditTxt}>
                      {isEditingProfile ? 'Cancel' : 'Edit'}
                    </Text>
                  </TouchableOpacity>
                </View>

                {!isEditingProfile ? (
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setIsEditingProfile(true)}
                    style={styles.readOnlyBlock}
                  >
                    <View style={styles.readOnlyRow}>
                      <Text style={styles.readOnlyLbl}>Full Name</Text>
                      <Text style={styles.readOnlyVal}>{profName || user?.name || '—'}</Text>
                    </View>
                    <View style={styles.readOnlyRow}>
                      <Text style={styles.readOnlyLbl}>Email Address</Text>
                      <Text style={styles.readOnlyVal} numberOfLines={1}>
                        {user?.email || '—'}
                      </Text>
                    </View>
                    <View style={[styles.readOnlyRow, { borderBottomWidth: 0, paddingBottom: 0 }]}>
                      <Text style={styles.readOnlyLbl}>Mobile Number</Text>
                      <Text style={styles.readOnlyVal}>{profPhone || 'Add mobile number'}</Text>
                    </View>
                  </TouchableOpacity>
                ) : (
                  <>
                    <Text style={styles.fieldLabel}>Full Name</Text>
                    <TextInput
                      value={profName}
                      onChangeText={setProfName}
                      placeholder="Full Name"
                      style={styles.input}
                    />

                    <Text style={styles.fieldLabel}>Email Address</Text>
                    <TextInput
                      value={user?.email || ''}
                      editable={false}
                      style={[styles.input, { color: COLORS.slate, backgroundColor: '#F1F5F9' }]}
                    />

                    <Text style={styles.fieldLabel}>Mobile Number</Text>
                    <TextInput
                      value={profPhone}
                      onChangeText={setProfPhone}
                      placeholder="10-digit mobile number"
                      keyboardType="phone-pad"
                      style={styles.input}
                    />

                    <TouchableOpacity
                      disabled={savingProfile}
                      onPress={handleSaveProfile}
                      style={[styles.primaryBtn, { marginTop: 14 }]}
                    >
                      <Text style={styles.primaryBtnText}>
                        {savingProfile ? 'Saving...' : 'Save Profile'}
                      </Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>

              <View style={styles.card}>
                <View style={styles.cardHead}>
                  <View style={styles.rowTitle}>
                    <Lock size={16} color={COLORS.navy} />
                    <Text style={styles.cardTitle}>Password & Security</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => {
                      if (isEditingPassword) {
                        setCurrentPassword('');
                        setNewPassword('');
                        setConfirmPassword('');
                      }
                      setIsEditingPassword((v) => !v);
                    }}
                    style={styles.pillEditBtn}
                  >
                    <Text style={styles.pillEditTxt}>
                      {isEditingPassword ? 'Cancel' : 'Change'}
                    </Text>
                  </TouchableOpacity>
                </View>

                {!isEditingPassword ? (
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setIsEditingPassword(true)}
                    style={styles.securityCollapsed}
                  >
                    <View>
                      <Text style={styles.readOnlyLbl}>Account Password</Text>
                      <Text style={styles.readOnlyVal}>••••••••••••</Text>
                    </View>
                    <ChevronRight size={16} color="#94A3B8" />
                  </TouchableOpacity>
                ) : (
                  <>
                    <View style={styles.passVisRow}>
                      <Text style={styles.fieldLabel}>Update Password</Text>
                      <TouchableOpacity onPress={() => setShowPass((v) => !v)}>
                        {showPass ? (
                          <EyeOff size={16} color={COLORS.slate} />
                        ) : (
                          <Eye size={16} color={COLORS.slate} />
                        )}
                      </TouchableOpacity>
                    </View>
                    <TextInput
                      value={currentPassword}
                      onChangeText={setCurrentPassword}
                      placeholder="Current Password"
                      secureTextEntry={!showPass}
                      style={styles.input}
                    />
                    <TextInput
                      value={newPassword}
                      onChangeText={setNewPassword}
                      placeholder="New Password (min 6 characters)"
                      secureTextEntry={!showPass}
                      style={styles.input}
                    />
                    <TextInput
                      value={confirmPassword}
                      onChangeText={setConfirmPassword}
                      placeholder="Confirm New Password"
                      secureTextEntry={!showPass}
                      style={styles.input}
                    />

                    <TouchableOpacity
                      disabled={savingPassword}
                      onPress={handleChangePassword}
                      style={[styles.secondaryBtn, { marginTop: 12 }]}
                    >
                      <Text style={styles.secondaryBtnText}>
                        {savingPassword ? 'Updating...' : 'Update Password'}
                      </Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>

              <TouchableOpacity onPress={handleSignOut} style={styles.signOutCardBtn}>
                <LogOut size={16} color={COLORS.danger} />
                <Text style={styles.signOutCardText}>Logout / Switch Portal</Text>
              </TouchableOpacity>
            </>
          )
        )}

        {/* OVERVIEW TAB matching Website Overview.tsx */}
        {section === 'overview' && (
          <>
            <View style={styles.welcomeBanner}>
              <Text style={styles.welcomeTitle}>
                Welcome back, {displayName.split(' ')[0]}!
              </Text>
              <Text style={styles.welcomeSub}>
                Manage your orders, track deliveries, and discover curated products.
              </Text>
            </View>

            <View style={styles.statsRow}>
              <TouchableOpacity onPress={() => navigation.navigate('Orders')} style={styles.statCard}>
                <Text style={styles.statNum}>{ordersCount}</Text>
                <Text style={styles.statLbl}>Orders</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setSection('wishlist')} style={styles.statCard}>
                <Text style={styles.statNum}>{wishlist.length}</Text>
                <Text style={styles.statLbl}>Wishlist</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setSection('addresses')} style={styles.statCard}>
                <Text style={styles.statNum}>{addresses.length}</Text>
                <Text style={styles.statLbl}>Addresses</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.card}>
              <View style={styles.cardHead}>
                <View style={styles.rowTitle}>
                  <Package size={16} color={COLORS.shopBlue} />
                  <Text style={styles.cardTitle}>Recent Orders</Text>
                </View>
                <TouchableOpacity
                  onPress={() => navigation.navigate('Orders')}
                  style={styles.linkRow}
                >
                  <Text style={styles.linkText}>View all</Text>
                  <ChevronRight size={13} color={COLORS.shopBlue} />
                </TouchableOpacity>
              </View>
              {recentOrders.length === 0 ? (
                <Text style={styles.emptyMini}>
                  No orders placed yet. Head to ShopIndia to start shopping.
                </Text>
              ) : (
                recentOrders.map((o) => (
                  <TouchableOpacity
                    key={o.id}
                    onPress={() => navigation.navigate('Orders')}
                    style={styles.miniOrderRow}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.notifTitle} numberOfLines={1}>
                        #{o.orderNumber} • ₹{Number(o.total || 0).toLocaleString('en-IN')}
                      </Text>
                      <Text style={styles.notifBody}>
                        {String(o.status || 'placed').replace(/_/g, ' ').toUpperCase()}
                      </Text>
                    </View>
                    <ChevronRight size={15} color={COLORS.slate} />
                  </TouchableOpacity>
                ))
              )}
            </View>

            <View style={styles.card}>
              <View style={styles.cardHead}>
                <View style={styles.rowTitle}>
                  <Bell size={16} color={COLORS.navy} />
                  <Text style={styles.cardTitle}>Recent Alerts ({unreadCount})</Text>
                </View>
                <TouchableOpacity onPress={() => setSection('notifications')} style={styles.linkRow}>
                  <Text style={styles.linkText}>View all</Text>
                  <ChevronRight size={13} color={COLORS.shopBlue} />
                </TouchableOpacity>
              </View>
              {allAlerts.length === 0 ? (
                <Text style={styles.emptyMini}>No notifications yet.</Text>
              ) : (
                allAlerts.slice(0, 3).map((n, idx) => (
                  <View key={n.id || `ov-n-${idx}`} style={styles.notifRow}>
                    <Text style={styles.notifTitle}>{n.title || 'Update'}</Text>
                    <Text style={styles.notifBody} numberOfLines={1}>
                      {n.body || n.message || ''}
                    </Text>
                  </View>
                ))
              )}
            </View>
          </>
        )}

        {/* WISHLIST TAB */}
        {section === 'wishlist' && !isGuest && (
          <View style={styles.card}>
            <View style={styles.rowTitle}>
              <Heart size={16} color={COLORS.danger} />
              <Text style={styles.cardTitle}>Saved Wishlist ({wishlist.length})</Text>
            </View>
            {wishlist.length === 0 ? (
              <Text style={styles.emptyMini}>Tap the heart icon on products to save them here.</Text>
            ) : (
              wishlist.map((w: any) => {
                const prod = w.product || w;
                const pid = w.productId || prod.id;
                return (
                  <View key={pid} style={styles.wishRow}>
                    <Image
                      source={{ uri: resolveImageUrl(prod.images?.[0]?.url || prod.image) }}
                      style={styles.wishImg}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.wishTitle} numberOfLines={1}>
                        {prod.name || prod.title}
                      </Text>
                      <Text style={styles.wishPrice}>
                        ₹{Number(prod.price || 0).toLocaleString('en-IN')}
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() =>
                        addToCart({
                          id: pid,
                          title: prod.name || prod.title,
                          price: prod.price,
                          originalPrice: prod.mrp || prod.price,
                          image: prod.images?.[0]?.url || prod.image || '',
                          vertical: 'shop',
                          rating: 4.5,
                          ratingCount: 0,
                        })
                      }
                      style={styles.moveCartBtn}
                    >
                      <Text style={styles.moveCartText}>+ Cart</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => handleRemoveWishlist(pid)}>
                      <Trash2 size={15} color={COLORS.danger} />
                    </TouchableOpacity>
                  </View>
                );
              })
            )}
          </View>
        )}

        {/* ADDRESSES TAB */}
        {section === 'addresses' && !isGuest && (
          <View style={styles.card}>
            <View style={styles.cardHead}>
              <View style={styles.rowTitle}>
                <MapPin size={16} color={COLORS.shopBlue} />
                <Text style={styles.cardTitle}>Saved Addresses ({addresses.length})</Text>
              </View>
              <TouchableOpacity onPress={() => setAddrModal(true)} style={styles.addSmall}>
                <Plus size={14} color={COLORS.navy} />
                <Text style={styles.linkText}>Add</Text>
              </TouchableOpacity>
            </View>
            {addresses.length === 0 ? (
              <Text style={styles.emptyMini}>No saved delivery addresses yet.</Text>
            ) : (
              addresses.map((a) => (
                <View key={a.id} style={[styles.addrItemRow, a.isDefault && { backgroundColor: '#F0F9FF', borderRadius: 12, paddingHorizontal: 10, borderWidth: 1, borderColor: '#BFDBFE' }]}>
                  <View style={{ flex: 1 }}>
                    <View style={styles.rowTitle}>
                      <Text style={styles.addrLabel}>{a.label || 'Home'}</Text>
                      {a.isDefault && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: '#DCFCE7', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 }}>
                          <Check size={11} color={COLORS.quickGreen} />
                          <Text style={{ fontSize: 10, fontWeight: '800', color: COLORS.quickGreen }}>Default</Text>
                        </View>
                      )}
                    </View>
                    <Text style={styles.addrText}>
                      {a.line1}, {a.city} - {a.pincode}
                    </Text>
                    {!a.isDefault && (
                      <TouchableOpacity
                        disabled={settingDefaultId === a.id}
                        onPress={() => handleSetDefaultAddress(a)}
                        style={{
                          marginTop: 6,
                          alignSelf: 'flex-start',
                          backgroundColor: '#EFF6FF',
                          borderWidth: 1,
                          borderColor: '#BFDBFE',
                          paddingHorizontal: 10,
                          paddingVertical: 4,
                          borderRadius: 8,
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '800', color: COLORS.shopBlue }}>
                          {settingDefaultId === a.id ? 'Updating...' : 'Set as Default'}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                  <TouchableOpacity onPress={() => handleDeleteAddress(a.id)} style={{ padding: 6 }}>
                    <Trash2 size={15} color={COLORS.danger} />
                  </TouchableOpacity>
                </View>
              ))
            )}
          </View>
        )}

        {/* ALERTS TAB (Swipe Left/Right + Long-Press Delete + Clear All) */}
        {section === 'notifications' && (
          <View style={styles.card}>
            <View style={[styles.cardHead, { flexWrap: 'wrap', gap: 8 }]}>
              <View style={styles.rowTitle}>
                <Bell size={16} color={COLORS.navy} />
                <Text style={styles.cardTitle}>Alerts ({unreadCount})</Text>
              </View>
              {allAlerts.length > 0 && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <TouchableOpacity onPress={handleMarkAllRead}>
                    <Text style={styles.linkText}>Mark all read</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() =>
                      Alert.alert('Clear All Notifications?', 'Remove all notifications from your account?', [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Clear All',
                          style: 'destructive',
                          onPress: async () => {
                            setServerNotifs([]);
                            await clearAllNotifications();
                          },
                        },
                      ])
                    }
                  >
                    <Text style={[styles.linkText, { color: COLORS.danger }]}>Clear All</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
            {allAlerts.length === 0 ? (
              <Text style={styles.emptyMini}>You have no notifications yet.</Text>
            ) : (
              allAlerts.slice(0, 30).map((n: any, idx: number) => {
                const nid = String(n.id || '');
                const timeTxt = n.createdAt || n.timestamp
                  ? new Date(n.createdAt || n.timestamp).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : '';
                return (
                  <SwipeableNotificationRow
                    key={nid || `n-${idx}`}
                    title={n.title || 'Update'}
                    body={n.body || n.message || ''}
                    timeText={timeTxt}
                    isUnread={n.isRead === false || n.read === false}
                    accentColor={COLORS.shopBlue}
                    onDelete={() => {
                      if (!nid) return;
                      setServerNotifs((prev) => prev.filter((item) => item.id !== nid));
                      deleteNotification(nid);
                    }}
                  />
                );
              })
            )}
          </View>
        )}

        {/* SUPPORT TAB (Full Website Support.tsx Clone: My Tickets, Thread Reply, Raise Ticket, FAQs) */}
        {section === 'support' && (
          <View style={{ gap: 12 }}>
            <View style={styles.card}>
              <View style={styles.cardHead}>
                <View style={styles.rowTitle}>
                  <Headphones size={16} color={COLORS.quickGreen} />
                  <Text style={styles.cardTitle}>Support Center</Text>
                </View>
                <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.slate }}>
                  24x7 Resolution Desk
                </Text>
              </View>

              {/* Sub-navigation pills */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.supportSubTabsScroll}
              >
                {[
                  { id: 'chat' as const, label: 'Support Chat' },
                  { id: 'tickets' as const, label: `My Tickets (${tickets.length})` },
                  { id: 'new' as const, label: '+ Raise Ticket' },
                  { id: 'faqs' as const, label: 'FAQs' },
                ].map((t) => {
                  const active = supportView === t.id;
                  return (
                    <TouchableOpacity
                      key={t.id}
                      onPress={() => {
                        setSupportView(t.id);
                        if (t.id !== 'tickets') setActiveTicket(null);
                      }}
                      style={[styles.supportSubPillScroll, active && styles.supportSubPillActive]}
                    >
                      <Text style={[styles.supportSubTxt, active && { color: COLORS.white }]}>
                        {t.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>

            {/* 0. Support Chatbot (Full Website Support Chat Clone) */}
            {supportView === 'chat' && (
              <View style={styles.chatCard}>
                {/* Chat Header */}
                <View style={styles.chatHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                    <View style={styles.chatBotAvatar}>
                      <Bot size={18} color={COLORS.white} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <Text style={styles.chatHeaderTitle}>Support Chat</Text>
                        <View style={styles.chatOnlineDot} />
                        {chatSessionNumber ? (
                          <View style={styles.chatSessionPill}>
                            <Text style={styles.chatSessionTxt}>#{chatSessionNumber}</Text>
                          </View>
                        ) : null}
                      </View>
                      <Text style={styles.chatHeaderSub} numberOfLines={1}>
                        {chatAgentConnected
                          ? `Connected with ${chatAgentName || 'Specialist'}`
                          : 'Instant answers for Shop India, Quick & Services'}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.chatStatusBadge}>
                    <Text style={styles.chatStatusTxt}>
                      {chatAgentConnected ? 'Specialist' : 'Online'}
                    </Text>
                  </View>
                </View>

                {/* Messages Timeline */}
                <ScrollView
                  ref={chatScrollRef}
                  nestedScrollEnabled
                  style={styles.chatTimeline}
                  contentContainerStyle={{ gap: 10, paddingBottom: 8 }}
                  showsVerticalScrollIndicator={false}
                >
                  {chatMessages.map((m, idx) => {
                    const isMe = m.from === 'me';
                    const showTicketCta =
                      !isMe &&
                      (m.text.includes('Raise a Support Ticket') ||
                        m.text.includes('Raise Ticket') ||
                        m.text.includes('support ticket') ||
                        m.text.includes('official complaint'));
                    return (
                      <View
                        key={m.id || `cm-${idx}`}
                        style={[styles.chatBubble, isMe ? styles.chatBubbleMe : styles.chatBubbleBot]}
                      >
                        {!isMe && m.senderLabel ? (
                          <Text style={styles.chatSenderLbl}>{m.senderLabel}</Text>
                        ) : null}
                        <Text style={[styles.chatBubbleTxt, isMe && { color: COLORS.white }]}>
                          {m.text}
                        </Text>
                        {showTicketCta && (
                          <View style={styles.chatTicketCtaRow}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                              <Clock size={11} color="#4F46E5" />
                              <Text style={{ fontSize: 10, color: COLORS.slate, fontWeight: '600' }}>
                                2–4 business days SLA
                              </Text>
                            </View>
                            <TouchableOpacity
                              onPress={() => {
                                setSubject('Support Request from Chat');
                                setSupportView('new');
                              }}
                              style={styles.chatTicketCtaBtn}
                            >
                              <Text style={styles.chatTicketCtaTxt}>Raise Ticket</Text>
                            </TouchableOpacity>
                          </View>
                        )}
                        {m.time ? (
                          <Text
                            style={[
                              styles.chatTimeTxt,
                              isMe ? { color: '#DBEAFE', textAlign: 'right' } : { color: '#94A3B8' },
                            ]}
                          >
                            {m.time}
                          </Text>
                        ) : null}
                      </View>
                    );
                  })}

                  {chatTyping && (
                    <View style={styles.chatTypingPill}>
                      <ActivityIndicator size="small" color={COLORS.shopBlue} />
                      <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.slate }}>
                        Support Assistant is typing...
                      </Text>
                    </View>
                  )}
                </ScrollView>

                {/* Topic Filter Pills */}
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chatTopicStrip}
                >
                  {faqCategoryList.map((cat) => {
                    const active = selectedFaqCat === cat;
                    return (
                      <TouchableOpacity
                        key={cat}
                        onPress={() => setSelectedFaqCat(cat)}
                        style={[styles.chatTopicPill, active && styles.chatTopicPillActive]}
                      >
                        <Text style={[styles.chatTopicTxt, active && { color: COLORS.white }]}>
                          {cat}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                {/* Tappable FAQ Quick Question Chips */}
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chatFaqChipStrip}
                >
                  {(faqs.length > 0 ? faqs : FALLBACK_CHAT_FAQS)
                    .filter((f: any) => selectedFaqCat === 'All' || f.category === selectedFaqCat)
                    .map((faq: any, i: number) => (
                      <TouchableOpacity
                        key={faq.id || `cfq-${i}`}
                        onPress={() =>
                          handleSendSupportChat(
                            faq.question,
                            faq.answer,
                            faq.canRaiseTicket,
                            faq.ticketSubject
                          )
                        }
                        style={styles.chatFaqChip}
                      >
                        <Text style={styles.chatFaqChipTxt} numberOfLines={1}>
                          {faq.question}
                        </Text>
                      </TouchableOpacity>
                    ))}
                </ScrollView>

                {/* Chat Input Bar */}
                <View style={styles.chatInputBar}>
                  <TextInput
                    value={chatInput}
                    onChangeText={setChatInput}
                    onSubmitEditing={() => handleSendSupportChat()}
                    placeholder="Ask anything about orders, services..."
                    placeholderTextColor={COLORS.slate}
                    style={styles.chatTextInput}
                    returnKeyType="send"
                  />
                  <TouchableOpacity
                    disabled={!chatInput.trim() || chatTyping}
                    onPress={() => handleSendSupportChat()}
                    style={[
                      styles.chatSendBtn,
                      (!chatInput.trim() || chatTyping) && { opacity: 0.45 },
                    ]}
                  >
                    <Send size={15} color={COLORS.white} />
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* 1. My Tickets & Thread */}
            {supportView === 'tickets' && (
              activeTicket ? (
                <View style={styles.card}>
                  <View style={styles.cardHead}>
                    <TouchableOpacity
                      onPress={() => setActiveTicket(null)}
                      style={styles.backTicketBtn}
                    >
                      <Text style={styles.linkText}>← Back to Tickets</Text>
                    </TouchableOpacity>
                    <View style={styles.ticketStatusPill}>
                      <Text style={styles.ticketStatusTxt}>
                        {String(activeTicket.status || 'open').replace(/_/g, ' ').toUpperCase()}
                      </Text>
                    </View>
                  </View>

                  <Text style={[styles.cardTitle, { marginTop: 4 }]}>
                    #{activeTicket.ticketNumber} • {activeTicket.subject}
                  </Text>
                  {activeTicket.order?.orderNumber ? (
                    <Text style={{ fontSize: 11.5, color: COLORS.shopBlue, fontWeight: '700', marginTop: 2 }}>
                      Linked Order: #{activeTicket.order.orderNumber}
                    </Text>
                  ) : null}

                  <View style={styles.threadBox}>
                    {(!activeTicket.messages || activeTicket.messages.length === 0) ? (
                      <Text style={styles.emptyMini}>No conversation messages yet.</Text>
                    ) : (
                      activeTicket.messages.map((m: any, mIdx: number) => {
                        const isMine = m.senderRole === 'customer' || m.senderRole === 'user';
                        return (
                          <View
                            key={m.id || `tm-${mIdx}`}
                            style={[styles.msgBubble, isMine ? styles.msgMine : styles.msgAgent]}
                          >
                            <Text style={[styles.msgSender, isMine && { color: '#DBEAFE' }]}>
                              {isMine ? 'You' : 'Support Desk'}
                            </Text>
                            <Text style={[styles.msgText, isMine && { color: COLORS.white }]}>
                              {m.text}
                            </Text>
                          </View>
                        );
                      })
                    )}
                  </View>

                  <View style={styles.replyRow}>
                    <TextInput
                      value={ticketReply}
                      onChangeText={setTicketReply}
                      placeholder="Write a reply..."
                      style={[styles.input, { flex: 1, marginTop: 0 }]}
                    />
                    <TouchableOpacity
                      disabled={sendingReply || !ticketReply.trim()}
                      onPress={handleSendTicketReply}
                      style={[styles.replySendBtn, (!ticketReply.trim() || sendingReply) && { opacity: 0.5 }]}
                    >
                      <Send size={15} color={COLORS.white} />
                    </TouchableOpacity>
                  </View>
                </View>
              ) : (
                <View style={styles.card}>
                  <View style={styles.cardHead}>
                    <View style={styles.rowTitle}>
                      <MessageSquare size={15} color={COLORS.navy} />
                      <Text style={styles.cardTitle}>My Support Tickets</Text>
                    </View>
                    <TouchableOpacity onPress={() => setSupportView('new')}>
                      <Text style={styles.linkText}>+ New Ticket</Text>
                    </TouchableOpacity>
                  </View>
                  {tickets.length === 0 ? (
                    <View style={{ paddingVertical: 14, alignItems: 'center' }}>
                      <Text style={styles.emptyMini}>No support tickets raised yet.</Text>
                      <TouchableOpacity
                        onPress={() => setSupportView('new')}
                        style={[styles.primaryBtn, { marginTop: 12, paddingHorizontal: 18 }]}
                      >
                        <Text style={styles.primaryBtnText}>Raise a Support Ticket</Text>
                      </TouchableOpacity>
                    </View>
                  ) : (
                    tickets.map((t: any) => (
                      <TouchableOpacity
                        key={t.id}
                        onPress={() => handleOpenTicket(t)}
                        style={styles.ticketRow}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={styles.notifTitle} numberOfLines={1}>
                            #{t.ticketNumber} • {t.subject}
                          </Text>
                          <Text style={styles.notifBody} numberOfLines={1}>
                            {String(t.category || 'other').replace(/_/g, ' ')} •{' '}
                            {new Date(t.createdAt).toLocaleDateString()}
                          </Text>
                        </View>
                        <View style={styles.ticketStatusPill}>
                          <Text style={styles.ticketStatusTxt}>
                            {String(t.status || 'open').replace(/_/g, ' ').toUpperCase()}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    ))
                  )}
                </View>
              )
            )}

            {/* 2. Raise New Ticket */}
            {supportView === 'new' && (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Raise a Support Ticket</Text>
                <Text style={styles.fieldLabel}>Issue Category</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipScroll}>
                  {[
                    { id: 'order_issue', label: 'Order Issue' },
                    { id: 'delivery', label: 'Delivery' },
                    { id: 'payment', label: 'Payment' },
                    { id: 'refund', label: 'Refund' },
                    { id: 'product', label: 'Product' },
                    { id: 'other', label: 'Other' },
                  ].map((c) => {
                    const active = ticketCategory === c.id;
                    return (
                      <TouchableOpacity
                        key={c.id}
                        onPress={() => setTicketCategory(c.id)}
                        style={[styles.catChip, active && styles.catChipActive]}
                      >
                        <Text style={[styles.catChipTxt, active && { color: COLORS.white }]}>
                          {c.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                {recentOrders.length > 0 && (
                  <>
                    <Text style={styles.fieldLabel}>Link Recent Order (Optional)</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipScroll}>
                      {recentOrders.map((o: any) => {
                        const active = selectedOrderId === o.id;
                        return (
                          <TouchableOpacity
                            key={o.id}
                            onPress={() => setSelectedOrderId(active ? '' : o.id)}
                            style={[styles.catChip, active && styles.catChipActive]}
                          >
                            <Text style={[styles.catChipTxt, active && { color: COLORS.white }]}>
                              #{o.orderNumber} (₹{Math.round(Number(o.total || 0))})
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  </>
                )}

                <Text style={styles.fieldLabel}>Subject</Text>
                <TextInput
                  value={subject}
                  onChangeText={setSubject}
                  placeholder="Brief summary of your issue"
                  style={styles.input}
                />
                <Text style={styles.fieldLabel}>Description</Text>
                <TextInput
                  value={message}
                  onChangeText={setMessage}
                  placeholder="Describe what happened..."
                  multiline
                  numberOfLines={3}
                  style={[styles.input, { height: 84, textAlignVertical: 'top' }]}
                />
                <TouchableOpacity
                  disabled={sendingTicket}
                  onPress={handleSendTicket}
                  style={[styles.primaryBtn, { marginTop: 12 }, sendingTicket && { opacity: 0.6 }]}
                >
                  <Text style={styles.primaryBtnText}>
                    {sendingTicket ? 'Submitting...' : 'Submit Support Ticket'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {/* 3. FAQs */}
            {supportView === 'faqs' && (
              <View style={styles.card}>
                <View style={styles.rowTitle}>
                  <HelpCircle size={16} color={COLORS.shopBlue} />
                  <Text style={styles.cardTitle}>Frequently Asked Questions</Text>
                </View>
                {faqs.length === 0 ? (
                  <Text style={styles.emptyMini}>Loading help topics...</Text>
                ) : (
                  faqs.map((faq: any, fIdx: number) => {
                    const fId = String(faq.id || fIdx);
                    const open = expandedFaqId === fId;
                    return (
                      <TouchableOpacity
                        key={fId}
                        onPress={() => setExpandedFaqId(open ? null : fId)}
                        style={styles.faqRow}
                      >
                        <View style={styles.cardHead}>
                          <Text style={[styles.notifTitle, { flex: 1, paddingRight: 8 }]}>
                            {faq.question}
                          </Text>
                          {open ? (
                            <ChevronUp size={15} color={COLORS.slate} />
                          ) : (
                            <ChevronDown size={15} color={COLORS.slate} />
                          )}
                        </View>
                        {open && (
                          <View style={{ marginTop: 6 }}>
                            <Text style={styles.notifBody}>{faq.answer}</Text>
                            {faq.canRaiseTicket && (
                              <TouchableOpacity
                                onPress={() => {
                                  setSubject(faq.ticketSubject || faq.question);
                                  setSupportView('new');
                                }}
                                style={{ marginTop: 6 }}
                              >
                                <Text style={styles.linkText}>Raise ticket for this issue →</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        )}
                      </TouchableOpacity>
                    );
                  })
                )}
              </View>
            )}
          </View>
        )}
      </ScrollView>

      <Modal visible={addrModal} transparent animationType="fade" onRequestClose={() => setAddrModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Add Delivery Address</Text>
            <View style={{ position: 'relative', marginBottom: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: '#BFDBFE', backgroundColor: '#F8FAFC', borderRadius: 10, paddingHorizontal: 10 }}>
                <Search size={14} color={COLORS.shopBlue} />
                <TextInput
                  value={addrSearchQuery}
                  onChangeText={setAddrSearchQuery}
                  placeholder="Search area, colony, city or pincode..."
                  style={{ flex: 1, paddingVertical: 8, fontSize: 13, color: COLORS.graphite }}
                />
                {addrSearching && <ActivityIndicator size="small" color={COLORS.shopBlue} />}
              </View>
              {addrSearchResults.length > 0 && (
                <ScrollView style={{ maxHeight: 150, marginTop: 4, borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, backgroundColor: COLORS.white }} keyboardShouldPersistTaps="handled">
                  {addrSearchResults.map((geo, idx) => (
                    <TouchableOpacity
                      key={`${geo.latitude}-${geo.longitude}-${idx}`}
                      onPress={() => {
                        setLine1(geo.line1 || [geo.road, geo.colony || geo.area].filter(Boolean).join(', ') || geo.formattedAddress || '');
                        if (geo.city || geo.district) setCity(geo.city || geo.district);
                        if (geo.state) setStateName(geo.state);
                        if (geo.pincode && /^\d{6}$/.test(String(geo.pincode))) setPincode(String(geo.pincode));
                        if (geo.latitude && geo.longitude) {
                          setAddrLat(Number(geo.latitude));
                          setAddrLng(Number(geo.longitude));
                        }
                        setAddrSearchQuery('');
                        setAddrSearchResults([]);
                      }}
                      style={{ paddingHorizontal: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#F1F5F9', flexDirection: 'row', gap: 6, alignItems: 'center' }}
                    >
                      <MapPin size={13} color={COLORS.shopBlue} />
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 12, fontWeight: '800', color: COLORS.graphite }} numberOfLines={1}>
                          {geo.area || geo.colony || geo.road || geo.city}
                        </Text>
                        <Text style={{ fontSize: 10.5, color: COLORS.slate }} numberOfLines={1}>
                          {[geo.city, geo.state, geo.pincode].filter(Boolean).join(', ')}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}
            </View>
            <TouchableOpacity
              disabled={detectingAddrGps}
              onPress={handleAutoPinAddress}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                backgroundColor: '#EFF6FF',
                borderWidth: 1,
                borderColor: '#BFDBFE',
                borderRadius: 10,
                paddingVertical: 10,
                marginBottom: 8,
              }}
            >
              {detectingAddrGps ? (
                <ActivityIndicator size="small" color={COLORS.shopBlue} />
              ) : (
                <>
                  <Navigation size={14} color={COLORS.shopBlue} />
                  <Text style={{ fontSize: 12.5, fontWeight: '800', color: COLORS.shopBlue }}>
                    {addrLat ? 'GPS Pinned ✓ (Tap to Re-detect)' : 'Pin Current GPS Location'}
                  </Text>
                </>
              )}
            </TouchableOpacity>
            <TextInput value={label} onChangeText={setLabel} placeholder="Label (Home / Work)" style={styles.input} />
            <TextInput
              value={line1}
              onChangeText={(t) => {
                setLine1(t);
                setAddrLat(null);
                setAddrLng(null);
              }}
              placeholder="House / Street / Area"
              style={styles.input}
            />
            <TextInput value={city} onChangeText={setCity} placeholder="City" style={styles.input} />
            <TextInput value={stateName} onChangeText={setStateName} placeholder="State" style={styles.input} />
            <TextInput
              value={pincode}
              onChangeText={(t) => {
                setPincode(t);
                setAddrLat(null);
                setAddrLng(null);
              }}
              placeholder="6-digit Pincode"
              keyboardType="number-pad"
              maxLength={6}
              style={styles.input}
            />
            <View style={[styles.btnRow, { marginTop: 14 }]}>
              <TouchableOpacity onPress={() => setAddrModal(false)} style={styles.secondaryBtn}>
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleSaveAddress} style={styles.primaryBtn}>
                <Text style={styles.primaryBtnText}>Save Address</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.white,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  avatarWrap: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#EFF6FF',
    borderWidth: 1.5,
    borderColor: '#BFDBFE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImg: { width: '100%', height: '100%', borderRadius: 23 },
  avatarInitial: { fontSize: 18, fontWeight: '900', color: COLORS.shopBlue },
  camBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: COLORS.shopBlue,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: COLORS.white,
  },
  name: { fontSize: 15.5, fontWeight: '900', color: COLORS.graphite },
  sub: { fontSize: 11, color: COLORS.slate, marginTop: 2 },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  logoutText: { fontSize: 11.5, fontWeight: '800', color: COLORS.danger },
  menuBar: { flexGrow: 0, backgroundColor: COLORS.white, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  menuRow: { paddingHorizontal: 12, paddingVertical: 10, gap: 8, alignItems: 'center' },
  menuPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    minHeight: 38,
    borderRadius: 99,
    backgroundColor: '#F1F5F9',
  },
  menuPillActive: { backgroundColor: COLORS.navy },
  menuText: { fontSize: 12.5, fontWeight: '800', color: COLORS.navy, lineHeight: 16, includeFontPadding: false },
  body: { padding: 14, gap: 12, paddingBottom: 30 },
  welcomeBanner: {
    backgroundColor: COLORS.navy,
    borderRadius: 18,
    padding: 18,
  },
  welcomeTitle: { fontSize: 18, fontWeight: '900', color: COLORS.white },
  welcomeSub: { fontSize: 12, color: '#BFDBFE', marginTop: 4 },
  statsRow: { flexDirection: 'row', gap: 10 },
  statCard: {
    flex: 1,
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  statNum: { fontSize: 20, fontWeight: '900', color: COLORS.navy },
  statLbl: { fontSize: 11, fontWeight: '700', color: COLORS.slate, marginTop: 2 },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  rowTitle: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  cardTitle: { fontSize: 14.5, fontWeight: '800', color: COLORS.graphite },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  linkText: { fontSize: 12, fontWeight: '800', color: COLORS.shopBlue },
  addSmall: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  fieldLabel: { fontSize: 11.5, fontWeight: '800', color: COLORS.slate, marginTop: 10 },
  btnRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  primaryBtn: { flex: 1, backgroundColor: COLORS.navy, borderRadius: 10, paddingVertical: 11, alignItems: 'center' },
  primaryBtnText: { color: COLORS.white, fontSize: 12.5, fontWeight: '800' },
  secondaryBtn: { flex: 1, borderWidth: 1, borderColor: COLORS.navy, borderRadius: 10, paddingVertical: 11, alignItems: 'center' },
  secondaryBtnText: { color: COLORS.navy, fontSize: 12.5, fontWeight: '800' },
  signOutCardBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 14,
    paddingVertical: 12,
  },
  signOutCardText: { color: COLORS.danger, fontSize: 13, fontWeight: '800' },
  miniOrderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 10,
    marginTop: 10,
  },
  notifRow: { borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 8, marginTop: 8 },
  notifTitle: { fontSize: 12.5, fontWeight: '800', color: COLORS.graphite },
  notifBody: { fontSize: 11.5, color: COLORS.slate, marginTop: 2 },
  emptyMini: { fontSize: 12, color: COLORS.slate, marginTop: 8 },
  wishRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 10,
    marginTop: 10,
  },
  wishImg: { width: 44, height: 44, borderRadius: 8, backgroundColor: '#F8FAFC' },
  wishTitle: { fontSize: 13, fontWeight: '700', color: COLORS.graphite },
  wishPrice: { fontSize: 12.5, fontWeight: '900', color: COLORS.navy },
  moveCartBtn: { backgroundColor: '#EFF6FF', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  moveCartText: { fontSize: 11.5, fontWeight: '800', color: COLORS.shopBlue },
  addrItem: { borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 8, marginTop: 8 },
  addrItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 8,
    marginTop: 8,
  },
  addrLabel: { fontSize: 12.5, fontWeight: '800', color: COLORS.navy },
  addrText: { fontSize: 12, color: COLORS.slate, marginTop: 2 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    marginTop: 6,
  },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.5)', justifyContent: 'center', padding: 20 },
  modalCard: { backgroundColor: COLORS.white, borderRadius: 20, padding: 18 },
  modalTitle: { fontSize: 16, fontWeight: '900', color: COLORS.graphite, marginBottom: 6 },
  pillEditBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  pillEditTxt: { fontSize: 11.5, fontWeight: '800', color: COLORS.shopBlue },
  readOnlyBlock: { marginTop: 4 },
  readOnlyRow: {
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  readOnlyLbl: { fontSize: 11.5, fontWeight: '700', color: COLORS.slate },
  readOnlyVal: { fontSize: 13, fontWeight: '800', color: COLORS.graphite, flexShrink: 1, textAlign: 'right' },
  securityCollapsed: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
  },
  passVisRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  supportSubTabs: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  supportSubPill: {
    flex: 1,
    backgroundColor: '#F1F5F9',
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 10,
    alignItems: 'center',
  },
  supportSubPillActive: {
    backgroundColor: COLORS.navy,
  },
  supportSubTxt: {
    fontSize: 11.5,
    fontWeight: '800',
    color: COLORS.navy,
  },
  ticketRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 10,
    marginTop: 10,
  },
  ticketStatusPill: {
    backgroundColor: '#EFF6FF',
    borderRadius: 99,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  ticketStatusTxt: { fontSize: 10, fontWeight: '800', color: COLORS.shopBlue },
  backTicketBtn: { paddingVertical: 4 },
  threadBox: { marginTop: 10, gap: 8 },
  msgBubble: {
    padding: 10,
    borderRadius: 12,
    maxWidth: '88%',
  },
  msgMine: {
    alignSelf: 'flex-end',
    backgroundColor: COLORS.navy,
  },
  msgAgent: {
    alignSelf: 'flex-start',
    backgroundColor: '#F1F5F9',
  },
  msgSender: { fontSize: 10, fontWeight: '800', color: COLORS.slate, marginBottom: 2 },
  msgText: { fontSize: 12.5, color: COLORS.graphite, lineHeight: 17 },
  replyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
  },
  replySendBtn: {
    backgroundColor: COLORS.navy,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipScroll: { gap: 8, paddingVertical: 6 },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  catChipActive: {
    backgroundColor: COLORS.navy,
    borderColor: COLORS.navy,
  },
  catChipTxt: { fontSize: 11.5, fontWeight: '800', color: COLORS.graphite },
  faqRow: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 10,
    marginTop: 10,
  },
  supportSubTabsScroll: {
    gap: 8,
    paddingTop: 6,
    paddingBottom: 2,
  },
  supportSubPillScroll: {
    backgroundColor: '#F1F5F9',
    paddingVertical: 8,
    paddingHorizontal: 13,
    borderRadius: 10,
    alignItems: 'center',
  },
  chatCard: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  chatHeader: {
    backgroundColor: '#0F2C59',
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  chatBotAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatHeaderTitle: {
    fontSize: 13,
    fontWeight: '900',
    color: COLORS.white,
  },
  chatHeaderSub: {
    fontSize: 10.5,
    color: 'rgba(255,255,255,0.75)',
    marginTop: 1,
  },
  chatOnlineDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#34D399',
  },
  chatSessionPill: {
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  chatSessionTxt: {
    fontSize: 9,
    fontWeight: '800',
    color: COLORS.white,
  },
  chatStatusBadge: {
    backgroundColor: 'rgba(52,211,153,0.2)',
    borderWidth: 1,
    borderColor: 'rgba(52,211,153,0.4)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 99,
  },
  chatStatusTxt: {
    fontSize: 10,
    fontWeight: '800',
    color: '#6EE7B7',
  },
  chatTimeline: {
    maxHeight: 320,
    minHeight: 200,
    paddingHorizontal: 12,
    paddingTop: 12,
    backgroundColor: '#F8FAFC',
  },
  chatBubble: {
    maxWidth: '86%',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  chatBubbleMe: {
    alignSelf: 'flex-end',
    backgroundColor: COLORS.shopBlue,
    borderBottomRightRadius: 4,
  },
  chatBubbleBot: {
    alignSelf: 'flex-start',
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderBottomLeftRadius: 4,
  },
  chatSenderLbl: {
    fontSize: 9.5,
    fontWeight: '900',
    color: COLORS.shopBlue,
    textTransform: 'uppercase',
    marginBottom: 3,
  },
  chatBubbleTxt: {
    fontSize: 12.5,
    color: COLORS.graphite,
    lineHeight: 18,
    fontWeight: '500',
  },
  chatTimeTxt: {
    fontSize: 9,
    marginTop: 4,
  },
  chatTicketCtaRow: {
    marginTop: 8,
    paddingTop: 7,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  chatTicketCtaBtn: {
    backgroundColor: '#0F2C59',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  chatTicketCtaTxt: {
    fontSize: 10.5,
    fontWeight: '800',
    color: COLORS.white,
  },
  chatTypingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 99,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  chatTopicStrip: {
    gap: 6,
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 6,
    backgroundColor: '#F8FAFC',
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  chatTopicPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chatTopicPillActive: {
    backgroundColor: '#0F2C59',
    borderColor: '#0F2C59',
  },
  chatTopicTxt: {
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.slate,
  },
  chatFaqChipStrip: {
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: '#F1F5F9',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  chatFaqChip: {
    maxWidth: 260,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 99,
  },
  chatFaqChipTxt: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.graphite,
  },
  chatInputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  chatTextInput: {
    flex: 1,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 99,
    paddingHorizontal: 14,
    paddingVertical: 9,
    fontSize: 12.5,
    color: COLORS.graphite,
    fontWeight: '600',
  },
  chatSendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.shopBlue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  supportShortcutBanner: {
    backgroundColor: '#0F2C59',
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  supportShortcutLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  supportShortcutIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  supportShortcutTitle: {
    fontSize: 13.5,
    fontWeight: '900',
    color: COLORS.white,
  },
  supportShortcutSub: {
    fontSize: 11,
    color: '#DBEAFE',
    marginTop: 2,
  },
  supportShortcutCta: {
    backgroundColor: COLORS.white,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  supportShortcutCtaTxt: {
    fontSize: 11,
    fontWeight: '900',
    color: '#0F2C59',
  },
});
