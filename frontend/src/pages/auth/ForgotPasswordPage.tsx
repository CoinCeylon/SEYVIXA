import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

export const ForgotPasswordPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setTimeout(() => {
      setIsLoading(false);
      setSubmitted(true);
      toast.success('Password reset link sent to your email.');
    }, 500);
  };

  return (
    <div className="space-y-5">
      <div className="text-center space-y-2">
        <h1 className="text-[22px] font-semibold tracking-tight text-white">
          Reset your password
        </h1>
        <p className="text-[13px] text-[#A4A4B0] leading-relaxed">
          Enter your business email and we will send reset instructions.
        </p>
      </div>

      {submitted ? (
        <div className="rounded-[6px] bg-[#25252D] border border-[#353540] p-4 space-y-3 text-center">
          <p className="text-sm font-medium text-white">Check your email</p>
          <p className="text-xs text-[#A4A4B0] leading-relaxed">
            Instructions were sent to <span className="text-white">{email}</span>.
          </p>
          <Link
            to="/reset-password"
            className="inline-flex items-center justify-center w-full h-10 rounded-[6px] bg-[#706AD6] hover:bg-[#7D77E0] text-white text-sm font-medium transition-colors"
          >
            Continue to Reset Password
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="forgot-email"
              className="block text-[13px] font-medium text-[#E4E4EC]"
            >
              Business email
            </label>
            <input
              id="forgot-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full h-10 rounded-[6px] bg-[#25252D] border border-[#353540] px-3 text-sm text-white placeholder-[#6E6E7A] focus:outline-none focus:border-[#706AD6] transition-colors"
            />
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full h-10 rounded-[6px] bg-[#706AD6] hover:bg-[#7D77E0] disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
          >
            {isLoading ? 'Sending...' : 'Send Reset Link'}
          </button>
        </form>
      )}

      <p className="pt-2 text-center text-[12px] text-[#9A9AA6]">
        Remember your password?{' '}
        <Link to="/login" className="text-[#8B85F0] hover:underline font-medium">
          Sign in
        </Link>
      </p>
    </div>
  );
};
