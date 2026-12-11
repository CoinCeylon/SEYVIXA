import React from 'react';
import { cn } from '../../lib/utils';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, error, helperText, leftIcon, rightIcon, ...props }, ref) => {
    return (
      <div className="w-full space-y-1.5 text-left">
        {label && (
          <label className="block text-xs font-medium text-[#111118]">
            {label}
          </label>
        )}
        <div className="relative flex items-center">
          {leftIcon && (
            <div className="absolute left-3 text-[#707074] pointer-events-none">
              {leftIcon}
            </div>
          )}
          <input
            ref={ref}
            className={cn(
              "w-full rounded-lg border border-[#E8E8EE] bg-white px-3.5 py-2 text-sm text-[#111118] placeholder:text-[#9E9EA4] focus:border-[#61308C] focus:outline-none focus:ring-2 focus:ring-[#61308C]/20 transition-all duration-150 disabled:bg-[#F8F8FC] disabled:cursor-not-allowed",
              leftIcon && "pl-9",
              rightIcon && "pr-9",
              error && "border-[#DC5656] focus:border-[#DC5656] focus:ring-[#DC5656]/20",
              className
            )}
            {...props}
          />
          {rightIcon && (
            <div className="absolute right-3 text-[#707074]">
              {rightIcon}
            </div>
          )}
        </div>
        {error && <p className="text-xs text-[#DC5656]">{error}</p>}
        {helperText && !error && <p className="text-xs text-[#707074]">{helperText}</p>}
      </div>
    );
  }
);

Input.displayName = 'Input';
