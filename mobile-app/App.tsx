import './src/services/backgroundLocationService';
import React, { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import * as Updates from 'expo-updates';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from './src/context/AuthContext';
import { CartProvider } from './src/context/CartContext';
import { NotificationProvider } from './src/context/NotificationContext';
import { RootNavigator } from './src/navigation/RootNavigator';

export default function App() {
  const checkingRef = useRef(false);
  const lastCheckRef = useRef(0);

  useEffect(() => {
    const checkAndApplyOta = async () => {
      if (__DEV__ || !Updates.isEnabled || checkingRef.current) return;
      const now = Date.now();
      if (now - lastCheckRef.current < 30000) return;
      checkingRef.current = true;
      lastCheckRef.current = now;
      try {
        const res = await Updates.checkForUpdateAsync();
        if (res.isAvailable) {
          await Updates.fetchUpdateAsync();
          await Updates.reloadAsync();
        }
      } catch {
        // Offline or transient network error — keep running current bundle safely
      } finally {
        checkingRef.current = false;
      }
    };

    checkAndApplyOta();
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        checkAndApplyOta();
      }
    });
    return () => sub.remove();
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <AuthProvider>
        <NotificationProvider>
          <CartProvider>
            <RootNavigator />
          </CartProvider>
        </NotificationProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
