import { useState } from 'react';
import { BadgeCheck } from 'lucide-react';

export function BrandEmblem({ className = 'w-9 h-9' }: { className?: string }) {
  return (
    <div
      className={`${className} rounded-xl bg-gradient-to-br from-[#0066FF] to-[#1D4ED8] flex items-center justify-center shadow-sm shrink-0`}
    >
      <svg viewBox="0 0 64 64" className="w-[70%] h-[70%]" fill="none" aria-hidden="true">
        <path
          d="M14 14C14 10.686 16.686 8 20 8H44C47.314 8 50 10.686 50 14V36C50 39.314 47.314 42 44 42H28L16 52V42H20C16.686 42 14 39.314 14 36V14Z"
          fill="#FFFFFF"
          fillOpacity="0.96"
        />
        <path
          d="M23 20H27.5V31H35V35H23V20Z"
          fill="#0066FF"
        />
        <path
          d="M39 19L40.4 22.1L43.5 23.5L40.4 24.9L39 28L37.6 24.9L34.5 23.5L37.6 22.1L39 19Z"
          fill="#1D4ED8"
        />
      </svg>
    </div>
  );
}

export function VerifiedBadge({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <BadgeCheck
      className={`${className} text-[#0066FF] dark:text-[#3B82F6] shrink-0`}
      aria-label="Verified account"
    />
  );
}

const AVATAR_TONES = [
  'from-[#0066FF] to-[#1D4ED8]',
  'from-[#0284C7] to-[#0369A1]',
  'from-[#2563EB] to-[#4F46E5]',
  'from-[#0F766E] to-[#0E7490]',
  'from-[#334155] to-[#0F172A]',
];

function getTone(seed: string): string {
  let sum = 0;
  for (let i = 0; i < seed.length; i++) sum += seed.charCodeAt(i);
  return AVATAR_TONES[sum % AVATAR_TONES.length];
}

export function UserAvatar({
  src,
  name,
  size = 'md',
  className = '',
  online,
}: {
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  online?: boolean;
}) {
  const [errored, setErrored] = useState(false);
  const sizeClass = {
    xs: 'w-7 h-7 text-[11px]',
    sm: 'w-9 h-9 text-xs',
    md: 'w-11 h-11 text-sm',
    lg: 'w-14 h-14 text-lg',
    xl: 'w-24 h-24 text-3xl',
  }[size];
  const dotClass = {
    xs: 'w-2 h-2',
    sm: 'w-2.5 h-2.5',
    md: 'w-3 h-3',
    lg: 'w-3.5 h-3.5',
    xl: 'w-4 h-4',
  }[size];

  const initials = (name || 'U')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className={`relative shrink-0 ${className}`}>
      {src && !errored ? (
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setErrored(true)}
          className={`${sizeClass} rounded-full object-cover border border-slate-200/80 dark:border-slate-700/80`}
        />
      ) : (
        <div
          className={`${sizeClass} rounded-full bg-gradient-to-br ${getTone(
            name
          )} text-white font-display font-bold flex items-center justify-center select-none`}
          aria-label={name}
        >
          {initials || 'U'}
        </div>
      )}
      {online !== undefined && online && (
        <span
          className={`absolute bottom-0 right-0 ${dotClass} rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#111622]`}
          aria-label="Online"
        />
      )}
    </div>
  );
}
