import React, { useEffect, useState } from 'react';
import { ImageResolution } from '../types';
import { motion, AnimatePresence } from 'framer-motion';

interface VisualFeedProps {
  imageData: string | null;
  loading: boolean;
  resolution: ImageResolution;
  setResolution: (res: ImageResolution) => void;
  isMoving: boolean;
  anomalyDetected?: boolean;
  isSlipEvent?: boolean;
}

const VisualFeed: React.FC<VisualFeedProps> = ({ 
  imageData, 
  loading, 
  resolution, 
  setResolution, 
  isMoving,
  anomalyDetected,
  isSlipEvent
}) => {
  const [displayImage, setDisplayImage] = useState<string | null>(null);
  const [imageLoaded, setImageLoaded] = useState(false);
  
  const handleImageLoad = () => {
    setImageLoaded(true);
  };

  useEffect(() => {
    if (loading) {
        setImageLoaded(false);
    }
  }, [loading]);

  useEffect(() => {
    if (imageData) {
        setImageLoaded(false);
        setDisplayImage(imageData);
    }
  }, [imageData]);

  const isSignalLost = loading || !imageLoaded || !displayImage;

  return (
    <div className="h-full flex flex-col relative overflow-hidden bg-black border-b border-hud-cyan/20">
      
      {/* Header HUD */}
      <div className="absolute top-0 left-0 right-0 z-30 flex justify-between items-start p-3 bg-gradient-to-b from-black/80 to-transparent pointer-events-none">
         <div className="flex flex-col">
            <span className="text-red-500 font-mono text-xs tracking-widest flex items-center gap-2 font-bold">
               <span className={`w-1.5 h-1.5 bg-red-500 rounded-full ${!isSignalLost ? 'animate-pulse' : ''}`}></span>
               {isSignalLost ? 'ACQUIRING SIGNAL...' : 'OPTICAL FEED // LIVE'}
            </span>
            <span className="text-[9px] text-hud-teal font-mono uppercase tracking-wider opacity-70">Cam-A (Front) // 120FOV</span>
         </div>
         <div className="pointer-events-auto">
            <select 
                value={resolution} 
                onChange={(e) => setResolution(e.target.value as ImageResolution)}
                className="bg-space-900/80 text-hud-cyan text-[10px] border border-hud-cyan/30 px-2 py-1 outline-none focus:border-hud-cyan transition-colors uppercase font-mono tracking-wider cursor-pointer"
                disabled={loading}
            >
                <option value="1K">NAV MODE (1K)</option>
                <option value="2K">SCI MODE (2K)</option>
                <option value="4K">ULTRA (4K)</option>
            </select>
         </div>
      </div>

      {/* Main Viewport */}
      <div className={`flex-1 relative w-full h-full bg-space-950 flex items-center justify-center overflow-hidden ${isSlipEvent ? 'animate-[shake_0.5s_ease-in-out_infinite]' : ''}`}>
        
        {displayImage && (
            <img 
                src={displayImage} 
                onLoad={handleImageLoad} 
                className="hidden" 
                alt="Preload"
            />
        )}

        {/* Visible Image with Ken Burns Effect */}
        <AnimatePresence mode="wait">
            {displayImage && imageLoaded && !loading && (
                 <motion.img 
                    key={displayImage}
                    src={displayImage} 
                    alt="Main Feed" 
                    className="absolute inset-0 w-full h-full object-cover"
                    initial={{ scale: 1.1, opacity: 0 }}
                    animate={{ 
                        scale: 1.0, 
                        opacity: 1,
                        x: [0, -15, 10, 0], 
                        y: [0, -5, 5, 0] 
                    }}
                    transition={{ 
                        scale: { duration: 15, ease: "linear" },
                        opacity: { duration: 0.8 },
                        x: { duration: 25, repeat: Infinity, repeatType: "mirror", ease: "linear" },
                        y: { duration: 20, repeat: Infinity, repeatType: "mirror", ease: "linear" }
                    }}
                 />
            )}
        </AnimatePresence>

        {/* Dynamic Static Interference (Transmission FX) */}
        <div 
            className={`absolute inset-0 pointer-events-none z-20 bg-[url('https://grainy-gradients.vercel.app/noise.svg')] brightness-150 contrast-150 transition-opacity duration-300 ${isMoving ? 'opacity-40' : 'opacity-10'}`}
        ></div>
        
        {/* CSS Scanline */}
        <div className={`absolute inset-0 z-20 pointer-events-none bg-gradient-to-b from-transparent via-white/5 to-transparent h-1 w-full animate-[scan_3s_linear_infinite] ${isMoving ? 'opacity-50' : 'opacity-20'}`}></div>

        {/* Signal Noise (Lost) */}
        {isSignalLost && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black">
                 <div className="absolute inset-0 opacity-30 bg-[url('https://grainy-gradients.vercel.app/noise.svg')] brightness-150 contrast-150 animate-[pulse_0.1s_infinite]"></div>
                 <div className="absolute inset-0 bg-gradient-to-b from-transparent via-hud-cyan/10 to-transparent h-[10%] w-full animate-[ping_2s_linear_infinite] opacity-30" style={{ animationDuration: '3s', animationName: 'scan' }}></div>
                 
                 <div className="z-30 text-center">
                    <div className="text-hud-cyan font-mono text-xl tracking-[0.5em] font-bold animate-pulse mb-2">NO CARRIER</div>
                    <div className="text-hud-teal text-[10px] tracking-widest">SEARCHING FREQUENCY...</div>
                 </div>
            </div>
        )}

        {/* Anomaly Overlay */}
        {anomalyDetected && (
            <div className="absolute inset-0 z-40 border-4 border-red-500 animate-pulse flex items-center justify-center bg-red-500/10 backdrop-blur-[2px]">
                <div className="bg-red-950/90 border border-red-500 p-6 text-center shadow-[0_0_50px_rgba(239,68,68,0.5)]">
                    <h2 className="text-red-500 font-bold text-2xl tracking-[0.2em] mb-2 animate-pulse">AI OVERRIDE</h2>
                    <div className="text-red-300 text-xs font-mono tracking-widest uppercase">Visual Anomaly Detected</div>
                    <div className="text-red-400/60 text-[10px] font-mono mt-2">HALTING FLIGHT PLAN</div>
                </div>
            </div>
        )}

        {/* CRT Scanlines Overlay */}
        <div className="absolute inset-0 bg-[linear-gradient(rgba(18,16,16,0)_50%,rgba(0,0,0,0.25)_50%),linear-gradient(90deg,rgba(255,0,0,0.06),rgba(0,255,0,0.02),rgba(0,0,255,0.06))] z-10 background-size-[100%_2px,3px_100%] pointer-events-none mix-blend-screen opacity-50"></div>

        {/* HUD Reticles */}
        <div className="absolute inset-0 pointer-events-none z-20 opacity-40">
            <div className="absolute top-1/2 left-1/2 w-24 h-24 -ml-12 -mt-12 border border-white/20 rounded-full flex items-center justify-center">
                <div className="w-1 h-1 bg-hud-cyan"></div>
            </div>
            
            <div className="absolute top-4 left-4 w-6 h-6 border-t-2 border-l-2 border-hud-cyan/50"></div>
            <div className="absolute top-4 right-4 w-6 h-6 border-t-2 border-r-2 border-hud-cyan/50"></div>
            <div className="absolute bottom-4 left-4 w-6 h-6 border-b-2 border-l-2 border-hud-cyan/50"></div>
            <div className="absolute bottom-4 right-4 w-6 h-6 border-b-2 border-r-2 border-hud-cyan/50"></div>

            <div className="absolute bottom-8 left-1/2 -translate-x-1/2 flex gap-1">
                {[...Array(20)].map((_, i) => (
                    <div key={i} className="w-1 h-2 bg-hud-cyan/20"></div>
                ))}
            </div>
        </div>
      </div>
      
      <style>{`
        @keyframes scan {
            0% { top: -10%; }
            100% { top: 110%; }
        }
        @keyframes shake {
            0% { transform: translate(1px, 1px) rotate(0deg); }
            10% { transform: translate(-1px, -2px) rotate(-1deg); }
            20% { transform: translate(-3px, 0px) rotate(1deg); }
            30% { transform: translate(3px, 2px) rotate(0deg); }
            40% { transform: translate(1px, -1px) rotate(1deg); }
            50% { transform: translate(-1px, 2px) rotate(-1deg); }
            60% { transform: translate(-3px, 1px) rotate(0deg); }
            70% { transform: translate(3px, 1px) rotate(-1deg); }
            80% { transform: translate(-1px, -1px) rotate(1deg); }
            90% { transform: translate(1px, 2px) rotate(0deg); }
            100% { transform: translate(1px, -2px) rotate(-1deg); }
        }
      `}</style>
    </div>
  );
};

export default VisualFeed;