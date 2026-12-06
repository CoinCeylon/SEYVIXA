import React from 'react';
import { Link } from 'react-router-dom';

interface LogoProps {
  variant?: 'light' | 'dark';
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  className?: string;
  to?: string;
}

export const Logo: React.FC<LogoProps> = ({
  variant = 'light',
  size = 'md',
  showWordmark = true,
  className = '',
  to = '/',
}) => {
  const isDark = variant === 'dark';
  
  const iconSizes = {
    sm: 'w-7 h-7',
    md: 'w-8 h-8',
    lg: 'w-10 h-10',
  };

  const textSizes = {
    sm: 'text-base',
    md: 'text-lg',
    lg: 'text-xl',
  };

  const content = (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      {/* Geometric Hex Shield Symbol */}
      <div className={`relative flex items-center justify-center rounded-lg transition-transform duration-200 group-hover:scale-105 ${iconSizes[size]} ${isDark ? 'bg-[#1E1E2A] border border-[#2D2D3E]' : 'bg-[#111118]'}`}>
        <svg viewBox="0 0 40 40" className="w-5/6 h-5/6" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M20 7L31 13.5V26.5L20 33L9 26.5V13.5L20 7Z" stroke={isDark ? "#9B8CFF" : "#7066D8"} strokeWidth="2.2" strokeLinejoin="round"/>
          <path d="M20 12L27 16V24L20 28L13 24V16L20 12Z" fill="#7066D8" fillOpacity={isDark ? "0.35" : "0.2"} stroke={isDark ? "#C0B7FF" : "#9B8CFF"} strokeWidth="1.4" strokeLinejoin="round"/>
          <circle cx="20" cy="20" r="2.8" fill="#FFFFFF"/>
          <circle cx="20" cy="20" r="1.2" fill="#7066D8"/>
        </svg>
      </div>

      {showWordmark && (
        <div className="flex items-center gap-1.5">
          <span className={`font-extrabold tracking-[0.06em] font-sans ${textSizes[size]} ${isDark ? 'text-white' : 'text-[#111118]'}`}>
            SEYVIXA
          </span>
          <span className="w-1.5 h-1.5 rounded-full bg-[#7066D8]" />
        </div>
      )}
    </div>
  );

  if (to) {
    return (
      <Link to={to} className="group inline-flex items-center">
        {content}
      </Link>
    );
  }

  return content;
};
