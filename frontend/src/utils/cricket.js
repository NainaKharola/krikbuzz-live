export function getBallBadgeInfo(ball) {
  if (!ball) return { label: '•', className: 'bg-navy-700 text-slate-300 border-white/10' };

  if (ball.wicket) {
    return {
      label: 'W',
      className: 'bg-rose-500/20 text-rose-300 border-rose-500/50',
    };
  }
  const extraType = ball.extra_type || 'none';
  if (extraType === 'wide') {
    return {
      label: ball.extras > 1 ? `${ball.extras}wd` : 'wd',
      className: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    };
  }
  if (extraType.startsWith('noball')) {
    return {
      label: ball.total_runs > 1 ? `${ball.total_runs}nb` : 'nb',
      className: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
    };
  }
  if (extraType === 'bye') {
    return {
      label: `${ball.extras}b`,
      className: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
    };
  }
  if (extraType === 'legbye') {
    return {
      label: `${ball.extras}lb`,
      className: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40',
    };
  }
  if (Number(ball.runs_scored) === 6) {
    return {
      label: '6',
      className: 'bg-pitch-500 text-navy-950 border-pitch-400 font-bold',
    };
  }
  if (Number(ball.runs_scored) === 4) {
    return {
      label: '4',
      className: 'bg-emerald-500/25 text-pitch-400 border-pitch-500/60 font-bold',
    };
  }
  if (Number(ball.runs_scored) === 0) {
    return {
      label: '•',
      className: 'bg-navy-800 text-slate-400 border-white/10',
    };
  }
  return {
    label: String(ball.runs_scored),
    className: 'bg-navy-700 text-white border-white/15',
  };
}

export function formatBallOverLabel(ball) {
  if (!ball) return '0.0';
  return `${ball.over_number}.${ball.ball_number}`;
}

export function formatTime(isoString) {
  if (!isoString) return '';
  try {
    return new Date(isoString).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '';
  }
}

export function getApiErrorMessage(err, fallback = 'Something went wrong. Please try again.') {
  return (
    err?.response?.data?.error?.message ||
    err?.message ||
    fallback
  );
}
