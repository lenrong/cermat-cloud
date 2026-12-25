import { useId } from 'react';

interface PerbendaharaanLogoProps {
  className?: string;
  variant?: 'color' | 'mono';
}

export function PerbendaharaanLogo({
  className = 'w-9 h-9',
  variant = 'color',
}: PerbendaharaanLogoProps) {
  const uid = useId().replace(/:/g, '');
  const shieldBgId = `pp-bg-${uid}`;
  const shieldStrokeId = `pp-stroke-${uid}`;
  const streamsId = `pp-streams-${uid}`;
  const goldId = `pp-gold-${uid}`;

  if (variant === 'mono') {
    return (
      <svg
        viewBox="0 0 64 64"
        fill="none"
        className={className}
        role="img"
        aria-label="Logo Monokrom Portal Perbendaharaan BPKAD Kabupaten Mamuju"
      >
        <path
          d="M32 4L54 12.2V30.4C54 44.8 44.4 55.2 32 59.6C19.6 55.2 10 44.8 10 30.4V12.2L32 4Z"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <path
          d="M19 18.5C24.5 18.5 27.5 21.5 32 25.5"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <path
          d="M32 13.5V25.5"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <path
          d="M45 18.5C39.5 18.5 36.5 21.5 32 25.5"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <circle cx="32" cy="25.5" r="3" fill="currentColor" />
        <path
          d="M21.5 35.5L29.5 43.2L43.5 29"
          stroke="currentColor"
          strokeWidth="3.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M21.5 47.5Q32 52.2 42.5 47.5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      role="img"
      aria-label="Logo Portal Perbendaharaan BPKAD Kabupaten Mamuju"
    >
      <defs>
        <linearGradient id={shieldBgId} x1="12" y1="6" x2="52" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E3A8A" />
          <stop offset="55%" stopColor="#0F172A" />
          <stop offset="100%" stopColor="#090D16" />
        </linearGradient>
        <linearGradient id={shieldStrokeId} x1="10" y1="4" x2="54" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#60A5FA" />
          <stop offset="50%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>
        <linearGradient id={streamsId} x1="18" y1="13" x2="46" y2="27" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="50%" stopColor="#93C5FD" />
          <stop offset="100%" stopColor="#60A5FA" />
        </linearGradient>
        <linearGradient id={goldId} x1="20" y1="24" x2="44" y2="52" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE68A" />
          <stop offset="50%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#D97706" />
        </linearGradient>
      </defs>

      <path
        d="M32 4L54 12.2V30.4C54 44.8 44.4 55.2 32 59.6C19.6 55.2 10 44.8 10 30.4V12.2L32 4Z"
        fill={`url(#${shieldBgId})`}
        stroke={`url(#${shieldStrokeId})`}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M32 8.2L50 15V30.2C50 42.3 42.1 51.1 32 55C21.9 51.1 14 42.3 14 30.2V15L32 8.2Z"
        stroke="#94A3B8"
        strokeOpacity="0.22"
        strokeWidth="1"
        strokeLinejoin="round"
      />
      <path
        d="M19 18.5C24.5 18.5 27.5 21.5 32 25.5"
        stroke={`url(#${streamsId})`}
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <path
        d="M32 13.5V25.5"
        stroke="#BAE6FD"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <path
        d="M45 18.5C39.5 18.5 36.5 21.5 32 25.5"
        stroke={`url(#${streamsId})`}
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <circle cx="32" cy="25.5" r="3.2" fill={`url(#${goldId})`} />
      <circle cx="32" cy="25.5" r="1.2" fill="#FEF3C7" />
      <path
        d="M21.5 35.5L29.5 43.2L43.5 29"
        stroke="#F8FAFC"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M21.5 47.5Q32 52.2 42.5 47.5"
        stroke={`url(#${goldId})`}
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
