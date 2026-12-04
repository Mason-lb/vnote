import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.vnote.app',
  appName: 'vnote',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
    StatusBar: {
      overlaysWebView: false,
      style: 'LIGHT',
      backgroundColor: '#f4f0e6',
    },
  },
  android: {
    adjustMarginsForEdgeToEdge: 'auto',
    backgroundColor: '#f4f0e6',
  },
};

export default config;
