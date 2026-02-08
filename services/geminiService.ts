import { GoogleGenAI, FunctionDeclaration, Schema, Type, Content, Part } from '@google/genai';
import { ImageResolution } from '../types';
import { MOON_SYSTEM_PROMPT } from '../constants';

// --- TOOL DEFINITIONS ---

export const executeWaypointTool: FunctionDeclaration = {
  name: 'execute_waypoint',
  description: 'Executes a movement to a waypoint AND performs a geological scan upon arrival. Handles both navigation and science in one step.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      x: { type: Type.NUMBER, description: 'The exact final map coordinate. Do NOT calculate offsets or add to current position. Example: If at 10 and moving 5 units right, value must be 15.' },
      y: { type: Type.NUMBER, description: 'The exact final map coordinate. Do NOT calculate offsets or add to current position. Example: If at 10 and moving 5 units right, value must be 15.' },
      task: { type: Type.STRING, description: 'The mission task to perform at this location (e.g. "Scan crater").' }
    },
    required: ['x', 'y', 'task']
  }
};

export const collectSampleTool: FunctionDeclaration = {
  name: 'collect_sample',
  description: 'Collects a geological sample and adds it to the inventory.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      type: { type: Type.STRING, enum: ['BASALT', 'ILMENITE', 'OLIVINE', 'UNKNOWN'] },
      quantity_grams: { type: Type.NUMBER, description: 'Amount collected in grams.' }
    },
    required: ['type', 'quantity_grams']
  }
};

export const planMissionTool: FunctionDeclaration = {
  name: 'plan_mission',
  description: 'Generates a multi-step path of waypoints to execute a high-level objective.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      waypoints: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            x: { type: Type.NUMBER, description: 'The exact final map coordinate. Do NOT calculate offsets or add to current position. Example: If at 10 and moving 5 units right, value must be 15.' },
            y: { type: Type.NUMBER, description: 'The exact final map coordinate. Do NOT calculate offsets or add to current position. Example: If at 10 and moving 5 units right, value must be 15.' },
            task: { type: Type.STRING, description: 'Brief description of task at this waypoint (e.g., "Scan crater")' }
          },
          required: ['x', 'y', 'task']
        }
      }
    },
    required: ['waypoints']
  }
};

export const rechargeManeuverTool: FunctionDeclaration = {
    name: 'recharge_maneuver',
    description: 'Emergency protocol. Orients solar panels to max efficiency and enters sleep mode to recharge battery.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        duration_minutes: { type: Type.NUMBER, description: 'Duration to sleep.' }
      },
      required: ['duration_minutes']
    }
};

export const ROVER_TOOLS = [executeWaypointTool, collectSampleTool, planMissionTool, rechargeManeuverTool];

// --- API INTERACTIONS ---

export const analyzeVisualAnomaly = async (
  visualDescription: string,
  base64Image?: string
): Promise<{ detected: boolean; reason?: string }> => {
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  
  // OODA LOOP: Closed-Loop Vision
  // We feed the visual context back into the intelligence layer to check for hazards/anomalies
  const prompt = `
    Analyze this visual context of a lunar environment for HIGH PRIORITY anomalies.
    Context: "${visualDescription}"
    
    Anomalies include: 
    - Artificial/Metallic objects (debris, alien artifacts)
    - Non-lunar biological signatures (organic matter)
    - Extreme geological hazards (lava tube openings, jagged glass, unstable ground)
    
    Return JSON: { "detected": boolean, "reason": string }
  `;

  try {
     // Note: If we had the raw image bytes readily available without data-uri headers, we would pass them here.
     // For this simulation, analyzing the generative prompt/description serves as the "Cognitive" check.
     const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
        config: { responseMimeType: 'application/json' }
     });
     const text = response.text;
     if (text) return JSON.parse(text);
  } catch (e) {
     console.error("Anomaly check failed", e);
  }
  return { detected: false };
};


export const generateRoverImage = async (
  visualDescription: string,
  resolution: ImageResolution
): Promise<string | null> => {
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

  const usePro = resolution !== '1K';
  const model = usePro ? 'gemini-3-pro-image-preview' : 'gemini-2.5-flash-image';

  const prompt = `
    Photorealistic lunar surface image from a rover's front-facing camera.
    Context: ${visualDescription}.
    Lighting: Harsh lunar sunlight, long shadows, pitch black sky.
    Details: High resolution, dusty regolith, craters, rocks.
    HUD: No HUD overlay in the image itself.
  `;

  try {
    const response = await ai.models.generateContent({
      model: model,
      contents: {
        parts: [{ text: prompt }],
      },
      config: {
        imageConfig: usePro ? {
          aspectRatio: '1:1',
          imageSize: resolution,
        } : undefined, 
      },
    });

    for (const part of response.candidates?.[0]?.content?.parts || []) {
      if (part.inlineData) {
        return `data:image/png;base64,${part.inlineData.data}`;
      }
    }
  } catch (e) {
    console.error("Image generation failed", e);
  }
  return null;
};