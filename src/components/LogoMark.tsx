export function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className="logo-mark"
    >
      <rect width="40" height="40" rx="10" fill="#e3b23c" />
      <path
        d="M11.5 11.5h9.2c2 0 3.6 1.6 3.6 3.6v14.4l-6.2-3.2-6.6 3.2V11.5Z"
        fill="#17251f"
      />
      <path
        d="M24.3 14.1h2.2c1.7 0 3 1.3 3 3v12.4l-5.2-2.6"
        stroke="#17251f"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity=".55"
      />
    </svg>
  );
}
