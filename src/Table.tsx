import { hue, type Member } from './council';

/** The council table: one coloured seat for each AI. The ones at work light up. */
export function Table({ seats, busy = [], idle, size = 64, label }: { seats: Member[]; busy?: Member[]; idle?: boolean; size?: number; label?: string }) {
  const n = Math.max(seats.length, 1);
  return (
    <svg className="table" viewBox="0 0 100 76" width={size} height={size * 0.76} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <ellipse className="wood" cx="50" cy="38" rx="23" ry="14" />
      {seats.map((m, i) => {
        const a = (2 * Math.PI * i) / n - Math.PI / 2;
        return <circle key={m} style={hue(m)} className={busy.includes(m) ? 'speaks' : busy.length || idle ? 'listens' : ''} cx={50 + 41 * Math.cos(a)} cy={38 + 29 * Math.sin(a)} r={n > 9 ? 5 : 6.5} />;
      })}
    </svg>
  );
}
