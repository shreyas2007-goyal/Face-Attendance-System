export function BrandMark({ size = 30 }: { size?: number }) {
  return (
    <img
      src="/logo.svg"
      alt=""
      width={size}
      height={size}
      className="shrink-0 rounded-[8px] select-none"
      aria-hidden="true"
    />
  );
}
