import { Wifi, WifiOff, RefreshCw } from 'lucide-react';

const STATUS_META = {
  live: {
    label: 'Live',
    aria: 'WebSocket connected and receiving live updates',
    className: 'bg-pitch-500/15 text-pitch-400 border-pitch-500/40',
    dotClass: 'bg-pitch-400 animate-pulse-live',
    Icon: Wifi,
  },
  connecting: {
    label: 'Connecting',
    aria: 'Connecting to live match stream',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    dotClass: 'bg-amber-400 animate-pulse',
    Icon: RefreshCw,
  },
  reconnecting: {
    label: 'Reconnecting',
    aria: 'Connection lost, attempting to reconnect and replay missed balls',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    dotClass: 'bg-amber-400 animate-pulse',
    Icon: RefreshCw,
  },
  offline: {
    label: 'Offline',
    aria: 'Disconnected from live stream',
    className: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
    dotClass: 'bg-rose-400',
    Icon: WifiOff,
  },
};

export function ConnectionStatus({ status = 'connecting', lastSeq }) {
  const meta = STATUS_META[status] || STATUS_META.offline;
  const Icon = meta.Icon;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={meta.aria}
      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold border ${meta.className}`}
    >
      <span className={`w-2 h-2 rounded-full ${meta.dotClass}`} aria-hidden="true" />
      <Icon
        className={`w-3.5 h-3.5 ${status === 'reconnecting' || status === 'connecting' ? 'animate-spin' : ''}`}
        aria-hidden="true"
      />
      <span>{meta.label}</span>
      {typeof lastSeq === 'number' && lastSeq > 0 && (
        <span className="hidden sm:inline font-mono text-[11px] opacity-80">#{lastSeq}</span>
      )}
    </div>
  );
}
