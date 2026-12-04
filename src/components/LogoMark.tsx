export function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <img
      src="/brand-icon.png"
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      className="logo-mark"
      draggable={false}
    />
  );
}
