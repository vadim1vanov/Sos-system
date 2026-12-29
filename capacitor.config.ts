import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.biramessenger.mayaksos',
  appName: 'Маяк SOS',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  plugins: {
    SystemBars: {
      insetsHandling: 'css',
      initialViewportFitValueHint: 'cover',
      style: 'LIGHT',
    },
    LocalNotifications: {
      smallIcon: 'ic_stat_mayak',
      iconColor: '#D92D20',
      sound: 'default',
    },
  },
};

export default config;
