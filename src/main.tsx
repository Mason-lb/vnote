import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import App from './App';
import './styles.css';

if (Capacitor.isNativePlatform()) {
  void StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
  void StatusBar.setStyle({ style: Style.Light }).catch(() => {});
  void StatusBar.setBackgroundColor({ color: '#f4f0e6' }).catch(() => {});
}

const root = document.getElementById('root');
if (!root) throw new Error('vnote: missing #root element');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
