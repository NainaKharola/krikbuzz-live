import { getBallBadgeInfo } from '../utils/cricket.js';

export function BallBadge({ ball, size = 'md' }) {
  const info = getBallBadgeInfo(ball);
  const sizeClass =
    size === 'sm'
      ? 'min-w-[2rem] h-8 px-1.5 text-xs'
      : 'min-w-[2.5rem] h-10 px-2 text-sm';

  return (
    <span
      title={ball?.commentary || ''}
      aria-label={`Ball ${ball?.over_number}.${ball?.ball_number}: ${info.label}`}
      className={`inline-flex items-center justify-center rounded-xl border font-mono font-semibold shrink-0 transition-transform duration-150 ${sizeClass} ${info.className}`}
    >
      {info.label}
    </span>
  );
}
