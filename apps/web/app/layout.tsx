import type { Metadata } from 'next';
import PersistentLabels from './components/PersistentLabels';
import JourneyBar from './components/JourneyBar';
import MainNav from './components/MainNav';
import { OwnerSession } from './components/RequestForm';
import './globals.css';

export const metadata: Metadata = {
  title: 'SEYVIXA TrustOS',
  description: 'A trust layer for AI agents in SME procurement',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 font-sans antialiased">
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
            <div className="flex items-center space-x-2">
              <span className="text-xl font-bold tracking-tight text-slate-900">
                SEYVIXA <span className="text-indigo-600 font-semibold">TrustOS</span>
              </span>
            </div>
            <MainNav />
          </div>
        </header>
        <OwnerSession />

        {/* Persistent Labels from Blueprint Section 4.3 */}
        <PersistentLabels />

        {/* Workflow Stage Indicator + "you are here / next" guidance (Blueprint Section 4.3) */}
        <JourneyBar />

        <div className="mx-auto max-w-7xl">
          {children}
        </div>
      </body>
    </html>
  );
}
