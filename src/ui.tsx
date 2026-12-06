// Shared small UI pieces.

export function Stepper({ label, value, step, min, onChange }: { label: string; value: number; step: number; min: number; onChange: (v: number) => void }) {
  return (
    <div class="stepper">
      <button aria-label={`Less ${label}`} onClick={() => onChange(Math.max(min, value - step))}>−</button>
      <div class="stepper-val">
        <div class="num">{value}</div>
        <div class="muted small">{label}</div>
      </div>
      <button aria-label={`More ${label}`} onClick={() => onChange(value + step)}>+</button>
    </div>
  )
}
