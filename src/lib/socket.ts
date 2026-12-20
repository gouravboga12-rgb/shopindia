import { useEffect, useRef } from 'react';
import { io, Socket } from 'socket.io-client';

let socketInstance: Socket | null = null;

export function getSocket(): Socket {
  if (!socketInstance) {
    const isLocal = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    const envApiBase = (import.meta.env.VITE_API_URL || '').replace(/\/api\/?$/, '').replace(/\/$/, '');
    const socketUrl = isLocal
      ? 'http://localhost:5001'
      : (envApiBase || 'https://api.shopindia.co.in');

    socketInstance = io(socketUrl, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 20,
      reconnectionDelay: 1500,
      withCredentials: true,
    });

    socketInstance.on('connect', () => {
      console.log('⚡ Real-time WebSocket gateway connected');
      // Re-join active panel room on reconnect, prioritizing current route path
      try {
        const path = typeof window !== 'undefined' ? window.location.pathname : '';
        const adminUser = localStorage.getItem('shopindia_admin_user');
        const regUser = localStorage.getItem('shopindia_regional_admin_user');
        const vendorUser = localStorage.getItem('shopindia_vendor_user');
        const riderUser = localStorage.getItem('shopindia_rider_user');
        const custUser = localStorage.getItem('shopindia_customer_user');

        const joinVendor = () => {
          if (!vendorUser) return false;
          const u = JSON.parse(vendorUser);
          const token = localStorage.getItem('shopindia_vendor_token') || undefined;
          socketInstance?.emit('join_panel', { role: 'vendor', userId: u.id, vendorId: u.vendorId || u.id, token });
          return true;
        };
        const joinAdmin = () => {
          if (!adminUser) return false;
          const u = JSON.parse(adminUser);
          const token = localStorage.getItem('shopindia_admin_token') || undefined;
          socketInstance?.emit('join_panel', { role: 'super_admin', userId: u.id, token });
          return true;
        };
        const joinRegional = () => {
          if (!regUser) return false;
          const u = JSON.parse(regUser);
          const token = localStorage.getItem('shopindia_regional_admin_token') || undefined;
          socketInstance?.emit('join_panel', { role: 'regional_admin', userId: u.id, branchId: u.branchId, token });
          return true;
        };
        const joinRider = () => {
          if (!riderUser) return false;
          const u = JSON.parse(riderUser);
          const token = localStorage.getItem('shopindia_rider_token') || undefined;
          socketInstance?.emit('join_panel', { role: 'rider', userId: u.id, riderProfileId: u.riderProfileId || u.id, token });
          return true;
        };
        const joinCustomer = () => {
          if (!custUser) return false;
          const u = JSON.parse(custUser);
          const token = localStorage.getItem('shopindia_customer_token') || undefined;
          socketInstance?.emit('join_panel', { role: 'customer', userId: u.id, token });
          return true;
        };

        if (path.startsWith('/vendor') && joinVendor()) return;
        if (path.startsWith('/regional-admin') && joinRegional()) return;
        if (path.startsWith('/admin') && joinAdmin()) return;
        if (path.startsWith('/rider') && joinRider()) return;

        // Default fallback order
        if (joinAdmin()) return;
        if (joinRegional()) return;
        if (joinVendor()) return;
        if (joinRider()) return;
        joinCustomer();
      } catch (_) {}
    });

    socketInstance.on('connect_error', (err) => {
      console.warn('Real-time socket warning (transports fallback):', err.message);
    });
  }

  return socketInstance;
}

export function joinPanelRooms(params: {
  role?: string;
  userId?: string;
  vendorId?: string;
  riderProfileId?: string;
  branchId?: string;
  token?: string;
}) {
  const socket = getSocket();
  if (socket.connected) {
    socket.emit('join_panel', params);
  } else {
    socket.once('connect', () => {
      socket.emit('join_panel', params);
    });
  }
}

/**
 * Custom React hook for subscribing to a real-time WebSocket event.
 * Automatically cleans up listener on component unmount or dependency change.
 */
export function useSocketEvent<T = any>(
  eventName: string,
  handler: (data: T) => void,
  deps: React.DependencyList = []
) {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    const socket = getSocket();

    const listener = (data: T) => {
      if (handlerRef.current) {
        handlerRef.current(data);
      }
    };

    socket.on(eventName, listener);

    return () => {
      socket.off(eventName, listener);
    };
  }, [eventName, ...deps]);
}
