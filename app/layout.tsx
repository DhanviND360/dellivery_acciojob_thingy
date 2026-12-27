import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
const inter = Inter({ subsets: ['latin'], variable: '--font', display: 'swap' });
export const metadata: Metadata = { title: 'Dellivery NDR Rescue', description: 'Recover failed deliveries on chat, in the customer’s language.' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };
export default function Layout({ children }: { children: React.ReactNode }) { return <html lang="en" className={inter.variable}><body>{children}</body></html>; }
