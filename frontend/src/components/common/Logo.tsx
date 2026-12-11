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
      <img src="/logo/seyvixa-logo.png" alt="" aria-hidden="true" className={`rounded-lg transition-transform duration-200 group-hover:scale-105 ${iconSizes[size]}`} />

      {showWordmark && (
        <div className="flex items-center gap-1.5">
          <span className={`font-extrabold tracking-[0.06em] font-sans ${textSizes[size]} ${isDark ? 'text-white' : 'text-[#111118]'}`}>
            SEYVIXA
          </span>
          <span className="w-1.5 h-1.5 rounded-full bg-[#61308C]" />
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
