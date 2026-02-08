export enum SystemStatus {
  NOMINAL = 'NOMINAL',
  WARNING = 'WARNING',
  CRITICAL = 'CRITICAL',
  OFFLINE = 'OFFLINE',
}

export enum SampleType {
  BASALT = 'BASALT',
  ILMENITE = 'ILMENITE',
  OLIVINE = 'OLIVINE',
  UNKNOWN = 'UNKNOWN',
}

export interface InventoryItem {
  id: string;
  type: SampleType;
  quantity_grams: number;
  timestamp: string;
  coordinates: { x: number; y: number };
}

export interface RoverState {
  system_status: SystemStatus;
  battery: {
    percentage: number;
    voltage: number;
    charging: boolean;
  };
  telemetry: {
    position: {
      x: number;
      y: number;
      z: number;
    };
    orientation: {
      heading: number;
      pitch: number;
      roll: number;
    };
    velocity: number;
  };
  inventory: InventoryItem[];
  environment: {
    temperature_celsius: number;
    radiation_level: number;
  };
  critical_mode: boolean; // For Watchdog overrides
}

export interface LogEntry {
  id: string;
  timestamp: string;
  source: 'SYSTEM' | 'AI_REASONING' | 'GEOLOGY' | 'WATCHDOG' | 'OODA_LOOP';
  message: string;
}

export type ImageResolution = '1K' | '2K' | '4K';

// Augment global types for AI Studio helpers
declare global {
  interface AIStudio {
    hasSelectedApiKey: () => Promise<boolean>;
    openSelectKey: () => Promise<void>;
  }
}