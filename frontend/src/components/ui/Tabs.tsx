import React from 'react';
import { cn } from '../../lib/utils';

interface TabItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  badge?: string | number;
}

interface TabsProps {
  tabs: TabItem[];
  activeTab: string;
  onChange: (id: string) => void;
  className?: string;
  variant?: 'pills' | 'underline';
}

export const Tabs: React.FC<TabsProps> = ({
  tabs,
  activeTab,
  onChange,
  className,
  variant = 'underline',
}) => {
  if (variant === 'pills') {
    return (
      <div className={cn("flex items-center gap-1.5 p-1 bg-[#F8F8FC] border border-[#E8E8EE] rounded-lg", className)}>
        {tabs.map((tab) => {
          const isActive = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              onClick={() => onChange(tab.id)}
              className={cn(
                "flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-md transition-all duration-150 select-none",
                isActive
                  ? "bg-white text-[#111118] shadow-subtle border border-[#E8E8EE]"
                  : "text-[#707074] hover:text-[#111118] hover:bg-[#EAEAEA]/50"
              )}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span className={cn(
                  "px-1.5 py-0.2 rounded-full text-[10px] font-mono",
                  isActive ? "bg-[#E9E8FF] text-[#7066D8]" : "bg-[#E8E8EE] text-[#707074]"
                )}>
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className={cn("flex items-center gap-6 border-b border-[#E8E8EE]", className)}>
      {tabs.map((tab) => {
        const isActive = tab.id === activeTab;
        return (
          <button
            key={tab.id}
            onClick={() => onChange(tab.id)}
            className={cn(
              "flex items-center gap-2 py-3 text-sm font-medium border-b-2 transition-all duration-150 select-none relative",
              isActive
                ? "border-[#7066D8] text-[#111118] font-semibold"
                : "border-transparent text-[#707074] hover:text-[#111118] hover:border-[#E8E8EE]"
            )}
          >
            {tab.icon}
            <span>{tab.label}</span>
            {tab.badge !== undefined && (
              <span className={cn(
                "px-1.5 py-0.5 rounded-full text-[10px] font-mono",
                isActive ? "bg-[#E9E8FF] text-[#7066D8]" : "bg-[#F0F0F5] text-[#707074]"
              )}>
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};
