interface LogoProps {
  className?: string;
}

export function Logo({ className = '' }: LogoProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 ${className}`}>
      <svg
        width="28"
        height="28"
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <linearGradient id="ewMarkGrad" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#9164FF" />
            <stop offset="100%" stopColor="#4B91FF" />
          </linearGradient>
        </defs>
        <rect x="1" y="1" width="30" height="30" rx="8" fill="#171A27" stroke="url(#ewMarkGrad)" strokeWidth="1.5" />
        <path
          d="M8.5 11H15.5M8.5 16H14M8.5 21H15.5M17.5 11L19.8 21L22 14.5L24.2 21L26.5 11"
          stroke="url(#ewMarkGrad)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span
        className="text-[17px] font-semibold tracking-tight text-white whitespace-nowrap shrink-0"
        style={{ fontFamily: 'var(--font-display)' }}
      >
        EW Digital Labs
      </span>
    </span>
  );
}
