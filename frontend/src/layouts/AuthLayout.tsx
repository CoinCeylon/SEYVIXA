import React, { useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Logo } from '../components/common/Logo';
import { ChevronDown } from 'lucide-react';

export const AuthLayout: React.FC = () => {
  const [language, setLanguage] = useState('English (US)');
  const { pathname } = useLocation();
  const isRegister = pathname.startsWith('/register');

  return (
    <div className="min-h-screen bg-[#1E1E24] text-[#F4F4F8] flex flex-col justify-between selection:bg-[#706AD6]/30 selection:text-white">
      {/* Top Bar */}
      <header className="w-full px-6 sm:px-8 py-5 flex items-center justify-between">
        <Logo variant="dark" size="sm" />

        <div className="relative">
          <button
            type="button"
            onClick={() =>
              setLanguage((prev) =>
                prev === 'English (US)' ? 'English (UK)' : 'English (US)'
              )
            }
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C4C4CC] hover:text-white transition-colors"
          >
            <span>{language}</span>
            <ChevronDown className="w-3.5 h-3.5 opacity-80" />
          </button>
        </div>
      </header>

      {/* Main Content: 2-column split on /register, centered single column on /login */}
      <main className="flex-1 flex items-center justify-center px-6 py-8">
        {isRegister ? (
          <div className="w-full max-w-[960px] mx-auto grid grid-cols-1 lg:grid-cols-12 items-center gap-12 lg:gap-16">
            {/* Left Column: Sign Up Form */}
            <div className="lg:col-span-5 flex justify-center">
              <div className="w-full max-w-[340px]">
                <Outlet />
              </div>
            </div>

            {/* Right Column: Customers Who Trust Us */}
            <div className="lg:col-span-7 flex flex-col items-center justify-center">
              <div className="w-full max-w-[480px] space-y-8">
                <div className="flex items-center gap-4">
                  <div className="h-px flex-1 bg-[#32323D]" />
                  <span className="text-[11px] font-semibold tracking-[0.12em] uppercase text-[#9A9AA6] whitespace-nowrap">
                    Customers who trust us
                  </span>
                  <div className="h-px flex-1 bg-[#32323D]" />
                </div>

                <div className="space-y-6 text-[#C8C8D2]">
                  {/* Row 1 */}
                  <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
                    <span className="text-base font-bold tracking-tight opacity-85 hover:opacity-100 transition-opacity">
                      Cardano
                    </span>
                    <span className="text-base font-medium tracking-tight opacity-85 hover:opacity-100 transition-opacity">
                      Midnight
                    </span>
                    <span className="text-base font-semibold tracking-tight opacity-85 hover:opacity-100 transition-opacity">
                      AgniX
                    </span>
                    <span className="text-base font-bold lowercase tracking-tight opacity-85 hover:opacity-100 transition-opacity">
                      blockfrost
                    </span>
                    <span className="text-sm font-bold tracking-[0.14em] uppercase opacity-85 hover:opacity-100 transition-opacity">
                      AIKEN
                    </span>
                  </div>

                  {/* Row 2 */}
                  <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
                    <span className="text-base font-serif font-semibold tracking-tight opacity-85 hover:opacity-100 transition-opacity">
                      compact
                    </span>
                    <span className="text-xs font-bold tracking-[0.12em] uppercase opacity-85 hover:opacity-100 transition-opacity">
                      TRUSTOS
                    </span>
                    <span className="text-base font-extrabold tracking-tight opacity-85 hover:opacity-100 transition-opacity">
                      cip-30
                    </span>
                    <span className="text-sm font-semibold tracking-tight opacity-85 hover:opacity-100 transition-opacity">
                      Ed25519
                    </span>
                    <span className="text-base font-bold tracking-tight opacity-85 hover:opacity-100 transition-opacity">
                      Gemini
                    </span>
                  </div>

                  {/* Row 3 */}
                  <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
                    <span className="text-sm font-medium tracking-tight opacity-85 hover:opacity-100 transition-opacity">
                      PostgreSQL
                    </span>
                    <span className="text-xs font-bold tracking-[0.12em] uppercase border border-[#6E6E7A] px-2 py-0.5 rounded-sm opacity-85 hover:opacity-100 transition-opacity">
                      INTENTGUARD
                    </span>
                    <span className="text-sm font-semibold tracking-tight opacity-85 hover:opacity-100 transition-opacity">
                      trustarena
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="w-full max-w-[340px] mx-auto">
            <Outlet />
          </div>
        )}
      </main>

      {/* Bottom spacer for vertical centering */}
      <div className="h-12" />
    </div>
  );
};
