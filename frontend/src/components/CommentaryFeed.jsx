import { Sparkles } from 'lucide-react';
import { BallBadge } from './BallBadge.jsx';
import { formatBallOverLabel, formatTime } from '../utils/cricket.js';

export function CommentaryFeed({ balls = [], maxItems = 30 }) {
  const recentBalls = [...balls].reverse().slice(0, maxItems);

  return (
    <section aria-label="Ball-by-ball commentary" className="card overflow-hidden">
      <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
        <h2 className="text-base font-bold text-white">Ball-by-Ball Commentary</h2>
        <span className="text-xs font-mono text-slate-400">
          {balls.length} total delivered
        </span>
      </div>

      {recentBalls.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-400">
          No deliveries yet. Live commentary will stream here every 3 seconds.
        </div>
      ) : (
        <ul className="divide-y divide-white/5 max-h-[540px] overflow-y-auto">
          {recentBalls.map((ball) => (
            <li
              key={ball.seq}
              className="px-5 py-4 hover:bg-white/[0.02] transition-colors flex items-start gap-4 animate-ball-in"
            >
              <div className="flex flex-col items-center gap-1 shrink-0 w-12">
                <span className="font-mono text-xs font-bold text-slate-300">
                  {formatBallOverLabel(ball)}
                </span>
                <BallBadge ball={ball} size="sm" />
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400 mb-1">
                  <span className="font-mono text-pitch-400/90">#{ball.seq}</span>
                  <span>•</span>
                  <span className="text-slate-300 font-medium">{ball.bowler}</span>
                  <span>to</span>
                  <span className="text-white font-medium">{ball.batter}</span>
                  {ball.commentary_source === 'ai' && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-pitch-500/15 text-pitch-400 text-[10px] font-semibold">
                      <Sparkles className="w-2.5 h-2.5" aria-hidden="true" />
                      AI
                    </span>
                  )}
                  {ball.created_at && (
                    <span className="ml-auto font-mono text-[11px] text-slate-500">
                      {formatTime(ball.created_at)}
                    </span>
                  )}
                </div>
                <p className="text-sm text-slate-200 leading-relaxed">
                  {ball.commentary || 'Delivery recorded.'}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
