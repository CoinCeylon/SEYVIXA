import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

export const ResetPasswordPage: React.FC = () => {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const navigate = useNavigate();

  const handleReset = (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      toast.error('Passwords do not match');
      return;
    }

    setIsLoading(true);
    setTimeout(() => {
      setIsLoading(false);
      toast.success('Password successfully reset! Please sign in.');
      navigate('/login');
    }, 500);
  };

  return (
    <div className="space-y-5">
      <div className="text-center space-y-2">
        <h1 className="text-[22px] font-semibold tracking-tight text-white">
          Set new password
        </h1>
        <p className="text-[13px] text-[#A4A4B0] leading-relaxed">
          Create a strong password for your SEYVIXA account.
        </p>
      </div>

      <form onSubmit={handleReset} className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="new-password"
            className="block text-[13px] font-medium text-[#E4E4EC]"
          >
            New password
          </label>
          <input
            id="new-password"
            type="password"
            required
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="w-full h-10 rounded-[6px] bg-[#25252D] border border-[#353540] px-3 text-sm text-white placeholder-[#6E6E7A] focus:outline-none focus:border-[#706AD6] transition-colors"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="confirm-password"
            className="block text-[13px] font-medium text-[#E4E4EC]"
          >
            Confirm password
          </label>
          <input
            id="confirm-password"
            type="password"
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="w-full h-10 rounded-[6px] bg-[#25252D] border border-[#353540] px-3 text-sm text-white placeholder-[#6E6E7A] focus:outline-none focus:border-[#706AD6] transition-colors"
          />
        </div>

        <button
          type="submit"
          disabled={isLoading}
          className="w-full h-10 rounded-[6px] bg-[#706AD6] hover:bg-[#7D77E0] disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
        >
          {isLoading ? 'Updating...' : 'Update Password'}
        </button>
      </form>

      <p className="pt-2 text-center text-[12px] text-[#9A9AA6]">
        <Link to="/login" className="text-[#8B85F0] hover:underline font-medium">
          Back to Sign in
        </Link>
      </p>
    </div>
  );
};
