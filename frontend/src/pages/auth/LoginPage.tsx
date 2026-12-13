import React, { useEffect } from 'react';
import { consoleUrl } from '../../lib/console';

// Single authentication source of truth: redirect straight to the TrustOS Console login
// (Firebase Google, GitHub, Email & Password + Owner session cookie) so users never face two login screens.
export const LoginPage: React.FC = () => {
  const target = consoleUrl('/login');

  useEffect(() => {
    window.location.replace(target);
  }, [target]);

  return (
    <div className="text-center space-y-3 py-8">
      <p className="text-sm text-[#C4C4CC]">Redirecting to SEYVIXA TrustOS sign-in…</p>
      <a href={target} className="text-xs font-medium text-[#9A95F5] hover:text-white underline">
        Continue to Sign In
      </a>
    </div>
  );
};
