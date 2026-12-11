'use client';

import React, { useState } from 'react';
import Link from 'next/link';

// Wired directly to the real gateway owner login route (POST /api/auth/login, Blueprint §6.1 / T2.1).
// Never persists passwords in browser storage; sets the server-side HttpOnly SameSite=Strict sva_session cookie.
export default function LoginPage() {
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    const trimmedLogin = login.trim();
    if (!trimmedLogin || !password) {
      setErrorMessage('Enter both your owner login and password.');
      return;
    }

    setIsLoading(true);
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: trimmedLogin, password }),
      });

      if (response.ok) {
        setStatusMessage('Signed in to SEYVIXA TrustOS. Redirecting…');
        const params = new URLSearchParams(window.location.search);
        const next = params.get('next');
        const target =
          next && next.startsWith('/') && !next.startsWith('//') && next !== '/login'
            ? next
            : '/workspace';
        window.location.assign(target);
        return;
      }

      if (response.status === 429) {
        const retryAfter = response.headers.get('Retry-After');
        setErrorMessage(
          retryAfter
            ? `Too many failed sign-in attempts. Wait ${retryAfter} seconds and try again.`
            : 'Too many failed sign-in attempts. Wait a moment and try again.'
        );
        return;
      }

      if (response.status === 401) {
        setErrorMessage('Invalid owner login or password. Check DEMO_OWNER_LOGIN and DEMO_OWNER_PASSWORD in your .env file.');
        return;
      }

      if (response.status === 400) {
        setErrorMessage('Invalid request format. Check your login fields.');
        return;
      }

      setErrorMessage(`Sign-in failed (HTTP ${response.status}).`);
    } catch {
      setErrorMessage('Gateway unavailable. Make sure the API server is running and retry.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#1E1E24] text-[#F4F4F8] flex flex-col justify-between selection:bg-[#706AD6]/30 selection:text-white">
      {/* Top Bar matching AuthLayout */}
      <header className="w-full px-6 sm:px-8 py-5 flex items-center justify-between">
        <Link href="/workspace" className="inline-flex items-center gap-2.5 group">
          <div className="w-7 h-7 rounded bg-[#61308C] flex items-center justify-center shrink-0" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M8 1.5L13.5 4.75V11.25L8 14.5L2.5 11.25V4.75L8 1.5Z"
                stroke="#FFFFFF"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              <path
                d="M8 5.25V10.75M5.25 8H10.75"
                stroke="#FFFFFF"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <span className="text-sm font-semibold tracking-tight text-white">
            SEYVIXA <span className="font-medium text-[#8B85F0]">TrustOS</span>
          </span>
        </Link>

        <Link
          href="/workspace"
          className="text-xs font-medium text-[#C4C4CC] hover:text-white transition-colors"
        >
          Back to console
        </Link>
      </header>

      {/* Main Content: Centered single column matching LoginPage */}
      <main className="flex-1 flex items-center justify-center px-6 py-8">
        <div className="w-full max-w-[340px] mx-auto space-y-5">
          <div className="text-center space-y-2">
            <h1 className="text-[22px] font-semibold tracking-tight text-white">
              Welcome back!
            </h1>
            <p className="text-[13px] text-[#A4A4B0]">
              Sign in as the business owner to create requests and approve purchases.
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <label
                htmlFor="login-identifier"
                className="block text-[13px] font-medium text-[#E4E4EC]"
              >
                Owner login
              </label>
              <input
                id="login-identifier"
                name="login"
                type="text"
                autoComplete="username"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                value={login}
                onChange={(e) => setLogin(e.target.value)}
                placeholder="DEMO_OWNER_LOGIN from .env"
                className="w-full h-10 rounded-[6px] bg-[#25252D] border border-[#353540] px-3 text-sm text-white placeholder-[#6E6E7A] focus:outline-none focus:border-[#706AD6] transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="login-password"
                  className="block text-[13px] font-medium text-[#E4E4EC]"
                >
                  Password
                </label>
                <span className="text-[11px] font-mono text-[#8E8E9A]">
                  Server session cookie
                </span>
              </div>
              <div className="relative">
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-10 rounded-[6px] bg-[#25252D] border border-[#353540] pl-3 pr-10 text-sm text-white placeholder-[#6E6E7A] focus:outline-none focus:border-[#706AD6] transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8E8E9A] hover:text-[#E4E4EC] transition-colors cursor-pointer"
                >
                  {showPassword ? (
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  ) : (
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" />
                      <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" />
                      <path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" />
                      <path d="m2 2 20 20" />
                    </svg>
                  )}
                </button>
              </div>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="rounded-[6px] border border-[#B74848]/50 bg-[#B74848]/15 px-3 py-2.5 text-xs text-[#FCA5A5]"
              >
                {errorMessage}
              </div>
            )}

            {statusMessage && (
              <div
                role="status"
                className="rounded-[6px] border border-[#207B58]/50 bg-[#207B58]/15 px-3 py-2.5 text-xs text-[#6EE7B7]"
              >
                {statusMessage}
              </div>
            )}

            <button
              type="submit"
              disabled={isLoading}
              className="w-full h-10 rounded-[6px] bg-[#706AD6] hover:bg-[#7D77E0] disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
            >
              {isLoading ? 'Signing in...' : 'Sign in'}
            </button>
          </form>

          <div className="relative flex items-center py-0.5">
            <div className="flex-1 border-t border-[#32323D]" />
            <span className="px-3 text-[11px] font-medium uppercase text-[#8E8E9A]">
              Session Info
            </span>
            <div className="flex-1 border-t border-[#32323D]" />
          </div>

          <div className="rounded-[6px] bg-[#25252D] border border-[#353540] p-3 space-y-1.5 text-[12px] text-[#A4A4B0]">
            <p className="text-[#E4E4EC] font-medium">Owner identity is server-enforced</p>
            <p>
              Authenticates against <code className="font-mono text-[11px] text-[#8B85F0]">POST /api/auth/login</code> and sets an HttpOnly <code className="font-mono text-[11px] text-[#8B85F0]">sva_session</code> cookie. Credentials are read from your gateway <code className="font-mono text-[11px]">.env</code>.
            </p>
          </div>

          <p className="text-center text-[12px] text-[#8E8E9A]">
            Test networks only. No real money.{' '}
            <Link href="/workspace" className="text-[#8B85F0] hover:underline font-medium">
              Open workspace preview
            </Link>
          </p>
        </div>
      </main>

      <div className="h-12" />
    </div>
  );
}
