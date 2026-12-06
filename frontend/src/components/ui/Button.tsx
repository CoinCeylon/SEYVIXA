import React from 'react';
import { cn } from '../../lib/utils';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'dark' | 'outline' | 'ghost' | 'danger' | 'accent';
  size?: 'xs' | 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = 'primary',
      size = 'md',
      isLoading = false,
      leftIcon,
      rightIcon,
      children,
      disabled,
      ...props
    },
    ref
  ) => {
    const baseStyles = "inline-flex items-center justify-center font-medium transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-[#7066D8]/30 disabled:opacity-50 disabled:cursor-not-allowed select-none active:scale-[0.98]";

    const sizeStyles = {
      xs: "text-xs px-2.5 py-1 rounded-md gap-1.5 font-medium",
      sm: "text-xs px-3.5 py-1.5 rounded-md gap-1.5 font-medium tracking-wide",
      md: "text-sm px-4 py-2 rounded-lg gap-2 font-medium tracking-normal",
      lg: "text-base px-6 py-2.5 rounded-lg gap-2.5 font-semibold",
    };

    const variantStyles = {
      primary: "bg-[#7066D8] text-white hover:bg-[#5E54C8] shadow-sm hover:shadow",
      dark: "bg-[#111118] text-white hover:bg-[#23232F] shadow-sm hover:shadow-subtle",
      secondary: "bg-white text-[#111118] border border-[#E8E8EE] hover:bg-[#F8F8FC] hover:border-[#D8D8DF] shadow-subtle",
      outline: "bg-transparent text-[#111118] border border-[#E8E8EE] hover:bg-[#F8F8FC] hover:text-[#7066D8]",
      ghost: "bg-transparent text-[#707074] hover:text-[#111118] hover:bg-[#F8F8FC]",
      danger: "bg-[#DC5656] text-white hover:bg-[#C94747]",
      accent: "bg-[#E9E8FF] text-[#7066D8] hover:bg-[#DCD8FF] font-semibold",
    };

    return (
      <button
        ref={ref}
        disabled={disabled || isLoading}
        className={cn(baseStyles, sizeStyles[size], variantStyles[variant], className)}
        {...props}
      >
        {isLoading && (
          <svg className="animate-spin -ml-1 mr-2 h-4 w-4" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
          </svg>
        )}
        {!isLoading && leftIcon}
        <span>{children}</span>
        {!isLoading && rightIcon}
      </button>
    );
  }
);

Button.displayName = 'Button';
