import { GoogleGenAI, LiveServerMessage, Modality } from '@google/genai';
import { ROVER_TOOLS } from './geminiService';
import { MOON_SYSTEM_PROMPT } from '../constants';

export class LiveService {
  private session: any = null;
  private inputAudioContext: AudioContext | null = null;
  private outputAudioContext: AudioContext | null = null;
  private inputSource: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private outputNode: GainNode | null = null;
  public analyser: AnalyserNode | null = null;
  private nextStartTime = 0;
  private sources = new Set<AudioBufferSourceNode>();
  
  // Reconnection state
  private isUserDisconnect = false;
  private reconnectAttempts = 0;
  private MAX_RECONNECTS = 5;
  
  // Saved callbacks for reconnection
  private savedOnToolCall: ((name: string, args: any) => Promise<any>) | null = null;
  private savedOnAudioActivity: ((active: boolean) => void) | null = null;
  private savedGetContext: (() => any) | null = null;

  constructor() {}

  async connect(
    onToolCall: (name: string, args: any) => Promise<any>,
    onAudioActivity: (active: boolean) => void,
    getContext: () => any
  ) {
    this.savedOnToolCall = onToolCall;
    this.savedOnAudioActivity = onAudioActivity;
    this.savedGetContext = getContext;
    this.isUserDisconnect = false;

    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
    
    this.inputAudioContext = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
    this.outputAudioContext = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
    
    if (this.inputAudioContext.state === 'suspended') {
      await this.inputAudioContext.resume();
    }
    if (this.outputAudioContext.state === 'suspended') {
      await this.outputAudioContext.resume();
    }

    this.outputNode = this.outputAudioContext.createGain();
    this.analyser = this.outputAudioContext.createAnalyser();
    this.analyser.fftSize = 64; 
    this.outputNode.connect(this.analyser);
    this.analyser.connect(this.outputAudioContext.destination);

    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    
    // --- CONTEXT INJECTION VIA SYSTEM PROMPT ---
    const context = getContext();
    let effectiveSystemInstruction = MOON_SYSTEM_PROMPT;
    let triggerMessage = " "; // Default keep-alive trigger

    if (context && context.active && context.queueLength > 0) {
        console.log("Restoring Mission Context via System Instruction...");
        // Lightweight context to prevent long processing delays
        effectiveSystemInstruction += `\n[SYSTEM_RESTORE] STATE: WP ${context.currentIndex + 1}/${context.queueLength}. BAT: ${context.battery.toFixed(0)}%. ACTION: Resume. No greetings.`;
        triggerMessage = "STATUS_REPORT"; 
    }

    const sessionPromise = ai.live.connect({
      model: 'gemini-2.5-flash-native-audio-preview-12-2025',
      config: {
        responseModalities: [Modality.AUDIO],
        tools: [{ functionDeclarations: ROVER_TOOLS }],
        systemInstruction: effectiveSystemInstruction,
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } }
        },
      },
      callbacks: {
        onopen: () => {
          console.log('Gemini Live Connected');
          onAudioActivity(true);
          this.reconnectAttempts = 0; 
          
          if (!this.inputAudioContext) return;
          this.inputSource = this.inputAudioContext.createMediaStreamSource(stream);
          this.processor = this.inputAudioContext.createScriptProcessor(4096, 1, 1);
          
          this.processor.onaudioprocess = (e) => {
            const inputData = e.inputBuffer.getChannelData(0);
            const sampleRate = Math.floor(this.inputAudioContext!.sampleRate);
            const pcmBlob = this.createBlob(inputData, sampleRate);
            sessionPromise.then(session => {
              try {
                session.sendRealtimeInput({ media: pcmBlob });
              } catch (e) {
                console.warn("Failed to send audio chunk", e);
              }
            });
          };
          
          this.inputSource.connect(this.processor);
          this.processor.connect(this.inputAudioContext.destination);

          // Attempt to wake the model with a minimal text trigger
          sessionPromise.then(session => {
             try {
               session.sendRealtimeInput({ text: triggerMessage });
             } catch(e) {
               console.warn("Could not send trigger message, waiting for audio input.", e);
             }
          });
        },
        onmessage: async (msg: LiveServerMessage) => {
          const audioData = msg.serverContent?.modelTurn?.parts?.[0]?.inlineData?.data;
          if (audioData && this.outputAudioContext && this.outputNode) {
            this.playAudioChunk(audioData);
          }

          const toolCall = msg.toolCall;
          if (toolCall) {
            const functionResponses = [];
            
            for (const fc of toolCall.functionCalls) {
              try {
                const result = await onToolCall(fc.name, fc.args);
                functionResponses.push({
                  id: fc.id,
                  name: fc.name,
                  response: { result: { output: result } }
                });
              } catch (err) {
                console.error("Tool execution error:", err);
                functionResponses.push({
                  id: fc.id,
                  name: fc.name,
                  response: { result: { error: "Tool execution failed" } } 
                });
              }
            }

            if (functionResponses.length > 0) {
                sessionPromise.then(session => {
                  try {
                    session.sendToolResponse({
                      functionResponses: functionResponses
                    });
                  } catch(e) {
                    console.error("Failed to send tool response", e);
                  }
                });
            }
          }
        },
        onclose: () => {
          console.log('Gemini Live Closed');
          onAudioActivity(false);
          
          // AUTO-RECONNECT LOGIC
          if (!this.isUserDisconnect && this.reconnectAttempts < this.MAX_RECONNECTS) {
             console.log(`Connection dropped unexpectedly. Attempting reconnect ${this.reconnectAttempts + 1}/${this.MAX_RECONNECTS}...`);
             setTimeout(() => {
                 this.reconnectAttempts++;
                 if (this.savedOnToolCall && this.savedOnAudioActivity && this.savedGetContext) {
                     this.connect(this.savedOnToolCall, this.savedOnAudioActivity, this.savedGetContext);
                 }
             }, 2000);
          }
        },
        onerror: (e) => {
            console.error('Gemini Live Error', e);
        }
      }
    });

    this.session = await sessionPromise;
  }

  // New method to inject text events from the app
  public sendText(text: string) {
    if (this.session) {
      try {
        this.session.sendRealtimeInput({ text: text });
      } catch (e) {
        console.warn("Failed to send text input", e);
      }
    }
  }

  async disconnect() {
    this.isUserDisconnect = true; // Flag manual disconnect
    if (this.session) {
      this.session = null; 
    }
    
    if (this.inputSource) this.inputSource.disconnect();
    if (this.processor) this.processor.disconnect();
    if (this.inputAudioContext) await this.inputAudioContext.close();
    if (this.outputAudioContext) await this.outputAudioContext.close();
    
    this.sources.forEach(s => s.stop());
    this.sources.clear();
  }

  private async playAudioChunk(base64: string) {
    if (!this.outputAudioContext || !this.outputNode) return;

    this.nextStartTime = Math.max(this.nextStartTime, this.outputAudioContext.currentTime);
    
    const binaryString = atob(base64);
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = binaryString.charCodeAt(i);
    
    const dataInt16 = new Int16Array(bytes.buffer);
    const buffer = this.outputAudioContext.createBuffer(1, dataInt16.length, 24000);
    const channelData = buffer.getChannelData(0);
    for (let i = 0; i < dataInt16.length; i++) {
        channelData[i] = dataInt16[i] / 32768.0;
    }

    const source = this.outputAudioContext.createBufferSource();
    source.buffer = buffer;
    source.connect(this.outputNode);
    source.start(this.nextStartTime);
    this.nextStartTime += buffer.duration;
    
    this.sources.add(source);
    source.onended = () => this.sources.delete(source);
  }

  private createBlob(data: Float32Array, sampleRate: number): { data: string, mimeType: string } {
    const l = data.length;
    const int16 = new Int16Array(l);
    for (let i = 0; i < l; i++) {
      const s = Math.max(-1, Math.min(1, data[i]));
      int16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
    }
    const bytes = new Uint8Array(int16.buffer);
    let binary = '';
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return {
      data: btoa(binary),
      mimeType: `audio/pcm;rate=${sampleRate}`
    };
  }
}