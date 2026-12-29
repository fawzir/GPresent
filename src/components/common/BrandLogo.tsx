import React, { useState } from 'react';
import gpLogo from '../../assets/images/logo_gp.png';

interface BrandIconProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

export function BrandIcon({ className = '', size = 'md' }: BrandIconProps) {
  const [imgError, setImgError] = useState(false);

  const sizeMap = {
    sm: 'h-8 w-8',
    md: 'h-9 w-9',
    lg: 'h-11 w-11',
    xl: 'h-14 w-14',
  };

  const finalClass = className || sizeMap[size];

  if (imgError) {
    return (
      <div
        className={`${finalClass} rounded-xl bg-purple-950 border border-purple-500/40 flex items-center justify-center font-bold text-purple-300 select-none shadow-xs text-xs`}
        aria-label="GPresent Logo"
      >
        GP
      </div>
    );
  }

  return (
    <img
      src={gpLogo}
      alt="GPresent GP Logo"
      onError={() => setImgError(true)}
      className={`${finalClass} shrink-0 select-none rounded-xl object-contain shadow-xs`}
    />
  );
}

interface BrandLogoProps {
  className?: string;
  iconSize?: 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'light' | 'dark';
  showSubtitle?: boolean;
}

export function BrandLogo({
  className = '',
  iconSize = 'md',
  variant = 'dark',
  showSubtitle = false,
}: BrandLogoProps) {
  const isLight = variant === 'light';

  return (
    <div className={`flex items-center gap-2.5 select-none ${className}`}>
      <BrandIcon size={iconSize} />
      <div className="flex flex-col">
        <div className="flex items-center leading-none">
          <span
            className={`font-bold tracking-tight ${
              iconSize === 'sm'
                ? 'text-base'
                : iconSize === 'lg'
                  ? 'text-2xl'
                  : iconSize === 'xl'
                    ? 'text-3xl'
                    : 'text-lg'
            } ${isLight ? 'text-white' : 'text-slate-900'}`}
          >
            GPresent
          </span>
        </div>
        {showSubtitle && (
          <span
            className={`text-[10px] font-semibold tracking-wider uppercase mt-0.5 ${
              isLight ? 'text-purple-300' : 'text-purple-700'
            }`}
          >
            Geolocation Attendance
          </span>
        )}
      </div>
    </div>
  );
}
