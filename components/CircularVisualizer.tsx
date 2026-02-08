import React, { useEffect, useRef } from 'react';

interface CircularVisualizerProps {
  analyser: AnalyserNode | null;
}

const CircularVisualizer: React.FC<CircularVisualizerProps> = ({ analyser }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!analyser || !canvasRef.current) return;
    
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    let animationId: number;

    const draw = () => {
      animationId = requestAnimationFrame(draw);
      analyser.getByteFrequencyData(dataArray);

      const centerX = canvas.width / 2;
      const centerY = canvas.height / 2;
      const radius = 40; // Base radius

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Average frequency for glow intensity
      let avg = 0;
      for (let i = 0; i < bufferLength; i++) avg += dataArray[i];
      avg = avg / bufferLength;

      // Glow
      ctx.shadowBlur = avg * 0.5;
      ctx.shadowColor = '#22d3ee';

      ctx.beginPath();
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2;

      for (let i = 0; i < bufferLength; i++) {
        const v = dataArray[i] / 255.0;
        const h = v * 30; // height of spike
        const angle = (i / bufferLength) * Math.PI * 2;
        
        // Draw outward spikes
        const x1 = centerX + Math.cos(angle) * radius;
        const y1 = centerY + Math.sin(angle) * radius;
        const x2 = centerX + Math.cos(angle) * (radius + h);
        const y2 = centerY + Math.sin(angle) * (radius + h);

        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
      ctx.stroke();

      // Inner Circle
      ctx.beginPath();
      ctx.arc(centerX, centerY, radius - 5, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(34, 211, 238, ${avg / 255})`;
      ctx.fill();
    };

    draw();

    return () => cancelAnimationFrame(animationId);
  }, [analyser]);

  return (
    <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 pointer-events-none">
        <canvas ref={canvasRef} width={200} height={200} />
    </div>
  );
};

export default CircularVisualizer;