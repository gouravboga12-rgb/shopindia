import React, { useState, useEffect } from 'react';
import { AppProvider } from './context/AppContext';
import { CustomerProvider } from './context/CustomerContext';
import { useIsMobile } from './hooks/useMediaQuery';
import { DesktopApp } from './components/desktop/DesktopApp';
import { MobileApp } from './components/mobile/MobileApp';
import { AdminPortal } from './admin/AdminPortal';
import { RegionalAdminPortal } from './regional-admin/RegionalAdminPortal';
import { VendorPortal } from './vendor/VendorPortal';
import { RiderPortal } from './rider/RiderPortal';
import { ErrorBoundary } from './components/common/ErrorBoundary';

const MainLayout: React.FC = () => {
  const isMobile = useIsMobile();
  return isMobile ? <MobileApp /> : <DesktopApp />;
};

function getCleanPath(): string {
  // If legacy hash routing is present, automatically redirect to clean path
  if (window.location.hash.startsWith('#/')) {
    const clean = window.location.hash.slice(1);
    window.history.replaceState(null, '', clean);
    return clean;
  }
  return window.location.pathname;
}

function App() {
  const [pathname, setPathname] = useState(getCleanPath);

  useEffect(() => {
    const splash = document.getElementById('shopindia-splash');
    if (splash) {
      const fadeTimer = setTimeout(() => {
        splash.style.opacity = '0';
        setTimeout(() => {
          splash.remove();
        }, 360);
      }, 380);
      return () => clearTimeout(fadeTimer);
    }
  }, []);

  useEffect(() => {
    const handleLocationChange = () => setPathname(getCleanPath());
    window.addEventListener('popstate', handleLocationChange);
    window.addEventListener('shopindia:navigate', handleLocationChange);
    return () => {
      window.removeEventListener('popstate', handleLocationChange);
      window.removeEventListener('shopindia:navigate', handleLocationChange);
    };
  }, []);

  if (pathname.startsWith('/admin')) {
    return <ErrorBoundary><AdminPortal /></ErrorBoundary>;
  }

  if (pathname.startsWith('/regional-admin')) {
    return <ErrorBoundary><RegionalAdminPortal /></ErrorBoundary>;
  }

  if (pathname.startsWith('/vendor')) {
    return <ErrorBoundary><VendorPortal /></ErrorBoundary>;
  }

  if (pathname.startsWith('/rider') || pathname.startsWith('/rider-login')) {
    return <ErrorBoundary><RiderPortal /></ErrorBoundary>;
  }

  return (
    <ErrorBoundary>
      <CustomerProvider>
        <AppProvider>
          <MainLayout />
        </AppProvider>
      </CustomerProvider>
    </ErrorBoundary>
  );
}

export default App;
