import React, { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';

interface RadarViewProps {
  x: number;
  y: number;
  heading: number;
  trail: { x: number; y: number }[];
  waypoints: { x: number; y: number }[];
  currentWaypointIndex: number;
  isSlipEvent?: boolean;
}

const RadarView: React.FC<RadarViewProps> = ({ 
  x, 
  y, 
  heading, 
  trail, 
  waypoints, 
  currentWaypointIndex,
  isSlipEvent 
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // --- AUTO-SCALING LOGIC ---
  // 1. Gather all points of interest
  const allPoints = [
      { x, y }, // Current Rover Pos
      ...trail,
      ...waypoints
  ];

  // 2. Calculate Bounds
  let minX = allPoints[0]?.x ?? 0;
  let maxX = allPoints[0]?.x ?? 0;
  let minY = allPoints[0]?.y ?? 0;
  let maxY = allPoints[0]?.y ?? 0;

  allPoints.forEach(p => {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
  });

  // 3. Determine Scale & Offset
  // Canvas is 400x400. We want 10% padding on each side -> 320x320 usable.
  const CANVAS_SIZE = 400;
  const PADDING = 40;
  const USABLE_SIZE = CANVAS_SIZE - (PADDING * 2);

  const rangeX = Math.max(Math.abs(maxX - minX), 10); // Minimum 10 units to prevent zoom-in on single point
  const rangeY = Math.max(Math.abs(maxY - minY), 10);

  // Use the smaller scale to fit both dimensions (contain)
  const scale = Math.min(USABLE_SIZE / rangeX, USABLE_SIZE / rangeY);

  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;

  // Transform Functions
  const toPixel = (val: number) => (val - centerX) * scale + (CANVAS_SIZE / 2);
  const toPixelY = (val: number) => -(val - centerY) * scale + (CANVAS_SIZE / 2); // Invert Y for canvas

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const renderGrid = () => {
      const width = canvas.width;
      const height = canvas.height;

      // Clear
      ctx.clearRect(0, 0, width, height);

      // Draw Dynamic Grid
      ctx.strokeStyle = 'rgba(6, 182, 212, 0.1)'; 
      ctx.lineWidth = 1;
      ctx.setLineDash([]); 
      
      // Calculate grid spacing based on scale to keep it looking sane
      // e.g., if scale is 10 (1 unit = 10px), grid every 10 units?
      // Let's just draw a fixed pixel grid for "screen" feel, 
      // or map coordinates. Let's do screen grid for the "Sensor" look.
      const gridSize = 50;
      
      for (let i = 0; i <= width; i += gridSize) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, height); ctx.stroke();
      }
      for (let i = 0; i <= height; i += gridSize) {
        ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(width, i); ctx.stroke();
      }

      // Draw Center Crosshair (0,0 relative to map center)
      ctx.strokeStyle = 'rgba(6, 182, 212, 0.3)';
      ctx.beginPath();
      ctx.moveTo(width/2 - 10, height/2); ctx.lineTo(width/2 + 10, height/2);
      ctx.moveTo(width/2, height/2 - 10); ctx.lineTo(width/2, height/2 + 10);
      ctx.stroke();

      // 1. Draw Historical Trail (DASHED)
      if (trail.length > 1) {
        ctx.strokeStyle = 'rgba(20, 184, 166, 0.5)'; // Teal-500
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 5]); // Dashed line
        ctx.beginPath();
        
        ctx.moveTo(toPixel(trail[0].x), toPixelY(trail[0].y));
        for (let i = 1; i < trail.length; i++) {
            ctx.lineTo(toPixel(trail[i].x), toPixelY(trail[i].y));
        }
        ctx.stroke();
        ctx.setLineDash([]); // Reset
      }

      // 2. Draw Mission Segments
      if (waypoints.length > 0) {
        ctx.lineWidth = 2;
        ctx.setLineDash([]);
        
        const startPoint = trail.length > 0 ? trail[trail.length - 1] : { x, y };
        
        // Draw line from current pos to WP 0 (if valid)
        // We only draw this if we are actively moving to WP 0 or haven't reached it.
        // Actually, let's just draw segments between waypoints, and maybe from rover to next WP.
        
        // Rover -> Next Waypoint (The "Active" leg)
        if (currentWaypointIndex < waypoints.length) {
            const nextWP = waypoints[Math.max(0, currentWaypointIndex + 1 > waypoints.length ? waypoints.length - 1 : currentWaypointIndex + 1) - 1]; // logic is tricky here.
            // Simplified: Draw lines between all sequential waypoints.
            // Color them based on completion.
        }

        // Segment 0: Start(or previous) -> WP0
        // To simplify visual clutter, we just draw the chain of waypoints.
        
        for (let i = 0; i < waypoints.length; i++) {
             // If i=0, we can draw from rover? No, keep it static plan.
             if (i < waypoints.length - 1) {
                 const wpStart = waypoints[i];
                 const wpEnd = waypoints[i+1];
                 const isSegDone = currentWaypointIndex >= (i + 1);
                 
                 ctx.strokeStyle = isSegDone ? '#22c55e' : '#06b6d4';
                 if (!isSegDone) { ctx.shadowBlur = 5; ctx.shadowColor = '#06b6d4'; } else { ctx.shadowBlur = 0; }

                 ctx.beginPath();
                 ctx.moveTo(toPixel(wpStart.x), toPixelY(wpStart.y));
                 ctx.lineTo(toPixel(wpEnd.x), toPixelY(wpEnd.y));
                 ctx.stroke();
             }
        }
        
        // Draw line from Rover to current target
        if (currentWaypointIndex + 1 < waypoints.length && currentWaypointIndex + 1 >= 0) {
            const target = waypoints[currentWaypointIndex + 1];
             ctx.strokeStyle = '#f59e0b'; // Amber for active leg
             ctx.setLineDash([2, 2]);
             ctx.beginPath();
             ctx.moveTo(toPixel(x), toPixelY(y));
             ctx.lineTo(toPixel(target.x), toPixelY(target.y));
             ctx.stroke();
             ctx.setLineDash([]);
        }
        ctx.shadowBlur = 0;
      }

      // 3. Draw Waypoints
      waypoints.forEach((wp, idx) => {
          const px = toPixel(wp.x);
          const py = toPixelY(wp.y);
          
          const isCompleted = idx <= currentWaypointIndex;
          const isNext = idx === currentWaypointIndex + 1;

          if (isCompleted) {
            // Completed: Solid Green Dot
            ctx.fillStyle = '#22c55e'; 
            ctx.beginPath();
            ctx.arc(px, py, 3, 0, Math.PI * 2);
            ctx.fill();
          } else {
             // Future: Hollow Circle
             ctx.strokeStyle = isNext ? '#06b6d4' : 'rgba(6, 182, 212, 0.3)'; 
             ctx.lineWidth = isNext ? 2 : 1;
             ctx.beginPath();
             ctx.arc(px, py, isNext ? 5 : 4, 0, Math.PI * 2);
             ctx.stroke();
             
             // Label
             ctx.fillStyle = isNext ? '#06b6d4' : 'rgba(6, 182, 212, 0.5)';
             ctx.font = "8px monospace";
             ctx.fillText(`#${idx + 1}`, px + 6, py - 6);
          }
      });
    };

    renderGrid();
    const observer = new MutationObserver(renderGrid);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
    return () => observer.disconnect();

  }, [trail, waypoints, currentWaypointIndex, x, y, scale, centerX, centerY]);

  // Handle Wheel Slip Jitter
  const jitterX = isSlipEvent ? (Math.random() * 10 - 5) : 0;
  const jitterY = isSlipEvent ? (Math.random() * 10 - 5) : 0;

  return (
    <div className="relative w-full h-full overflow-hidden bg-space-950">
      {/* Base Grid Layer */}
      <canvas 
        ref={canvasRef} 
        width={400} 
        height={400} 
        className="absolute inset-0 w-full h-full object-cover"
      />

      {/* Sonar Sweep Animation */}
      <div className="absolute inset-0 pointer-events-none animate-[spin_4s_linear_infinite]">
         <div className="w-full h-1/2 bg-gradient-to-b from-transparent to-cyan-500/10 border-b border-cyan-500/50 blur-[1px]"></div>
      </div>

      {/* Rover Icon */}
      <motion.div
        className="absolute w-6 h-6 z-20"
        initial={{ x: 200, y: 200, rotate: 0 }}
        animate={{ 
            x: (toPixel(x) - 12) + jitterX, 
            y: (toPixelY(y) - 12) + jitterY, 
            rotate: -heading 
        }}
        transition={{ 
            type: isSlipEvent ? "tween" : "spring", 
            duration: isSlipEvent ? 0.05 : 0.5,
            stiffness: 40, 
            damping: 20
        }}
      >
         {isSlipEvent ? (
            <div className="w-full h-full rounded-full border-2 border-orange-500 bg-orange-500/20 animate-pulse"></div>
         ) : (
            <svg viewBox="0 0 24 24" fill="none" className="w-full h-full text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.8)]">
                <path d="M12 2L2 22L12 18L22 22L12 2Z" fill="currentColor"/>
            </svg>
         )}
      </motion.div>
      
      {/* Coordinate HUD */}
      <div className="absolute bottom-2 right-2 text-right font-mono text-[10px] text-hud-teal bg-space-900/80 p-1 border border-hud-cyan/20">
         <div>X: {x.toFixed(2)}</div>
         <div>Y: {y.toFixed(2)}</div>
         <div>SCL: 1:{scale.toFixed(1)}</div>
      </div>
    </div>
  );
};

export default RadarView;