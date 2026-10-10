import { StackedMark } from "./logo";

export function AuthPanel({
  title,
  lede,
  corner,
  children,
}: {
  title: string;
  lede: string;
  corner?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <main className="sb-auth-shell relative grid min-h-screen place-items-center px-4 py-10 text-text">
      {corner}
      <div className="sb-auth-card w-full max-w-md">
        <div className="flex flex-col items-center px-8 pb-2 pt-10 text-center">
          <StackedMark />
          <h1 className="mt-6 text-[30px] font-semibold leading-9 tracking-[-0.03em]">{title}</h1>
          <p className="mt-2 max-w-[34ch] text-sm leading-6 text-text-muted">{lede}</p>
        </div>
        <div className="px-8 pb-8">{children}</div>
        <img src="/brand/sadu-band_light.svg" alt="" className="sb-theme-light h-3 w-full object-cover sb-no-flip" />
        <img src="/brand/sadu-band_dark.svg" alt="" className="sb-theme-dark h-3 w-full object-cover sb-no-flip" />
      </div>
    </main>
  );
}
