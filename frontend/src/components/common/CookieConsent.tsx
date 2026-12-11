import React, { useState, useEffect } from 'react';
import { X } from 'lucide-react';

export const CookieConsent: React.FC = () => {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    // Check if user has already made a consent choice
    const savedConsent = localStorage.getItem('seyvixa_cookie_consent');
    if (!savedConsent) {
      // Gentle reveal matching Cube.dev
      const timer = setTimeout(() => {
        setIsVisible(true);
      }, 700);
      return () => clearTimeout(timer);
    }
  }, []);

  const handleChoice = (choice: 'granted' | 'denied') => {
    localStorage.setItem('seyvixa_cookie_consent', choice);
    setIsVisible(false);
  };

  const handleClose = () => {
    // Dismiss without storing permanent preference, or treat as denied
    localStorage.setItem('seyvixa_cookie_consent', 'denied');
    setIsVisible(false);
  };

  if (!isVisible) return null;

  return (
    <aside
      role="dialog"
      aria-labelledby="consent-title"
      aria-describedby="consent-description"
      className="fixed right-4 sm:right-6 bottom-4 sm:bottom-6 z-50 box-border w-[min(440px,calc(100vw-32px))] bg-white text-[#111118] border border-[#E8E8EE] rounded-2xl p-5 sm:p-6 shadow-[0_14px_40px_rgba(0,0,0,0.12),0_2px_8px_rgba(0,0,0,0.06)] animate-in fade-in slide-in-from-bottom-5 duration-300 flex flex-col gap-3 text-left"
    >
      {/* Top Title & Close Button */}
      <div className="flex items-center justify-between">
        <h3 id="consent-title" className="text-sm font-bold text-[#111118] tracking-tight m-0">
          Cookies on seyvixa.com
        </h3>
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close cookie banner"
          className="w-6 h-6 -mr-1 -mt-1 flex items-center justify-center text-[#707074] hover:text-[#111118] rounded-md transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Description Text matching Cube.dev exact phrasing adapted for SEYVIXA */}
      <p id="consent-description" className="text-xs text-[#707074] leading-relaxed m-0">
        We use analytics and security cookies to understand how people interact with our trust infrastructure and to optimize platform performance. They stay off unless you accept.{' '}
        <a
          href="#privacy"
          onClick={(e) => {
            e.preventDefault();
            const elem = document.getElementById('blockchain');
            if (elem) elem.scrollIntoView({ behavior: 'smooth' });
          }}
          className="text-[#111118] font-medium underline underline-offset-2 hover:text-[#301934] transition-colors"
        >
          Privacy Policy
        </a>
      </p>

      {/* Button Actions: Dual Black Rounded Rectangles (Exact Cube.dev style) */}
      <div className="flex items-center gap-2.5 pt-1">
        <button
          type="button"
          onClick={() => handleChoice('denied')}
          className="flex-1 py-2.5 px-3.5 bg-[#111118] text-white hover:bg-[#252535] active:scale-[0.98] rounded-lg text-xs font-semibold tracking-[-0.01em] transition-all border border-[#111118] cursor-pointer text-center"
        >
          Reject non-essential
        </button>
        <button
          type="button"
          onClick={() => handleChoice('granted')}
          className="flex-1 py-2.5 px-3.5 bg-[#111118] text-white hover:bg-[#252535] active:scale-[0.98] rounded-lg text-xs font-semibold tracking-[-0.01em] transition-all border border-[#111118] cursor-pointer text-center"
        >
          Accept all
        </button>
      </div>
    </aside>
  );
};
