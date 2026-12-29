import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700-italic.css';
import '@fontsource/barlow-condensed/800-italic.css';
import './globals.css';
export const metadata = { title: 'Namma Speed: MG Road', description: 'Street racing on a map-accurate MG Road, Bengaluru' };
export const viewport = { width: 'device-width', initialScale: 1, maximumScale: 1, userScalable: false, themeColor: '#0b0a10' };
export default function Layout({ children }) { return <html lang="en"><body>{children}</body></html>; }
