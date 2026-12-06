import React from 'react';
import { cn } from '../../lib/utils';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'default' | 'success' | 'warning' | 'danger' | 'lavender' | 'outline' | 'dark' | 'optimal';
  size?: 'sm' | 'md';
  dot?: boolean;
}

export const Badge: React.FC<BadgeProps> = ({
  className,
  variant = 'default',
  size = 'md',
  dot = false,
  children,
  ...props
}) => {
  const sizeStyles = {
    sm: 'text-[11px] px-2.5 py-0.5 tracking-normal font-medium font-sans',
    md: 'text-xs px-3 py-1 tracking-normal font-medium font-sans',
  };

  const variantStyles = {
    default: 'bg-[#F0F0F5] text-[#111118] border border-[#E8E8EE]',
    success: 'bg-[#E9F7F2] text-[#1E8E68] border border-[#BDEBD9]',
    optimal: 'bg-[#E9F7F2] text-[#1E8E68] border border-[#BDEBD9]', // Exact match to user screenshot 7
    warning: 'bg-[#FFFBEB] text-[#D97706] border border-[#FDE68A]',
    danger: 'bg-[#FFF1F2] text-[#E11D48] border border-[#FECDD3]',
    lavender: 'bg-[#EBE9FE] text-[#6355D8] border border-[#DDD6FE]',
    dark: 'bg-[#111118] text-white border border-[#23232F]',
    outline: 'bg-transparent text-[#707074] border border-[#E8E8EE]',
  };

  const dotColors = {
    default: 'bg-[#707074]',
    success: 'bg-[#1E8E68]',
    optimal: 'bg-[#1E8E68]',
    warning: 'bg-[#D97706]',
    danger: 'bg-[#E11D48]',
    lavender: 'bg-[#6355D8]',
    dark: 'bg-white',
    outline: 'bg-[#707074]',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full select-none uppercase',
        sizeStyles[size],
        variantStyles[variant],
        className
      )}
      {...props}
    >
      {dot && <span className={cn('w-1.5 h-1.5 rounded-full', dotColors[variant])} />}
      {children}
    </span>
  );
};
