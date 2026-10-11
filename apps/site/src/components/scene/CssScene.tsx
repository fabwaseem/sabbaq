export function CssScene({ step, label }: { step: number; label: string }) {
  return (
    <div className="css-scene" data-step={step}>
      <div className="skyline" aria-hidden="true">
        <span className="b b1" />
        <span className="b b2" />
        <span className="b b3" />
        <span className="b b4" />
        <span className="b b5" />
        <span className="hub" />
        <span className="path" />
        <span className="token" />
      </div>
      <p className="scene-step">
        <bdi dir="ltr">{String(step + 1).padStart(2, "0")}</bdi>
        <span>{label}</span>
      </p>
    </div>
  );
}
