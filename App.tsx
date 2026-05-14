import React, { useEffect } from 'react';
import { AmapGeolocationWebView } from './src/components/AmapGeolocationWebView';
import { initMonitoring } from './src/lib/monitoring';
import { AppContent } from './src/app/AppContent';
import { ErrorBoundary } from './src/app/ErrorBoundary';

export default function App() {
  useEffect(() => {
    initMonitoring();
  }, []);

  return (
    <ErrorBoundary>
      <AppContent />
      <AmapGeolocationWebView />
    </ErrorBoundary>
  );
}
