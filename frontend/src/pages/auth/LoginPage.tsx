import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { toast } from 'sonner';

const DEMO_EMAIL = 'admin@seyvixa.com';
const DEMO_PASSWORD = 'Seyvixa@2026!';
const CONSOLE_URL = import.meta.env.VITE_CONSOLE_URL || 'http://localhost:3000/workspace';

export const LoginPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [ssoAccount, setSsoAccount] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const redirectToConsole = () => {
    window.location.href = CONSOLE_URL;
  };

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    setTimeout(() => {
      setIsLoading(false);
      if (email.trim().toLowerCase() === DEMO_EMAIL && password === DEMO_PASSWORD) {
        toast.success('Signed in to SEYVIXA');
        redirectToConsole();
      } else {
        toast.error('Invalid email or password');
      }
    }, 400);
  };

  const handleSsoLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ssoAccount.trim()) return;
    toast.info(`Initiating SSO for ${ssoAccount.trim()}...`);
    redirectToConsole();
  };

  return (
    <div className="space-y-5">
      <div className="text-center space-y-2">
        <h1 className="text-[22px] font-semibold tracking-tight text-white">
          Welcome back!
        </h1>
        <p className="text-[13px] text-[#A4A4B0]">
          New to SEYVIXA?{' '}
          <Link to="/register" className="text-[#8B85F0] hover:underline font-medium">
            Sign up here.
          </Link>
        </p>
      </div>

      <form onSubmit={handleLogin} className="space-y-4">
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
            <Link
              to="/forgot-password"
              className="text-[12px] text-[#8B85F0] hover:underline"
            >
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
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
              {showPassword ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={isLoading}
          className="w-full h-10 rounded-[6px] bg-[#706AD6] hover:bg-[#7D77E0] disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
        >
          {isLoading ? 'Signing in...' : 'Sign in'}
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

      {/* OAuth Buttons */}
      <div className="space-y-2.5">
        <button
          type="button"
          onClick={() => {
            toast.info('Signed in with GitHub');
            redirectToConsole();
          }}
          className="w-full h-10 rounded-[6px] bg-[#25252D] border border-[#353540] hover:bg-[#2C2C36] text-[#E4E4EC] text-sm font-medium flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
        >
          <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.11.79-.25.79-.56v-2.17c-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.23-1.28-5.23-5.68 0-1.25.45-2.28 1.19-3.08-.12-.29-.52-1.46.11-3.04 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.58.23 2.75.11 3.04.74.8 1.19 1.83 1.19 3.08 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.68.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
          </svg>
          <span>Sign In with GitHub</span>
        </button>

        <button
          type="button"
          onClick={() => {
            toast.info('Signed in with Google');
            redirectToConsole();
          }}
          className="w-full h-10 rounded-[6px] bg-[#25252D] border border-[#353540] hover:bg-[#2C2C36] text-[#E4E4EC] text-sm font-medium flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#8B85F0" d="M21.8 12.23c0-.72-.06-1.41-.18-2.08H12v3.94h5.49a4.7 4.7 0 0 1-2.04 3.08v2.56h3.3c1.93-1.78 3.05-4.4 3.05-7.5Z" />
            <path fill="#706AD6" d="M12 22c2.75 0 5.06-.91 6.75-2.47l-3.3-2.56c-.91.61-2.08.98-3.45.98-2.65 0-4.9-1.79-5.7-4.2H2.89v2.64A10 10 0 0 0 12 22Z" />
            <path fill="#9A94F2" d="M6.3 13.75a5.98 5.98 0 0 1 0-3.5V7.61H2.89a10 10 0 0 0 0 8.78l3.41-2.64Z" />
            <path fill="#8B85F0" d="M12 6.05c1.5 0 2.84.52 3.9 1.53l2.92-2.92C17.05 3.01 14.74 2 12 2a10 10 0 0 0-9.11 5.61l3.41 2.64c.8-2.41 3.05-4.2 5.7-4.2Z" />
          </svg>
          <span>Sign In with Google</span>
        </button>
      </div>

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
          disabled={!ssoAccount.trim()}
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
  );
};
