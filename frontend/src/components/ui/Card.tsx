import React from 'react';
import { cn } from '../../lib/utils';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'subtle' | 'dark' | 'interactive';
}

export const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, variant = 'default', children, ...props }, ref) => {
    const variantStyles = {
      default: 'bg-white border border-[#E8E8EE] shadow-subtle rounded-xl',
      subtle: 'bg-[#F8F8FC] border border-[#E8E8EE] rounded-xl',
      dark: 'bg-[#111118] border border-[#23232F] text-white shadow-dark rounded-xl',
      interactive: 'bg-white border border-[#E8E8EE] hover:border-[#D0CEF2] hover:shadow-card transition-all duration-200 cursor-pointer rounded-xl',
    };

    return (
      <div
        ref={ref}
        className={cn(variantStyles[variant], className)}
        {...props}
      >
        {children}
      </div>
    );
  }
);

Card.displayName = 'Card';
