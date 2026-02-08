import React, { useEffect, useRef } from 'react';
import { LogEntry } from '../types';

interface ThinkingLogProps {
  logs: LogEntry[];
}

const ThinkingLog: React.FC<ThinkingLogProps> = ({ logs }) => {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  return (
    <div className="h-full bg-space-950/50 flex flex-col font-mono text-sm relative">
      <div className="absolute top-0 left-0 bg-hud-cyan/20 px-2 py-0.5 text-[9px] text-hud-cyan z-10">
          EVENT LOG
      </div>
      
      <div className="flex-1 overflow-y-auto p-4 space-y-1 pt-6 scrollbar-hide">
        {logs.map((log) => (
          <div key={log.id} className="flex gap-2">
            <span className="text-slate-600 shrink-0 text-xs">[{new Date(log.timestamp).toLocaleTimeString([], {hour12: false})}]</span>
            <span className={`shrink-0 font-bold ${
                log.source === 'AI_REASONING' ? 'text-hud-cyan' :
                log.source === 'GEOLOGY' ? 'text-purple-400' : 'text-green-400'
            }`}>
                {log.source}:
            </span>
            <span className="text-slate-300 break-words text-xs">{log.message}</span>
          </div>
        ))}
        <div ref={endRef} />
      </div>
    </div>
  );
};

export default ThinkingLog;