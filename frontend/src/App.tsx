import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AppProvider } from './context/AppContext';
import { Toaster } from 'sonner';

// Layouts
import { PublicLayout } from './layouts/PublicLayout';
import { AuthLayout } from './layouts/AuthLayout';

// Landing Page
import { LandingPage } from './pages/landing/LandingPage';

// Auth Pages
import { LoginPage } from './pages/auth/LoginPage';
import { RegisterPage } from './pages/auth/RegisterPage';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/auth/ResetPasswordPage';

const CONSOLE_ORIGIN = (
  (import.meta.env.VITE_CONSOLE_URL as string | undefined) ?? 'http://localhost:3000'
).replace(/\/$/, '');

const APP_ROUTE_MAP: Record<string, string> = {
  '/app/overview': '/workspace',
  '/app/agents': '/workspace?section=activity',
  '/app/dealswarm': '/workspace?section=quotes',
  '/app/authority': '/trust?section=governance',
  '/app/passports': '/trust?section=governance',
  '/app/moneyguard': '/trust?section=governance',
  '/app/security': '/trust?section=ai-checks',
  '/app/escrow': '/settlement',
  '/app/proofpack': '/settlement?section=receipt',
  '/app/privacy': '/settlement?section=eligibility',
};

function ConsoleRedirect() {
  const location = useLocation();
  const targetPath = APP_ROUTE_MAP[location.pathname] ?? '/workspace';
  const targetUrl = `${CONSOLE_ORIGIN}${targetPath}`;

  useEffect(() => {
    window.location.replace(targetUrl);
  }, [targetUrl]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#1E1E24] text-sm text-[#A4A4B0]">
      Redirecting to SEYVIXA TrustOS Console…
    </div>
  );
}

export function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Routes>
          {/* Public Landing Page Route */}
          <Route element={<PublicLayout />}>
            <Route path="/" element={<LandingPage />} />
          </Route>

          {/* Authentication Pages Routes */}
          <Route element={<AuthLayout />}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
          </Route>

          {/* Bridge landing /app/* CTAs into the TrustOS Business Console (apps/web) */}
          <Route path="/app/*" element={<ConsoleRedirect />} />

          {/* Catch-all redirect */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>

        <Toaster 
          position="bottom-right" 
          richColors 
          toastOptions={{
            style: {
              background: '#FFFFFF',
              border: '1px solid #E8E8EE',
              color: '#111118',
              fontFamily: 'Inter, sans-serif',
              fontSize: '12px',
              boxShadow: '0 10px 25px -5px rgba(17, 17, 24, 0.1)',
            }
          }}
        />
      </BrowserRouter>
    </AppProvider>
  );
}

export default App;
