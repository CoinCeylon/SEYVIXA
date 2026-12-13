'use client';

import React, { useEffect, useState } from 'react';
import { useLandingUrl } from '../../lib/landing';
import {
  getFirebaseClient,
  GoogleAuthProvider,
  GithubAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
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
      return 'Invalid email or password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Sign in instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a moment and try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized in Firebase Authentication settings.';
    case 'auth/operation-not-allowed':
      return 'This sign-in provider is not enabled in Firebase Console.';
    default:
      return err instanceof Error && err.message
        ? err.message
        : 'Authentication failed. Please try again.';
  }
}

function EyeIcon() {
  return (
    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
      <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
      <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
      <line x1="2" x2="22" y1="2" y2="22" />
    </svg>
  );
}

export default function LoginClient({ firebaseConfig }: Props) {
  const landingUrl = useLandingUrl();
  const [language, setLanguage] = useState('English (US)');
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');

  // Sign In fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [ssoAccount, setSsoAccount] = useState('');

  // Sign Up fields
  const [fullName, setFullName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [activeProvider, setActiveProvider] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    const mode = new URLSearchParams(window.location.search).get('mode');
    if (mode === 'signup') setAuthMode('signup');
  }, []);

  const switchMode = (nextMode: 'signin' | 'signup') => {
    setAuthMode(nextMode);
    setErrorMessage(null);
    setStatusMessage(null);
    const url = new URL(window.location.href);
    if (nextMode === 'signup') {
      url.searchParams.set('mode', 'signup');
    } else {
      url.searchParams.delete('mode');
    }
    window.history.replaceState({}, '', url.toString());
  };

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
      setStatusMessage('Signed in to SEYVIXA. Redirecting…');
      redirectAfterLogin();
      return;
    }

    if (response.status === 429) {
      const retryAfter = response.headers.get('Retry-After');
      setErrorMessage(
        retryAfter
          ? `Too many attempts. Wait ${retryAfter} seconds and try again.`
          : 'Too many attempts. Wait a moment and try again.',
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

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    const trimmedIdentifier = email.trim();
    if (!trimmedIdentifier || !password) {
      setErrorMessage('Please enter your email and password.');
      return;
    }

    setIsLoading(true);
    setActiveProvider('email');
    try {
      // If an owner enters a non-email identifier (e.g. DEMO_OWNER_LOGIN), authenticate via /api/auth/login.
      if (!trimmedIdentifier.includes('@') || !firebaseConfig) {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ login: trimmedIdentifier, password }),
        });
        if (res.ok) {
          setStatusMessage('Signed in to SEYVIXA. Redirecting…');
          redirectAfterLogin();
          return;
        }
        if (res.status === 429) {
          setErrorMessage('Too many failed sign-in attempts. Wait a moment and try again.');
          return;
        }
        setErrorMessage('Invalid email or password.');
        return;
      }

      const { auth } = getFirebaseClient(firebaseConfig);
      const credential = await signInWithEmailAndPassword(auth, trimmedIdentifier, password);
      const idToken = await credential.user.getIdToken();
      await exchangeFirebaseToken(idToken);
    } catch (err) {
      setErrorMessage(friendlyFirebaseError(err));
    } finally {
      setIsLoading(false);
      setActiveProvider(null);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    if (!firebaseConfig) {
      setErrorMessage('Firebase configuration is missing on the server.');
      return;
    }
    const trimmedName = fullName.trim();
    const trimmedEmail = signupEmail.trim();
    if (!trimmedName || !trimmedEmail || !signupPassword) {
      setErrorMessage('Please enter your name, business email, and password.');
      return;
    }

    setIsLoading(true);
    setActiveProvider('signup');
    try {
      const { auth } = getFirebaseClient(firebaseConfig);
      const credential = await createUserWithEmailAndPassword(auth, trimmedEmail, signupPassword);
      if (trimmedName) {
        await updateProfile(credential.user, { displayName: trimmedName }).catch(() => undefined);
      }
      const idToken = await credential.user.getIdToken(true);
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
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMessage('Enter your e-mail above first, then click Forgot password.');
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

  const handleSsoLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ssoAccount.trim()) return;
    await handleOAuthLogin('google');
  };

  const isRegister = authMode === 'signup';

  const oauthButtons = (
    <div className="space-y-2.5">
      <button
        type="button"
        disabled={isLoading}
        onClick={() => handleOAuthLogin('github')}
        className="w-full h-10 rounded-[6px] bg-[#25252D] border border-[#353540] hover:bg-[#2C2C36] disabled:opacity-60 text-[#E4E4EC] text-sm font-medium flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
      >
        <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.11.79-.25.79-.56v-2.17c-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.23-1.28-5.23-5.68 0-1.25.45-2.28 1.19-3.08-.12-.29-.52-1.46.11-3.04 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.58.23 2.75.11 3.04.74.8 1.19 1.83 1.19 3.08 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.68.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
        </svg>
        <span>{activeProvider === 'github' ? 'Signing in with GitHub…' : 'Sign In with GitHub'}</span>
      </button>

      <button
        type="button"
        disabled={isLoading}
        onClick={() => handleOAuthLogin('google')}
        className="w-full h-10 rounded-[6px] bg-[#25252D] border border-[#353540] hover:bg-[#2C2C36] disabled:opacity-60 text-[#E4E4EC] text-sm font-medium flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
      >
        <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
          <path fill="#8B85F0" d="M21.8 12.23c0-.72-.06-1.41-.18-2.08H12v3.94h5.49a4.7 4.7 0 0 1-2.04 3.08v2.56h3.3c1.93-1.78 3.05-4.4 3.05-7.5Z" />
          <path fill="#706AD6" d="M12 22c2.75 0 5.06-.91 6.75-2.47l-3.3-2.56c-.91.61-2.08.98-3.45.98-2.65 0-4.9-1.79-5.7-4.2H2.89v2.64A10 10 0 0 0 12 22Z" />
          <path fill="#9A94F2" d="M6.3 13.75a5.98 5.98 0 0 1 0-3.5V7.61H2.89a10 10 0 0 0 0 8.78l3.41-2.64Z" />
          <path fill="#8B85F0" d="M12 6.05c1.5 0 2.84.52 3.9 1.53l2.92-2.92C17.05 3.01 14.74 2 12 2a10 10 0 0 0-9.11 5.61l3.41 2.64c.8-2.41 3.05-4.2 5.7-4.2Z" />
        </svg>
        <span>{activeProvider === 'google' ? 'Signing in with Google…' : 'Sign In with Google'}</span>
      </button>
    </div>
  );

  const feedbackBanners = (
    <>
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
    </>
  );

  return (
    <div className="min-h-screen bg-[#1E1E24] text-[#F4F4F8] flex flex-col justify-between selection:bg-[#706AD6]/30 selection:text-white">
      {/* Top Bar matching AuthLayout — logo navigates back to landing page */}
      <header className="w-full px-6 sm:px-8 py-5 flex items-center justify-between">
        <a href={landingUrl} className="inline-flex items-center gap-2.5 group" title="SEYVIXA — Back to Home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="" aria-hidden="true" className="w-7 h-7 rounded shrink-0" />
          <span className="text-sm font-bold tracking-[0.06em] text-white inline-flex items-center gap-1.5">
            SEYVIXA <span className="w-1.5 h-1.5 rounded-full bg-[#8B85F0] inline-block" />
          </span>
        </a>

        <div className="relative">
          <button
            type="button"
            onClick={() =>
              setLanguage((prev) =>
                prev === 'English (US)' ? 'English (UK)' : 'English (US)',
              )
            }
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C4C4CC] hover:text-white transition-colors cursor-pointer"
          >
            <span>{language}</span>
            <svg className="w-3.5 h-3.5 opacity-80" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
        </div>
      </header>

      {/* Main Content: 2-column split on Sign Up, centered single column on Sign In */}
      <main className="flex-1 flex items-center justify-center px-6 py-8">
        {isRegister ? (
          <div className="w-full max-w-[960px] mx-auto grid grid-cols-1 lg:grid-cols-12 items-center gap-12 lg:gap-16">
            {/* Left Column: Sign Up Form */}
            <div className="lg:col-span-5 flex justify-center">
              <div className="w-full max-w-[340px] space-y-5">
                <div className="text-center space-y-2">
                  <h1 className="text-[22px] font-semibold tracking-tight text-white">
                    Try SEYVIXA for free
                  </h1>
                  <p className="text-[13px] text-[#A4A4B0] leading-relaxed">
                    Build your AI procurement trust layer in minutes instead of weeks.
                  </p>
                </div>

                <form onSubmit={handleSignUp} className="space-y-4" noValidate>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="signup-name"
                      className="block text-[13px] font-medium text-[#E4E4EC]"
                    >
                      Your name
                    </label>
                    <input
                      id="signup-name"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full h-10 rounded-[6px] bg-[#25252D] border border-[#353540] px-3 text-sm text-white placeholder-[#6E6E7A] focus:outline-none focus:border-[#706AD6] transition-colors"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="signup-email"
                      className="block text-[13px] font-medium text-[#E4E4EC]"
                    >
                      Business email
                    </label>
                    <input
                      id="signup-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={signupEmail}
                      onChange={(e) => setSignupEmail(e.target.value)}
                      className="w-full h-10 rounded-[6px] bg-[#25252D] border border-[#353540] px-3 text-sm text-white placeholder-[#6E6E7A] focus:outline-none focus:border-[#706AD6] transition-colors"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="signup-password"
                      className="block text-[13px] font-medium text-[#E4E4EC]"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id="signup-password"
                        type={showSignupPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        value={signupPassword}
                        onChange={(e) => setSignupPassword(e.target.value)}
                        className="w-full h-10 rounded-[6px] bg-[#25252D] border border-[#353540] pl-3 pr-10 text-sm text-white placeholder-[#6E6E7A] focus:outline-none focus:border-[#706AD6] transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowSignupPassword((prev) => !prev)}
                        aria-label={showSignupPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8E8E9A] hover:text-[#E4E4EC] transition-colors cursor-pointer"
                      >
                        {showSignupPassword ? <EyeIcon /> : <EyeOffIcon />}
                      </button>
                    </div>
                  </div>

                  {feedbackBanners}

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full h-10 rounded-[6px] bg-[#706AD6] hover:bg-[#7D77E0] disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
                  >
                    {activeProvider === 'signup' ? 'Signing Up...' : 'Sign Up'}
                  </button>
                </form>

                {/* OR Divider */}
                <div className="relative flex items-center py-0.5">
                  <div className="flex-1 border-t border-[#32323D]" />
                  <span className="px-3 text-[11px] font-medium uppercase text-[#8E8E9A]">
                    OR
                  </span>
                  <div className="flex-1 border-t border-[#32323D]" />
                </div>

                {oauthButtons}

                {/* Footer Switch Link */}
                <p className="pt-2 text-center text-[12px] text-[#9A9AA6] leading-relaxed">
                  Is your team already on SEYVIXA?
                  <br />
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className="text-[#8B85F0] hover:underline font-medium cursor-pointer"
                  >
                    Sign in
                  </button>{' '}
                  or check your email for an invite.
                </p>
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
          <div className="w-full max-w-[340px] mx-auto space-y-5">
            <div className="text-center space-y-2">
              <h1 className="text-[22px] font-semibold tracking-tight text-white">
                Welcome back!
              </h1>
              <p className="text-[13px] text-[#A4A4B0]">
                New to SEYVIXA?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('signup')}
                  className="text-[#8B85F0] hover:underline font-medium cursor-pointer"
                >
                  Sign up here.
                </button>
              </p>
            </div>

            <form onSubmit={handleSignIn} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <label
                  htmlFor="login-email"
                  className="block text-[13px] font-medium text-[#E4E4EC]"
                >
                  E-mail
                </label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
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
                  <button
                    type="button"
                    onClick={handlePasswordReset}
                    className="text-[12px] text-[#8B85F0] hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <input
                    id="login-password"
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
                    {showPassword ? <EyeIcon /> : <EyeOffIcon />}
                  </button>
                </div>
              </div>

              {feedbackBanners}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full h-10 rounded-[6px] bg-[#706AD6] hover:bg-[#7D77E0] disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
              >
                {activeProvider === 'email' ? 'Signing in...' : 'Sign in'}
              </button>
            </form>

            {/* OR Divider */}
            <div className="relative flex items-center py-0.5">
              <div className="flex-1 border-t border-[#32323D]" />
              <span className="px-3 text-[11px] font-medium uppercase text-[#8E8E9A]">
                OR
              </span>
              <div className="flex-1 border-t border-[#32323D]" />
            </div>

            {oauthButtons}

            {/* Single Sign-On Section */}
            <form onSubmit={handleSsoLogin} className="pt-6 space-y-3">
              <p className="text-[12px] text-[#A4A4B0] text-center">
                For <span className="text-[#8B85F0]">single sign-on</span>, enter your SEYVIXA account name:
              </p>

              <input
                type="text"
                value={ssoAccount}
                onChange={(e) => setSsoAccount(e.target.value)}
                aria-label="SEYVIXA account name"
                className="w-full h-10 rounded-[6px] bg-[#25252D] border border-[#353540] px-3 text-sm text-white placeholder-[#6E6E7A] focus:outline-none focus:border-[#706AD6] transition-colors"
              />

              <button
                type="submit"
                disabled={!ssoAccount.trim() || isLoading}
                className={`w-full h-10 rounded-[6px] text-sm font-medium transition-colors ${
                  ssoAccount.trim()
                    ? 'bg-[#2C2C36] border border-[#3E3E4C] text-[#E4E4EC] hover:bg-[#353542] cursor-pointer'
                    : 'bg-[#25252D] border border-[#32323D] text-[#6E6E7A] cursor-not-allowed'
                }`}
              >
                Log in via SSO
              </button>
            </form>
          </div>
        )}
      </main>

      {/* Bottom spacer for vertical centering */}
      <div className="h-12" />
    </div>
  );
}
