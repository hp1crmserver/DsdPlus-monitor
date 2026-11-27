interface AppLogoProps {
  className?: string;
}

export function AppLogo({ className = 'w-8 h-8' }: AppLogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect
        width="64"
        height="64"
        rx="14"
        className="fill-sky-600 dark:fill-[#0f172a]"
      />
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="12"
        className="stroke-sky-300/60 dark:stroke-[#38bdf8]/40"
        strokeWidth="2"
      />
      <path
        d="M16 42C11.5 36.5 11.5 27.5 16 22"
        className="stroke-sky-100 dark:stroke-[#38bdf8]"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        d="M21.5 37.5C18.8 34.2 18.8 29.8 21.5 26.5"
        className="stroke-cyan-200 dark:stroke-[#22d3ee]"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        d="M48 42C52.5 36.5 52.5 27.5 48 22"
        className="stroke-sky-100 dark:stroke-[#38bdf8]"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        d="M42.5 37.5C45.2 34.2 45.2 29.8 42.5 26.5"
        className="stroke-cyan-200 dark:stroke-[#22d3ee]"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        d="M32 32V51"
        stroke="#ffffff"
        strokeWidth="3.4"
        strokeLinecap="round"
      />
      <path
        d="M24 51L32 37L40 51"
        className="stroke-sky-200 dark:stroke-[#38bdf8]"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M27.5 45.5H36.5"
        className="stroke-sky-200 dark:stroke-[#38bdf8]"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <circle cx="32" cy="27" r="4.5" fill="#4ade80" />
      <circle cx="32" cy="27" r="7.5" stroke="#4ade80" strokeOpacity="0.45" strokeWidth="2" />
    </svg>
  );
}
