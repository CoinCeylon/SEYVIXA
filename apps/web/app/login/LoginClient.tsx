'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  getFirebaseClient,
  GoogleAuthProvider,
  GithubAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  type FirebaseWebConfig,
} from '../../lib/firebase';

type Props = {
  firebaseConfig: FirebaseWebConfig | null;
};

function friendlyFirebaseError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : '';

  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed before completing authentication.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in popup. Allow popups for this site and try again.';
    case 'auth/cancelled-popup-request':
      return 'Another sign-in request is already open.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email under a different sign-in provider.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email address or password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Switch to Sign in instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a moment and try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not yet authorized in Firebase Authentication → Settings → Authorized domains.';
    case 'auth/operation-not-allowed':
      return 'This sign-in provider is not enabled yet in Firebase Console → Authentication → Sign-in method.';
    default:
      return err instanceof Error && err.message
        ? err.message
        : 'Authentication failed. Please try again.';
  }
}

export default function LoginClient({ firebaseConfig }: Props) {
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');

  useEffect(() => {
    const mode = new URLSearchParams(window.location.search).get('mode');
    if (mode === 'signup') setAuthMode('signup');
  }, []);
  const [email, setEmail] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [showEmailPassword, setShowEmailPassword] = useState(false);

  const [showOwnerLogin, setShowOwnerLogin] = useState(!firebaseConfig);
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [activeProvider, setActiveProvider] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const redirectAfterLogin = () => {
    const params = new URLSearchParams(window.location.search);
    const next = params.get('next');
    const target =
      next && next.startsWith('/') && !next.startsWith('//') && next !== '/login'
        ? next
        : '/workspace';
    window.location.assign(target);
  };

  const exchangeFirebaseToken = async (idToken: string) => {
    const response = await fetch('/api/auth/firebase', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    });

    if (response.ok) {
      setStatusMessage('Signed in to SEYVIXA TrustOS. Redirecting…');
      redirectAfterLogin();
      return;
    }

    if (response.status === 429) {
      const retryAfter = response.headers.get('Retry-After');
      setErrorMessage(
        retryAfter
          ? `Too many sign-in attempts. Wait ${retryAfter} seconds and try again.`
          : 'Too many sign-in attempts. Wait a moment and try again.',
      );
      return;
    }

    if (response.status === 503) {
      setErrorMessage('Firebase verification is not configured on the API server yet.');
      return;
    }

    setErrorMessage(`Could not establish TrustOS session (HTTP ${response.status}).`);
  };

  const handleOAuthLogin = async (providerName: 'google' | 'github') => {
    if (!firebaseConfig) {
      setErrorMessage('Firebase configuration is missing on the server.');
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    setIsLoading(true);
    setActiveProvider(providerName);

    try {
      const { auth } = getFirebaseClient(firebaseConfig);
      const provider =
        providerName === 'google' ? new GoogleAuthProvider() : new GithubAuthProvider();
      const result = await signInWithPopup(auth, provider);
      const idToken = await result.user.getIdToken();
      await exchangeFirebaseToken(idToken);
    } catch (err) {
      setErrorMessage(friendlyFirebaseError(err));
    } finally {
      setIsLoading(false);
      setActiveProvider(null);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseConfig) {
      setErrorMessage('Firebase configuration is missing on the server.');
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !emailPassword) {
      setErrorMessage('Enter both your email address and password.');
      return;
    }

    setIsLoading(true);
    setActiveProvider('email');
    try {
      const { auth } = getFirebaseClient(firebaseConfig);
      const credential =
        authMode === 'signup'
          ? await createUserWithEmailAndPassword(auth, trimmedEmail, emailPassword)
          : await signInWithEmailAndPassword(auth, trimmedEmail, emailPassword);
      const idToken = await credential.user.getIdToken();
      await exchangeFirebaseToken(idToken);
    } catch (err) {
      setErrorMessage(friendlyFirebaseError(err));
    } finally {
      setIsLoading(false);
      setActiveProvider(null);
    }
  };

  const handlePasswordReset = async () => {
    if (!firebaseConfig) return;
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMessage('Enter your email address above first, then click Forgot password.');
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    setIsLoading(true);
    try {
      const { auth } = getFirebaseClient(firebaseConfig);
      await sendPasswordResetEmail(auth, trimmedEmail);
      setStatusMessage(`Password reset link sent to ${trimmedEmail}.`);
    } catch (err) {
      setErrorMessage(friendlyFirebaseError(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleOwnerLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    const trimmedLogin = login.trim();
    if (!trimmedLogin || !password) {
      setErrorMessage('Enter both your owner login and password.');
      return;
    }

    setIsLoading(true);
    setActiveProvider('owner');
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: trimmedLogin, password }),
      });

      if (response.ok) {
        setStatusMessage('Signed in to SEYVIXA TrustOS. Redirecting…');
        redirectAfterLogin();
        return;
      }

      if (response.status === 429) {
        const retryAfter = response.headers.get('Retry-After');
        setErrorMessage(
          retryAfter
            ? `Too many failed sign-in attempts. Wait ${retryAfter} seconds and try again.`
            : 'Too many failed sign-in attempts. Wait a moment and try again.',
        );
        return;
      }

      if (response.status === 401) {
        setErrorMessage('Invalid owner login or password.');
        return;
      }

      setErrorMessage(`Sign-in failed (HTTP ${response.status}).`);
    } catch {
      setErrorMessage('Gateway unavailable. Make sure the API server is running and retry.');
    } finally {
      setIsLoading(false);
      setActiveProvider(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#1E1E24] text-[#F4F4F8] flex flex-col justify-between selection:bg-[#706AD6]/30 selection:text-white">
      <header className="w-full px-6 sm:px-8 py-5 flex items-center justify-between">
        <Link href="/workspace" className="inline-flex items-center gap-2.5 group">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="" aria-hidden="true" className="w-7 h-7 rounded shrink-0" />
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

      <main className="flex-1 flex items-center justify-center px-6 py-8">
        <div className="w-full max-w-[360px] mx-auto space-y-5">
          <div className="text-center space-y-1.5">
            <h1 className="text-[22px] font-semibold tracking-tight text-white">
              {authMode === 'signup' ? 'Create your account' : 'Welcome back'}
            </h1>
            <p className="text-[13px] text-[#A4A4B0]">
              Sign in to manage AI procurement agents, policies, and Cardano escrow.
            </p>
          </div>

          {firebaseConfig && (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => handleOAuthLogin('google')}
                  className="h-10 rounded-[6px] bg-[#25252D] hover:bg-[#2E2E38] border border-[#353540] text-[13px] font-medium text-white flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.14-4.06 1.14-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.28v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.38l4-3.1Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.62l4 3.1c.95-2.84 3.6-4.95 6.72-4.95Z"
                    />
                  </svg>
                  <span>{activeProvider === 'google' ? 'Connecting…' : 'Google'}</span>
                </button>

                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => handleOAuthLogin('github')}
                  className="h-10 rounded-[6px] bg-[#25252D] hover:bg-[#2E2E38] border border-[#353540] text-[13px] font-medium text-white flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <svg className="w-4 h-4 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.06 11.06 0 0 1 5.8 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.69 5.39-5.26 5.68.41.36.78 1.07.78 2.15 0 1.55-.01 2.8-.01 3.18 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
                  </svg>
                  <span>{activeProvider === 'github' ? 'Connecting…' : 'GitHub'}</span>
                </button>
              </div>

              <div className="relative flex items-center py-0.5">
                <div className="flex-grow border-t border-[#32323D]" />
                <span className="px-3 text-[11px] uppercase tracking-wider text-[#7F7F8D]">
                  or with email
                </span>
                <div className="flex-grow border-t border-[#32323D]" />
              </div>

              <form onSubmit={handleEmailAuth} className="space-y-3.5" noValidate>
                <div className="space-y-1.5">
                  <label htmlFor="firebase-email" className="block text-[13px] font-medium text-[#E4E4EC]">
                    Email address
                  </label>
                  <input
                    id="firebase-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    className="w-full h-10 rounded-[6px] bg-[#25252D] border border-[#353540] px-3 text-sm text-white placeholder-[#6E6E7A] focus:outline-none focus:border-[#706AD6] transition-colors"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="firebase-password" className="block text-[13px] font-medium text-[#E4E4EC]">
                      Password
                    </label>
                    {authMode === 'signin' && (
                      <button
                        type="button"
                        onClick={handlePasswordReset}
                        className="text-[11px] text-[#9A95F5] hover:text-white transition-colors cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id="firebase-password"
                      name="password"
                      type={showEmailPassword ? 'text' : 'password'}
                      autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                      required
                      value={emailPassword}
                      onChange={(e) => setEmailPassword(e.target.value)}
                      placeholder={authMode === 'signup' ? 'At least 6 characters' : 'Enter your password'}
                      className="w-full h-10 rounded-[6px] bg-[#25252D] border border-[#353540] pl-3 pr-10 text-sm text-white placeholder-[#6E6E7A] focus:outline-none focus:border-[#706AD6] transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowEmailPassword((prev) => !prev)}
                      aria-label={showEmailPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[#8E8E9A] hover:text-[#E4E4EC] transition-colors cursor-pointer"
                    >
                      {showEmailPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full h-10 rounded-[6px] bg-[#706AD6] hover:bg-[#615BC7] text-white text-sm font-medium transition-colors cursor-pointer disabled:opacity-60"
                >
                  {activeProvider === 'email'
                    ? authMode === 'signup'
                      ? 'Creating account…'
                      : 'Signing in…'
                    : authMode === 'signup'
                      ? 'Create account'
                      : 'Sign in with email'}
                </button>

                <p className="text-center text-xs text-[#A4A4B0]">
                  {authMode === 'signin' ? (
                    <>
                      New to SEYVIXA?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('signup');
                          setErrorMessage(null);
                          setStatusMessage(null);
                        }}
                        className="text-[#9A95F5] hover:text-white font-medium cursor-pointer"
                      >
                        Create an account
                      </button>
                    </>
                  ) : (
                    <>
                      Already have an account?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('signin');
                          setErrorMessage(null);
                          setStatusMessage(null);
                        }}
                        className="text-[#9A95F5] hover:text-white font-medium cursor-pointer"
                      >
                        Sign in
                      </button>
                    </>
                  )}
                </p>
              </form>
            </>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="rounded-[6px] border border-red-500/40 bg-red-500/10 px-3 py-2.5 text-xs text-red-200 leading-relaxed"
            >
              {errorMessage}
            </div>
          )}

          {statusMessage && (
            <div
              role="status"
              className="rounded-[6px] border border-emerald-500/40 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-200 leading-relaxed"
            >
              {statusMessage}
            </div>
          )}

          <div className="pt-2 border-t border-[#2E2E38]">
            <button
              type="button"
              onClick={() => setShowOwnerLogin((prev) => !prev)}
              className="w-full text-center text-xs text-[#8E8E9A] hover:text-[#E4E4EC] transition-colors cursor-pointer"
            >
              {showOwnerLogin ? 'Hide owner demo login' : 'Use owner demo login (.env)'}
            </button>

            {showOwnerLogin && (
              <form onSubmit={handleOwnerLogin} className="mt-4 space-y-3" noValidate>
                <div className="space-y-1.5">
                  <label htmlFor="login-identifier" className="block text-xs font-medium text-[#C4C4CC]">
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
                    placeholder="DEMO_OWNER_LOGIN"
                    className="w-full h-9 rounded-[6px] bg-[#25252D] border border-[#353540] px-3 text-sm text-white placeholder-[#6E6E7A] focus:outline-none focus:border-[#706AD6] transition-colors"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="login-password" className="block text-xs font-medium text-[#C4C4CC]">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full h-9 rounded-[6px] bg-[#25252D] border border-[#353540] pl-3 pr-10 text-sm text-white placeholder-[#6E6E7A] focus:outline-none focus:border-[#706AD6] transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[#8E8E9A] hover:text-[#E4E4EC] transition-colors cursor-pointer"
                    >
                      {showPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full h-9 rounded-[6px] bg-[#2C2C36] hover:bg-[#363644] border border-[#3E3E4C] text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-60"
                >
                  {activeProvider === 'owner' ? 'Signing in…' : 'Sign in as Demo Owner'}
                </button>
              </form>
            )}
          </div>
        </div>
      </main>

      <footer className="w-full px-6 py-4 text-center text-[11px] text-[#7A7A88]">
        Protected by SEYVIXA TrustOS · HttpOnly session cookie · Firebase Auth
      </footer>
    </div>
  );
}
