import React, { useState, useCallback, useRef, useEffect } from 'react';
import { Content } from '@google/genai';
import { jsPDF } from 'jspdf';
import { INITIAL_ROVER_STATE } from './constants';
import { RoverState, LogEntry, ImageResolution } from './types';
import RadarView from './components/RadarView';
import VisualFeed from './components/VisualFeed';
import TelemetrySidebar from './components/TelemetrySidebar';
import ThinkingLog from './components/ThinkingLog';
import CircularVisualizer from './components/CircularVisualizer';
import { generateRoverImage, analyzeVisualAnomaly } from './services/geminiService';
import { LiveService } from './services/liveService';

const App: React.FC = () => {
  const [hasKey, setHasKey] = useState<boolean>(false);
  const [roverState, setRoverState] = useState<RoverState>(INITIAL_ROVER_STATE);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [isLiveConnected, setIsLiveConnected] = useState<boolean>(false);
  const [visualFeedUrl, setVisualFeedUrl] = useState<string | null>(null);
  const [imageResolution, setImageResolution] = useState<ImageResolution>('1K');
  const [trail, setTrail] = useState<{x: number, y: number}[]>([{x:0, y:0}]);
  
  // Mission Autonomy State
  const [missionQueue, setMissionQueue] = useState<any[]>([]); 
  const [currentWaypointIndex, setCurrentWaypointIndex] = useState<number>(-1);
  const [missionProgress, setMissionProgress] = useState<number>(0);
  const [progressPulse, setProgressPulse] = useState<boolean>(false);
  const [visualCache, setVisualCache] = useState<Map<number, string>>(new Map());
  const [anomalyDetected, setAnomalyDetected] = useState<boolean>(false);
  const [isSlipEvent, setIsSlipEvent] = useState<boolean>(false);

  // Refs for State Preservation during Reconnects & Tool Execution
  const missionQueueRef = useRef(missionQueue);
  const currentWaypointIndexRef = useRef(currentWaypointIndex);
  const roverStateRef = useRef(roverState);
  const visualCacheRef = useRef(visualCache);
  const missionActiveRef = useRef<boolean>(false);
  const isProcessingRef = useRef<boolean>(false); // Strict Lock

  // Sync Refs
  useEffect(() => { missionQueueRef.current = missionQueue; }, [missionQueue]);
  useEffect(() => { currentWaypointIndexRef.current = currentWaypointIndex; }, [currentWaypointIndex]);
  useEffect(() => { roverStateRef.current = roverState; }, [roverState]);
  useEffect(() => { visualCacheRef.current = visualCache; }, [visualCache]);

  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [waitingForBoot, setWaitingForBoot] = useState<boolean>(true);
  const [scanProgress, setScanProgress] = useState(0);

  const liveServiceRef = useRef<LiveService | null>(null);
  const [analyserNode, setAnalyserNode] = useState<AnalyserNode | null>(null);

  // --- 1. MASTER SYNC EFFECT (Progress Bar) ---
  useEffect(() => {
    if (missionQueue.length === 0) {
      setMissionProgress(0);
      return;
    }
    const progress = ((currentWaypointIndex + 1) / missionQueue.length) * 100;
    setMissionProgress(Math.min(100, Math.max(0, progress)));
  }, [currentWaypointIndex, missionQueue]);

  // --- 2. VISUAL SYNC EFFECT (Brain-Eye Decoupling) ---
  // Watches the index and updates "Eyes" asynchronously
  useEffect(() => {
    const updateVisuals = async () => {
        // Only run if we have a valid active waypoint and queue
        if (currentWaypointIndex >= 0 && currentWaypointIndex < missionQueue.length) {
            const wp = missionQueue[currentWaypointIndex];
            const task = wp.task || "Observation";
            
            // 1. Try Cache First (Instant)
            let url = visualCache.get(currentWaypointIndex);
            
            if (url) {
                // Already handled by Interlock usually, but safe fallback
                if (visualFeedUrl !== url) setVisualFeedUrl(url);
            } else {
                // 2. Fallback to Generator (Async) - Should only hit if Interlock failed or manual skip
                addLog('SYSTEM', `BUFFER MISS: GENERATING VISUAL ${currentWaypointIndex}`);
                const prompt = `Lunar surface at coordinates X:${wp.x} Y:${wp.y}. ${task}. High contrast, dark sky, basaltic terrain.`;
                url = await generateRoverImage(prompt, imageResolution); 
                if (url) {
                    setVisualFeedUrl(url);
                    setVisualCache(prev => new Map(prev).set(currentWaypointIndex, url));
                }
            }

            // 3. Anomaly Analysis (OODA Loop)
            // Runs in background after visual is set
            if (url || task) {
                 analyzeVisualAnomaly(task).then(result => {
                    if (result.detected) {
                        setAnomalyDetected(true);
                        addLog('OODA_LOOP', `CRITICAL: ANOMALY DETECTED - ${result.reason}`);
                        // Interrupt the AI via Text Injection
                        if (liveServiceRef.current) {
                            liveServiceRef.current.sendText(`VISUAL ANOMALY DETECTED: ${result.reason}. STOP EXECUTION.`);
                        }
                    }
                 });
            }
        }
    };
    
    // Only run if index changed, but execute_waypoint handles main load now.
    // We keep this for resolution changes or manual state updates.
    if (currentWaypointIndex >= 0 && (!visualFeedUrl || !visualCache.has(currentWaypointIndex))) {
        updateVisuals();
    }
  }, [currentWaypointIndex, missionQueue, imageResolution]);

  // --- PERSISTENCE & RECALL ---
  useEffect(() => {
    const savedState = localStorage.getItem('asper_state');
    const savedLogs = localStorage.getItem('asper_logs');
    const savedTrail = localStorage.getItem('asper_trail');
    
    if (savedState) {
        const parsedState = JSON.parse(savedState);
        setRoverState(parsedState);
        if (parsedState.battery?.percentage < 20) {
            document.documentElement.style.setProperty('--hud-primary', '#ef4444');
            document.documentElement.style.setProperty('--hud-secondary', '#7f1d1d');
        }
    }
    if (savedLogs) setLogs(JSON.parse(savedLogs));
    if (savedTrail) setTrail(JSON.parse(savedTrail));
  }, []);

  useEffect(() => {
    localStorage.setItem('asper_state', JSON.stringify(roverState));
    localStorage.setItem('asper_logs', JSON.stringify(logs));
    localStorage.setItem('asper_trail', JSON.stringify(trail));
  }, [roverState, logs, trail]);

  // --- THEME & WATCHDOG ---
  useEffect(() => {
    const battery = roverState.battery.percentage;
    let primary = '#06b6d4'; 
    let secondary = '#14b8a6'; 

    if (battery < 20) {
        primary = '#ef4444'; 
        secondary = '#7f1d1d';
        
        if (!roverState.critical_mode) {
             addLog('WATCHDOG', 'CRITICAL POWER LEVEL DETECTED (<20%)');
             addLog('WATCHDOG', 'ABORTING MISSION SEQUENCE. TOOLS LOCKED.');
             setRoverState(prev => ({ ...prev, critical_mode: true }));
             setMissionQueue([]); 
             setMissionProgress(0);
             if (liveServiceRef.current) liveServiceRef.current.sendText("CRITICAL BATTERY ALERT. ABORT.");
        }
    } else if (battery < 50) {
        primary = '#fbbf24'; 
        secondary = '#d97706';
    }

    document.documentElement.style.setProperty('--hud-primary', primary);
    document.documentElement.style.setProperty('--hud-secondary', secondary);
  }, [roverState.battery.percentage, roverState.critical_mode]);

  useEffect(() => {
    const checkKey = async () => {
      if (window.aistudio && window.aistudio.hasSelectedApiKey) {
        const selected = await window.aistudio.hasSelectedApiKey();
        setHasKey(selected);
      }
    };
    checkKey();
  }, []);

  const handleSelectKey = async () => {
    if (window.aistudio && window.aistudio.openSelectKey) {
      await window.aistudio.openSelectKey();
      if (window.aistudio.hasSelectedApiKey) {
          const selected = await window.aistudio.hasSelectedApiKey();
          if (selected) setHasKey(true);
      }
    }
  };

  const addLog = (source: LogEntry['source'], message: string) => {
    setLogs(prev => [...prev, {
      id: Math.random().toString(36).substring(7),
      timestamp: new Date().toISOString(),
      source,
      message
    }]);
  };

  const prefetchImages = async (waypoints: any[]) => {
    addLog('SYSTEM', 'INITIATING PREDICTIVE VISUAL BUFFER...');
    waypoints.forEach(async (wp, index) => {
        const prompt = `Lunar surface at coordinates X:${wp.x} Y:${wp.y}. ${wp.task}. High contrast, dark sky, basaltic terrain.`;
        try {
           const url = await generateRoverImage(prompt, '1K');
           if (url) {
              setVisualCache(prev => new Map(prev).set(index, url));
              console.log(`Cached image for WP ${index}`);
           }
        } catch(e) {
           console.error("Cache fail", e);
        }
    });
  };

  // --- MISSION & TOOL LOGIC ---

  const executeTool = async (name: string, args: any): Promise<string> => {
    addLog('SYSTEM', `EXEC: ${name}`);
    
    // Strict Locking
    if (isProcessingRef.current) {
        return "ERROR: SYSTEM_BUSY. Previous command processing. Wait.";
    }
    isProcessingRef.current = true;
    setIsProcessing(true);

    try {
        // --- STALE CLOSURE FIX: Use Refs for State Reads ---
        const currentState = roverStateRef.current;
        const currentQueue = missionQueueRef.current;
        const currentIndex = currentWaypointIndexRef.current;

        if (currentState.critical_mode && name !== 'recharge_maneuver') { 
            return "COMMAND REJECTED: CRITICAL POWER SAVING MODE ACTIVE. ONLY RECHARGE PERMITTED.";
        }

        if (name === 'plan_mission') {
            const { waypoints } = args;
            
            // REMOVED ACCUMULATION LOGIC. Trusting AI absolute coords.
            const absoluteQueue = waypoints.map((wp: any) => {
                return {
                    ...wp,
                    x: Number(wp.x),
                    y: Number(wp.y)
                };
            });

            // State Updates
            setMissionProgress(0); // Reset for new mission
            setCurrentWaypointIndex(-1);
            setMissionQueue(absoluteQueue); 
            missionActiveRef.current = true; 
            
            // Manual Ref Sync for Immediate Consistency
            missionQueueRef.current = absoluteQueue;
            currentWaypointIndexRef.current = -1;

            prefetchImages(absoluteQueue); 
            
            return `STATUS_OK: FLIGHT PLAN LOCKED. ${absoluteQueue.length} waypoints uploaded. Trajectory visualized on LIDAR.`;
        }

        if (name === 'execute_waypoint') {
            const { x, y, task } = args; 

            if (currentQueue.length === 0) {
                return "ERROR: NO FLIGHT PLAN. Call 'plan_mission' first.";
            }

            const nextIndex = currentIndex + 1;
            
            // 1. Queue Mismatch / Completion Check
            if (nextIndex >= currentQueue.length) {
                return "STATUS_OK: MISSION COMPLETE. ALL WAYPOINTS REACHED.";
            }

            const targetNode = currentQueue[nextIndex];

            // 2. Handshake Validation
            const reqX = Number(x);
            const reqY = Number(y);
            const planX = Number(targetNode.x);
            const planY = Number(targetNode.y);

            if (Math.abs(reqX - planX) > 0.5 || Math.abs(reqY - planY) > 0.5) {
                return `ERROR: SEQUENCE_MISMATCH. Expected next waypoint [${planX}, ${planY}] (Index ${nextIndex}). You requested [${reqX}, ${reqY}]. Aborting step. Execute correct index.`;
            }

            // 3. Strict Snapping
            const finalX = Number(planX.toFixed(2));
            const finalY = Number(planY.toFixed(2));

            // Calculate Heading based on Current State (Ref) vs Target
            const deltaX = finalX - currentState.telemetry.position.x;
            const deltaY = finalY - currentState.telemetry.position.y;
            const heading = (Math.atan2(deltaX, deltaY) * 180 / Math.PI + 360) % 360;

            if (Math.random() < 0.2) { 
                setIsSlipEvent(true);
                addLog('SYSTEM', 'WARNING: WHEEL SLIP DETECTED. TRACTION LOSS.');
                setTimeout(() => setIsSlipEvent(false), 800);
            }

            // 0. PRE-FLIGHT CHECK: Force Sync Waypoint 0 if cached
            if (nextIndex === 0 && visualCacheRef.current.has(0)) {
                setVisualFeedUrl(visualCacheRef.current.get(0)!);
            }

            // --- THE VISUAL INTERLOCK (v2) ---
            addLog('SYSTEM', `NAV: TRANSIT TO WP ${nextIndex} INITIATED...`);

            // 1. Movement Delay (3.5s)
            const movementDelay = new Promise(resolve => setTimeout(resolve, 3500));

            // 2. Ensure Image Ready (Parallel)
            const ensureImage = async () => {
                const cache = visualCacheRef.current;
                if (!cache.has(nextIndex)) {
                    addLog('SYSTEM', 'VISUAL BUFFER EMPTY: SYNCHRONIZING WITH IMAGE SENSOR...');
                    const prompt = `Lunar surface at coordinates X:${targetNode.x} Y:${targetNode.y}. ${targetNode.task || "Observation"}. High contrast, dark sky, basaltic terrain.`;
                    // Note: accessing imageResolution from state is acceptable here
                    const url = await generateRoverImage(prompt, imageResolution);
                    if (url) {
                         setVisualCache(prev => new Map(prev).set(nextIndex, url));
                         setVisualFeedUrl(url); // Set it now so it's ready on arrival
                    }
                } else {
                    setVisualFeedUrl(cache.get(nextIndex)!);
                }
            };

            // 3. The Interlock: Wait for BOTH
            await Promise.all([movementDelay, ensureImage()]);

            // Update Rover State
            const newState = {
                ...currentState,
                telemetry: {
                    ...currentState.telemetry,
                    position: { x: finalX, y: finalY, z: 0 },
                    orientation: { ...currentState.telemetry.orientation, heading }
                },
                battery: { ...currentState.battery, percentage: Math.max(0, currentState.battery.percentage - 4.5) }
            };
            
            setRoverState(newState);
            roverStateRef.current = newState; // Manual Sync

            setTrail(prev => [...prev, { x: finalX, y: finalY }]);
            
            // Update Index (Interlock complete)
            setCurrentWaypointIndex(nextIndex);
            currentWaypointIndexRef.current = nextIndex; 
            
            // Trigger visual pulse
            setProgressPulse(true);
            setTimeout(() => setProgressPulse(false), 1000);

            return `STATUS_OK: Arrival confirmed at [${finalX}, ${finalY}]. Visual feed synchronized. Ready for analysis.`;
        }

        if (name === 'collect_sample') {
            const { type, quantity_grams } = args;
            const coords = { x: currentState.telemetry.position.x, y: currentState.telemetry.position.y };
            
            const newState = {
                ...currentState,
                inventory: [...currentState.inventory, {
                    id: Math.random().toString(36).substr(2, 5).toUpperCase(),
                    type: type,
                    quantity_grams: quantity_grams,
                    timestamp: new Date().toISOString(),
                    coordinates: coords
                }]
            };

            setRoverState(newState);
            roverStateRef.current = newState; // Manual Sync

            return `STATUS_OK: SAMPLE ACQUIRED: ${type} (${quantity_grams}g) at X:${coords.x.toFixed(1)} Y:${coords.y.toFixed(1)}.`;
        }
        
        if (name === 'recharge_maneuver') {
            const { duration_minutes } = args;
            const newState = {
                ...currentState,
                critical_mode: false,
                battery: { ...currentState.battery, percentage: Math.min(100, currentState.battery.percentage + 50), charging: true }
            };
            
            setRoverState(newState);
            roverStateRef.current = newState; // Manual Sync

            addLog('SYSTEM', `SOLAR ARRAY DEPLOYED. RECHARGE CYCLE INITIATED (${duration_minutes}m).`);
            return `STATUS_OK: RECHARGE SEQUENCE ACTIVE. SYSTEMS RESTORING. STANDBY.`;
        }

        return `ERR: Tool ${name} unknown.`;

    } finally {
        setIsProcessing(false);
        isProcessingRef.current = false;
    }
  };

  // --- BOOT & PDF ---

  const handleBootSequence = async () => {
    let progress = 0;
    const interval = setInterval(() => {
        progress += 1;
        setScanProgress(progress);
        if (progress >= 100) {
            clearInterval(interval);
            finishBoot();
        }
    }, 30);
  };

  const finishBoot = async () => {
    setWaitingForBoot(false);
    
    // FORCE SYNC FIRST IMAGE: Ensure WP 0 is displayed immediately if cached
    if (visualCache.has(0)) {
        setVisualFeedUrl(visualCache.get(0)!);
        addLog('SYSTEM', 'UPLINK STABILIZED: Displaying Initial Sector Visuals.');
    }

    if (isLiveConnected) return;

    try {
      addLog('SYSTEM', 'NEURAL LINK ESTABLISHED. RESTORING SESSION...');
      const live = new LiveService();
      liveServiceRef.current = live;
      await live.connect(
          executeTool, 
          (active) => {
              setIsLiveConnected(active);
              if (active && live.analyser) setAnalyserNode(live.analyser);
          },
          // DUMB RECONNECT CONTEXT GETTER
          () => ({
              active: missionActiveRef.current,
              queueLength: missionQueueRef.current.length,
              currentIndex: currentWaypointIndexRef.current,
              battery: roverStateRef.current.battery.percentage,
              currentX: roverStateRef.current.telemetry.position.x,
              currentY: roverStateRef.current.telemetry.position.y
          })
      );

      // --- 4. PERSISTENT RECOVERY TRIGGER ---
      const qLen = missionQueueRef.current.length;
      const cIdx = currentWaypointIndexRef.current;
      
      if (qLen > 0 && cIdx < qLen - 1) {
          const restoreMsg = `[SYSTEM_RESTORE]: Rover at waypoint ${cIdx + 1} of ${qLen}. Resume sequence.`;
          addLog('SYSTEM', `RECOVERY PROTOCOL: ${restoreMsg}`);
          setTimeout(() => {
            live.sendText(restoreMsg);
          }, 1000);
      }

    } catch (e) {
      console.error(e);
      addLog('SYSTEM', 'UPLINK FAILED.');
    }
  }

  const generatePDFReport = () => {
    const doc = new jsPDF();
    const CYAN = '#06b6d4';
    const WHITE = '#ffffff';
    const GRAY = '#94a3b8';
    const BLACK = '#020408';
    const DARK_BG = '#0f172a';

    // Background
    doc.setFillColor(BLACK);
    doc.rect(0, 0, 210, 297, 'F');

    // Header Border
    doc.setDrawColor(CYAN);
    doc.setLineWidth(0.5);
    doc.rect(10, 10, 190, 280); // Main Frame

    // Header Text
    doc.setFont("courier", "bold");
    doc.setFontSize(22);
    doc.setTextColor(CYAN);
    doc.text("PROJECT ASPER", 105, 25, { align: 'center' });
    doc.setFontSize(10);
    doc.setTextColor(GRAY);
    doc.text("OFFICIAL MISSION TRANSCRIPT // JPL-884", 105, 30, { align: 'center' });
    
    // --- SECTION 1: MISSION OBJECTIVES ---
    let y = 50;
    doc.setFillColor(DARK_BG);
    doc.rect(15, y, 180, 8, 'F');
    doc.setTextColor(CYAN);
    doc.setFontSize(9);
    doc.text("MISSION OBJECTIVES & EXECUTIVE SUMMARY", 18, y+5);
    y += 15;

    doc.setTextColor(WHITE);
    doc.text(`STATUS: ${roverState.system_status}`, 20, y);
    doc.text(`BATTERY: ${roverState.battery.percentage.toFixed(1)}%`, 80, y);
    doc.text(`POS: [${roverState.telemetry.position.x.toFixed(2)}, ${roverState.telemetry.position.y.toFixed(2)}]`, 140, y);
    y += 10;
    doc.text(`TOTAL WAYPOINTS: ${missionQueue.length}`, 20, y);
    doc.text(`COMPLETED: ${currentWaypointIndex + 1}`, 80, y);
    doc.text(`TEMP: ${roverState.environment.temperature_celsius}C`, 140, y);

    // --- SECTION 2: GEOLOGICAL FINDINGS (INVENTORY) ---
    y += 20;
    doc.setFillColor(DARK_BG);
    doc.rect(15, y, 180, 8, 'F');
    doc.setTextColor(CYAN);
    doc.text("GEOLOGICAL FINDINGS (SAMPLE MANIFEST)", 18, y+5);
    y += 15;

    // Table Header
    doc.setTextColor(GRAY);
    doc.setFontSize(8);
    doc.text("SAMPLE ID", 20, y);
    doc.text("MINERAL TYPE", 60, y);
    doc.text("MASS (g)", 110, y);
    doc.text("TIMESTAMP", 150, y);
    doc.line(15, y+2, 195, y+2);
    y += 6;

    // Table Rows
    doc.setTextColor(WHITE);
    if (roverState.inventory.length === 0) {
        doc.text("NO SAMPLES COLLECTED.", 20, y);
        y += 6;
    } else {
        roverState.inventory.forEach(item => {
            doc.text(item.id, 20, y);
            doc.text(item.type, 60, y);
            doc.text(item.quantity_grams.toString(), 110, y);
            doc.text(new Date(item.timestamp).toLocaleTimeString(), 150, y);
            y += 5;
        });
    }

    // --- SECTION 3: TRAJECTORY MAP (SCALED) ---
    y += 15;
    doc.setFillColor(DARK_BG);
    doc.rect(15, y, 180, 8, 'F');
    doc.setTextColor(CYAN);
    doc.text("VECTOR TRAJECTORY MAP (2D PROJECTION)", 18, y+5);
    y += 15;

    // Box dimensions
    const BOX_X = 20;
    const BOX_Y = y;
    const BOX_W = 170;
    const BOX_H = 80;

    doc.setDrawColor(GRAY);
    doc.rect(BOX_X, BOX_Y, BOX_W, BOX_H);

    // Scaling Logic for PDF (Similar to RadarView)
    const points = [{x:0, y:0}, ...trail, ...missionQueue]; // Include Start(0,0) as reference
    let minX = points[0].x, maxX = points[0].x, minY = points[0].y, maxY = points[0].y;
    points.forEach(p => {
        if(p.x < minX) minX = p.x; if(p.x > maxX) maxX = p.x;
        if(p.y < minY) minY = p.y; if(p.y > maxY) maxY = p.y;
    });

    const rangeX = Math.max(maxX - minX, 10);
    const rangeY = Math.max(maxY - minY, 10);
    const padding = 5;
    const scale = Math.min((BOX_W - padding*2)/rangeX, (BOX_H - padding*2)/rangeY);
    
    // Center in box
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const midBoxX = BOX_X + BOX_W/2;
    const midBoxY = BOX_Y + BOX_H/2;

    const toPdfX = (val: number) => midBoxX + (val - centerX) * scale;
    const toPdfY = (val: number) => midBoxY - (val - centerY) * scale; // Flip Y

    // Draw Grid
    doc.setDrawColor(30); 
    doc.setLineWidth(0.1);
    // (Optional grid lines)

    // Draw Trail
    if (trail.length > 1) {
        doc.setDrawColor(CYAN);
        doc.setLineWidth(0.5);
        for (let i = 0; i < trail.length - 1; i++) {
            const p1 = trail[i];
            const p2 = trail[i+1];
            // Clip logic is implied by ensuring all points are within range via scaling
            doc.line(toPdfX(p1.x), toPdfY(p1.y), toPdfX(p2.x), toPdfY(p2.y));
        }
    }

    // Draw Waypoints
    missionQueue.forEach((wp, i) => {
        const px = toPdfX(wp.x);
        const py = toPdfY(wp.y);
        doc.setFillColor(i <= currentWaypointIndex ? CYAN : BLACK);
        doc.setDrawColor(CYAN);
        doc.circle(px, py, 1.5, i <= currentWaypointIndex ? 'F' : 'D');
        doc.setFontSize(6);
        doc.setTextColor(GRAY);
        doc.text((i+1).toString(), px+2, py-2);
    });

    // --- LOGS ---
    const logY = BOX_Y + BOX_H + 10;
    doc.setFillColor(DARK_BG);
    doc.rect(15, logY, 180, 8, 'F');
    doc.setFontSize(9);
    doc.setTextColor(CYAN);
    doc.text("SYSTEM DIAGNOSTICS LOG (LATEST)", 18, logY+5);
    
    let textY = logY + 15;
    doc.setFontSize(7);
    doc.setTextColor(GRAY);
    
    logs.slice(-8).reverse().forEach((log) => {
        const time = new Date(log.timestamp).toLocaleTimeString([], {hour12: false});
        doc.text(`[${time}] ${log.source} >> ${log.message.substring(0, 80)}`, 20, textY);
        textY += 4;
    });

    // Output
    const pdfDataUri = doc.output('datauristring');
    const newTab = window.open();
    if (newTab) {
        newTab.document.write(`<iframe width="100%" height="100%" src="${pdfDataUri}" style="border:none; background-color: #020408;"></iframe>`);
    }
  };

  const handleSystemOffline = () => {
    if (liveServiceRef.current) liveServiceRef.current.disconnect();
    setIsLiveConnected(false);
    setIsOffline(true);
    addLog('SYSTEM', 'SYSTEM HALTED BY USER.');
  };

  const remainingWaypoints = missionQueue.length - (currentWaypointIndex + 1);
  const etcMinutes = Math.max(0, remainingWaypoints * 2);

  if (!hasKey) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center relative overflow-hidden font-mono text-cyan-500">
         {/* Active Telemetry Background */}
         <div className="absolute inset-0 opacity-20 pointer-events-none overflow-hidden">
             {/* Scrolling Code/Grid */}
             <div className="absolute top-0 left-0 w-full h-full bg-[linear-gradient(rgba(0,255,0,0.1)_1px,transparent_1px),linear-gradient(90deg,rgba(0,255,0,0.1)_1px,transparent_1px)] bg-[size:20px_20px]"></div>
             <div className="animate-[scroll_20s_linear_infinite] opacity-50 text-[10px]">
                {Array.from({length: 40}).map((_, i) => (
                    <div key={i} className="whitespace-nowrap">
                        {Math.random().toString(36).substring(2)} {Math.random().toString(36).substring(2)} SYSTEM_CHECK_OK
                    </div>
                ))}
             </div>
         </div>

         {/* CRT Flicker Overlay */}
         <div className="absolute inset-0 pointer-events-none bg-white opacity-[0.02] animate-[flicker_0.15s_infinite]"></div>
         <div className="absolute inset-0 pointer-events-none bg-[linear-gradient(rgba(18,16,16,0)_50%,rgba(0,0,0,0.25)_50%),linear-gradient(90deg,rgba(255,0,0,0.06),rgba(0,255,0,0.02),rgba(0,0,255,0.06))] z-10 background-size-[100%_2px,3px_100%]"></div>

         <div className="z-20 flex flex-col items-center">
             <div className="mb-8 text-center">
                 <h1 className="text-6xl font-bold tracking-[0.2em] text-cyan-400 drop-shadow-[0_0_15px_rgba(34,211,238,0.8)] animate-pulse">ASPER-I</h1>
                 <div className="text-sm tracking-[0.5em] mt-2 text-cyan-700 uppercase">Neural Link Interface v9.0</div>
             </div>

             <button 
                onClick={handleSelectKey}
                className="group relative px-12 py-4 bg-black border border-cyan-500 overflow-hidden hover:bg-cyan-500/10 transition-all duration-300"
             >
                <div className="absolute inset-0 w-full h-full bg-cyan-500/20 blur-xl opacity-0 group-hover:opacity-100 transition-opacity"></div>
                <span className="relative z-10 text-xl tracking-[0.2em] font-bold text-cyan-400 group-hover:text-white group-hover:drop-shadow-[0_0_8px_rgba(255,255,255,0.8)]">
                    INITIATE UPLINK
                </span>
                {/* Button Scanline */}
                <div className="absolute inset-0 h-[2px] w-full bg-cyan-400 opacity-50 animate-[scan_2s_linear_infinite]"></div>
             </button>

             <div className="mt-12 text-center space-y-1">
                 <div className="text-xs text-cyan-800 animate-pulse">SYSTEM INITIALIZING...</div>
                 <div className="text-[10px] text-cyan-900">ENCRYPTION: AES-4096 // LATENCY: 4ms</div>
             </div>
         </div>
         
         <style>{`
            @keyframes scroll {
                0% { transform: translateY(0); }
                100% { transform: translateY(-50%); }
            }
            @keyframes flicker {
                0% { opacity: 0.02; }
                5% { opacity: 0.05; }
                10% { opacity: 0.02; }
                15% { opacity: 0.06; }
                20% { opacity: 0.02; }
                50% { opacity: 0.02; }
                55% { opacity: 0.05; }
                60% { opacity: 0.02; }
                100% { opacity: 0.02; }
            }
         `}</style>
      </div>
    );
  }

  if (waitingForBoot) {
     return (
        <div className="h-screen w-screen bg-black flex flex-col items-center justify-center relative overflow-hidden z-50 font-mono text-cyan-500">
             {/* 1. Flash Effect on Mount */}
             <div className="absolute inset-0 bg-cyan-500 animate-[flash_0.3s_ease-out_forwards] pointer-events-none mix-blend-screen opacity-0"></div>

             {/* 2. Active Telemetry Background */}
             <div className="absolute inset-0 opacity-20 pointer-events-none overflow-hidden">
                 <div className="absolute top-0 left-0 w-full h-full bg-[linear-gradient(rgba(0,255,0,0.1)_1px,transparent_1px),linear-gradient(90deg,rgba(0,255,0,0.1)_1px,transparent_1px)] bg-[size:20px_20px]"></div>
                 <div className="animate-[scroll_20s_linear_infinite] opacity-50 text-[10px]">
                    {Array.from({length: 40}).map((_, i) => (
                        <div key={i} className="whitespace-nowrap">
                            {Math.random().toString(36).substring(2)} {Math.random().toString(36).substring(2)} SECURITY_HANDSHAKE_V9
                        </div>
                    ))}
                 </div>
             </div>

             {/* 3. CRT Overlay */}
             <div className="absolute inset-0 pointer-events-none bg-white opacity-[0.02] animate-[flicker_0.15s_infinite]"></div>
             <div className="absolute inset-0 pointer-events-none bg-[linear-gradient(rgba(18,16,16,0)_50%,rgba(0,0,0,0.25)_50%),linear-gradient(90deg,rgba(255,0,0,0.06),rgba(0,255,0,0.02),rgba(0,0,255,0.06))] z-10 background-size-[100%_2px,3px_100%]"></div>

             {/* 4. Centered Content */}
             <div className="z-20 flex flex-col items-center justify-center space-y-12">
                 <div className="text-xs tracking-[0.5em] text-cyan-700 uppercase animate-pulse">Terminal ID: 6767</div>

                 {scanProgress === 0 ? (
                     <div 
                        className="relative group cursor-pointer"
                        onClick={handleBootSequence}
                     >
                         {/* Fingerprint / Interaction Zone */}
                         <div className="w-24 h-24 rounded-full border border-cyan-500/30 flex items-center justify-center group-hover:border-cyan-400 group-hover:bg-cyan-500/10 transition-all duration-300 relative overflow-hidden">
                             <div className="absolute inset-0 bg-cyan-400/20 rounded-full animate-ping opacity-0 group-hover:opacity-30"></div>
                             <svg className="w-12 h-12 text-cyan-500/80 group-hover:text-cyan-300 transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.2} d="M12 11c0 3.517-1.009 6.799-2.753 9.571m-3.44-2.04l.054-.09A13.916 13.916 0 008 11a4 4 0 118 0c0 1.017-.07 2.019-.203 3m-2.118 6.844A21.88 21.88 0 0015.171 17m3.839 1.132c.645-2.266.99-4.659.99-7.131A8 8 0 008 8m0 0a8 8 0 00-8 8c0 2.472.345 4.865.99 7.131M8 8a8 8 0 0016 0c0-2.472-.345-4.865-.99-7.131M16 8a6 6 0 1112 0A6 6 0 0116 8z" />
                             </svg>
                         </div>
                         <div className="absolute -bottom-8 left-1/2 -translate-x-1/2 w-48 text-center text-[10px] tracking-[0.2em] text-cyan-500/70 group-hover:text-cyan-400 transition-colors">
                            AUTHENTICATE
                         </div>
                     </div>
                 ) : (
                     <div className="w-64 flex flex-col items-center">
                         <div className="w-full flex justify-between text-[10px] text-cyan-400 mb-2 font-mono tracking-widest uppercase">
                             <span>Biometric Match</span>
                             <span>{scanProgress}%</span>
                         </div>
                         <div className="h-1 bg-cyan-900/30 w-full overflow-hidden relative">
                             <div 
                                className="h-full bg-cyan-400 shadow-[0_0_15px_rgba(34,211,238,0.8)] transition-all duration-75" 
                                style={{width: `${scanProgress}%`}}
                             ></div>
                         </div>
                         <div className="mt-4 text-[9px] text-cyan-700 uppercase tracking-widest animate-pulse">
                             Accessing Mainframe...
                         </div>
                     </div>
                 )}
             </div>

             <style>{`
                @keyframes scroll {
                    0% { transform: translateY(0); }
                    100% { transform: translateY(-50%); }
                }
                @keyframes flicker {
                    0% { opacity: 0.02; }
                    5% { opacity: 0.05; }
                    10% { opacity: 0.02; }
                    15% { opacity: 0.06; }
                    20% { opacity: 0.02; }
                    50% { opacity: 0.02; }
                    55% { opacity: 0.05; }
                    60% { opacity: 0.02; }
                    100% { opacity: 0.02; }
                }
                @keyframes flash {
                    0% { opacity: 0.5; }
                    100% { opacity: 0; }
                }
             `}</style>
        </div>
     );
  }

  return (
    <div className={`h-screen w-screen flex flex-col overflow-hidden bg-space-950 text-cyan-50 font-sans selection:bg-hud-cyan/30 ${isOffline ? 'grayscale opacity-50 pointer-events-none' : ''}`}>
      
      {/* Top Bar - NASA Style */}
      <header className="bg-space-900 border-b border-hud-cyan/20 p-3 flex justify-between items-center h-14 shrink-0 z-20 shadow-lg relative transition-colors duration-500">
        <div className="absolute inset-x-0 bottom-0 h-[1px] bg-gradient-to-r from-transparent via-hud-cyan/50 to-transparent"></div>
        
        <div className="flex items-center gap-6">
          <div className="flex flex-col pl-2">
              <h1 className="text-2xl font-bold text-white tracking-[0.15em] font-sans leading-none">ASPER</h1>
              <span className="text-[9px] text-hud-cyan uppercase tracking-[0.3em]">Mission Control // JPL</span>
          </div>
          <div className="h-8 w-[1px] bg-white/10 mx-2"></div>
          {isLiveConnected ? (
              <div className="flex items-center gap-3 px-3 py-1 bg-hud-cyan/10 border border-hud-cyan/30 rounded-sm">
                <div className="w-1.5 h-1.5 bg-hud-cyan rounded-full animate-pulse shadow-[0_0_10px_currentColor]"></div>
                <span className="text-[10px] font-mono text-hud-cyan tracking-widest font-bold">UPLINK ACTIVE</span>
              </div>
          ) : (
             <div className="text-hud-danger text-[10px] font-mono border border-hud-danger/30 px-3 py-1 bg-hud-danger/5 tracking-widest">OFFLINE</div>
          )}
        </div>
        
        {/* Central Mission Clock / Progress */}
        <div className="flex-1 max-w-2xl mx-12 flex items-center gap-4">
             <div className="flex flex-col text-right">
                <div className="text-[10px] text-hud-teal font-mono tracking-widest whitespace-nowrap">MISSION PROGRESS</div>
                <div className="text-[8px] text-slate-500 font-mono">ETC: {etcMinutes} MIN</div>
             </div>
             
             <div className="flex-1 h-2 bg-space-800 border border-space-700 relative overflow-hidden skew-x-[-15deg]">
                <div className="absolute inset-0 bg-[linear-gradient(90deg,transparent_2px,#000_2px)] bg-[size:4px_100%] opacity-20 z-10"></div>
                <div 
                    className={`h-full bg-hud-cyan shadow-[0_0_15px_currentColor] transition-all duration-1000 relative ${progressPulse ? 'brightness-150 shadow-[0_0_25px_currentColor]' : ''}`}
                    style={{ width: `${missionProgress}%` }}
                >
                    <div className="absolute right-0 top-0 bottom-0 w-1 bg-white/50"></div>
                </div>
             </div>
             <div className="text-lg font-mono font-bold text-hud-cyan w-12 text-right">{Math.round(missionProgress)}%</div>
        </div>

        <div>
             <button onClick={handleSystemOffline} className="text-[10px] font-mono text-hud-danger hover:text-white border border-hud-danger/30 px-4 py-2 hover:bg-hud-danger transition-all uppercase tracking-widest">
                Abort
             </button>
        </div>
      </header>

      {/* Main Layout Grid */}
      <div className="flex-1 flex overflow-hidden p-3 gap-3">
        {/* Left: Visuals (40%) */}
        <div className="w-[40%] flex flex-col panel-border panel-corner bg-black relative group">
           <VisualFeed 
             imageData={visualFeedUrl} 
             loading={isProcessing && !visualFeedUrl} 
             resolution={imageResolution}
             setResolution={setImageResolution}
             isMoving={isProcessing}
             anomalyDetected={anomalyDetected}
             isSlipEvent={isSlipEvent}
          />
        </div>

        {/* Center: Radar (35%) */}
        <div className="w-[35%] flex flex-col panel-border panel-corner bg-space-900 relative">
           <div className="absolute top-0 left-0 bg-hud-cyan/10 px-2 py-0.5 text-[9px] text-hud-cyan font-mono border-b border-r border-hud-cyan/20 z-10">
               LIDAR ARRAY
           </div>
           <div className="h-full w-full relative overflow-hidden">
             <RadarView 
                x={roverState.telemetry.position.x} 
                y={roverState.telemetry.position.y} 
                heading={roverState.telemetry.orientation.heading}
                trail={trail}
                waypoints={missionQueue}
                currentWaypointIndex={currentWaypointIndex}
                isSlipEvent={isSlipEvent}
             />
           </div>
        </div>

        {/* Right: Data (25%) */}
        <div className="w-[25%] flex flex-col h-full panel-border bg-space-900">
           <TelemetrySidebar 
             state={roverState} 
             onGenerateReport={generatePDFReport}
             missionStarted={missionActiveRef.current}
           />
        </div>
      </div>

      {/* Footer Logs */}
      <div className="h-48 shrink-0 bg-space-900 border-t border-hud-cyan/20 flex relative z-30 mx-3 mb-3 panel-border transition-colors duration-500">
        <div className="flex-1 border-r border-white/10 relative">
            <ThinkingLog logs={logs} />
        </div>
        {isLiveConnected && (
            <div className="w-64 bg-space-950 relative flex items-center justify-center border-l border-white/5">
                <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(var(--hud-primary-rgb),0.1),transparent)]"></div>
                <CircularVisualizer analyser={analyserNode} />
                <div className="absolute bottom-2 left-0 right-0 text-center">
                    <div className="text-[9px] text-hud-cyan font-mono tracking-[0.3em] uppercase">Audio Uplink</div>
                    <div className="text-[8px] text-hud-teal font-mono tracking-widest">CH 1: VOICE // CH 2: DATA</div>
                </div>
            </div>
        )}
      </div>
    </div>
  );
};

export default App;