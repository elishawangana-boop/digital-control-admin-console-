export function BrandLogo({ size = 32 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <defs>
        <linearGradient id="dc-shield-grad" x1="4" y1="4" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop stopColor="#9164FF" />
          <stop offset="1" stopColor="#4B91FF" />
        </linearGradient>
      </defs>
      <rect width="36" height="36" rx="10" fill="#171A27" stroke="url(#dc-shield-grad)" strokeWidth="1.5" />
      <path
        d="M18 8L26 11.5V17.8C26 22.7 22.6 26.8 18 28.5C13.4 26.8 10 22.7 10 17.8V11.5L18 8Z"
        stroke="url(#dc-shield-grad)"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M14.5 18L17 20.5L22 15.5"
        stroke="#3CCDDC"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
