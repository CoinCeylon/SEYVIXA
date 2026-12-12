import React, { useEffect } from 'react';
import { consoleUrl } from '../../lib/console';

// Single authentication source of truth: redirect straight to the TrustOS Console sign-up view.
export const RegisterPage: React.FC = () => {
  const target = consoleUrl('/login?mode=signup');

  useEffect(() => {
    window.location.replace(target);
  }, [target]);

  return (
    <div className="text-center space-y-3 py-8">
      <p className="text-sm text-[#C4C4CC]">Redirecting to SEYVIXA TrustOS account creation…</p>
      <a href={target} className="text-xs font-medium text-[#9A95F5] hover:text-white underline">
        Continue to Sign Up
      </a>
    </div>
  );
};
