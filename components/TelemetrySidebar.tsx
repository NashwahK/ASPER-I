import React from 'react';
import { RoverState, SystemStatus } from '../types';

interface TelemetrySidebarProps {
  state: RoverState;
  onGenerateReport?: () => void;
  missionStarted?: boolean;
}

const TelemetrySidebar: React.FC<TelemetrySidebarProps> = ({ state, onGenerateReport, missionStarted }) => {
  const getHealthColor = (status: SystemStatus) => {
    switch (status) {
      case SystemStatus.NOMINAL: return 'text-green-400';
      case SystemStatus.WARNING: return 'text-amber-400';
      case SystemStatus.CRITICAL: return 'text-red-500';
      default: return 'text-slate-500';
    }
  };

  return (
    <div className="h-full flex flex-col font-mono text-sm relative overflow-hidden bg-space-900/50">
      
      <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-transparent via-hud-cyan/50 to-transparent"></div>

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto p-4 pb-24 scrollbar-hide">
        <div className="text-[10px] text-hud-teal border-b border-white/5 pb-1 mb-4 tracking-widest uppercase flex justify-between">
          <span>Orbital Telemetry</span>
          <span className="animate-pulse">● LIVE</span>
        </div>

        {/* System Status */}
        <div className="mb-6 p-3 bg-space-950/50 border border-white/5 relative overflow-hidden">
          <div className="absolute top-0 right-0 w-4 h-4 border-t border-r border-hud-cyan/30"></div>
          <div className="text-slate-400 text-[10px] mb-1 uppercase tracking-wider">System Integrity</div>
          <div className={`text-xl font-bold tracking-wider ${getHealthColor(state.system_status)}`}>
            {state.system_status}
          </div>
        </div>

        {/* Battery */}
        <div className="mb-6">
          <div className="flex justify-between items-end mb-1">
             <div className="text-slate-400 text-[10px] uppercase">Power Cell</div>
             <div className="text-hud-cyan font-bold">{state.battery.percentage.toFixed(1)}%</div>
          </div>
          <div className="w-full bg-space-950 h-2 overflow-hidden border border-white/10">
            <div 
              className={`h-full transition-all duration-500 ${state.battery.percentage < 20 ? 'bg-red-500' : 'bg-hud-cyan'}`}
              style={{ width: `${state.battery.percentage}%` }}
            />
          </div>
          <div className="flex justify-between mt-1 text-[10px] text-hud-teal">
             <span>{state.battery.voltage}V</span>
             {state.battery.charging && <span className="text-amber-400 animate-pulse">SOLAR_ARR_ACTV</span>}
          </div>
        </div>

        {/* Environment Grid */}
        <div className="mb-6 grid grid-cols-2 gap-3">
          <div className="bg-space-950/50 p-2 border border-white/5">
            <div className="text-slate-400 text-[10px] mb-1">TEMP (EXT)</div>
            <div className="text-cyan-100 font-bold">{state.environment.temperature_celsius}°C</div>
          </div>
          <div className="bg-space-950/50 p-2 border border-white/5">
            <div className="text-slate-400 text-[10px] mb-1">RAD LEVEL</div>
            <div className="text-amber-500 font-bold">{state.environment.radiation_level} mSv</div>
          </div>
        </div>

        {/* Inventory */}
        <div className="mb-4">
          <div className="text-[10px] text-hud-teal border-b border-white/5 pb-1 mb-2 tracking-widest uppercase">
             Geological Manifest
          </div>
          {state.inventory.length === 0 ? (
              <div className="text-slate-600 italic text-xs py-4 text-center border border-dashed border-white/5 bg-space-950/30">
                 AWAITING SAMPLES
              </div>
          ) : (
              <ul className="space-y-2">
                  {state.inventory.map((item, idx) => (
                      <li key={idx} className="bg-space-800/30 p-2 border-l-2 border-purple-500 flex justify-between items-center group hover:bg-space-800/50 transition-colors">
                          <div>
                             <div className="text-purple-300 font-bold text-xs">{item.type}</div>
                             <div className="text-[9px] text-slate-500">{item.id}</div>
                          </div>
                          <span className="text-slate-300 text-xs font-mono">{item.quantity_grams}g</span>
                      </li>
                  ))}
              </ul>
          )}
        </div>
      </div>

      {/* Footer Controls */}
      <div className="absolute bottom-0 left-0 right-0 bg-space-900/95 border-t border-hud-cyan/20 p-4 z-50 backdrop-blur-sm">
         <div className="text-hud-cyan text-[9px] tracking-[0.2em] mb-3 flex items-center gap-2 uppercase font-bold">
            <div className={`w-1.5 h-1.5 rounded-full ${missionStarted ? 'bg-hud-cyan animate-ping' : 'bg-slate-700'}`}></div>
            Mission Data Uplink
         </div>
         
         <button 
            disabled={!missionStarted}
            onClick={onGenerateReport}
            className={`
                w-full border py-3 text-xs tracking-widest font-bold uppercase transition-all
                ${missionStarted 
                   ? 'bg-hud-cyan/10 border-hud-cyan/50 text-hud-cyan hover:bg-hud-cyan hover:text-black hover:shadow-[0_0_20px_rgba(6,182,212,0.4)]' 
                   : 'bg-space-950 border-space-800 text-slate-600 cursor-not-allowed'}
            `}
         >
            {missionStarted ? "Download Packet" : "Standby"}
         </button>
      </div>
    </div>
  );
};

export default TelemetrySidebar;