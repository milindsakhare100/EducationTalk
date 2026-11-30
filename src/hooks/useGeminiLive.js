/**
 * useGeminiLive — Native React Native Hook for Gemini Live WebSocket Speech-to-Speech
 * Ported directly from LiveTranslator (src/hooks/useGeminiLive.ts)
 * ZERO WEBVIEW DEPENDENCY. Pure Native React Native WebSocket.
 */

import { useRef, useCallback } from 'react';
import { getLiveEphemeralTokenApi } from '../services/geminiLiveService';
import { decodeBase64, encodeBase64 } from '../utils/audioUtils';

export function useGeminiLive(callbacks = {}) {
  const wsRef = useRef(null);
  const wsConnectedRef = useRef(false);
  const wsReadyRef = useRef(false);

  // Accumulated data for current turn
  const accumulatedAudioChunksRef = useRef([]);
  const accumulatedInputTextRef = useRef('');
  const accumulatedOutputTextRef = useRef('');

  // Store callbacks in refs to avoid stale closures
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  // ── Parse WebSocket message data into a string ──
  const parseMessageData = useCallback(async (data) => {
    if (typeof data === 'string') {
      return data;
    }

    if (data instanceof ArrayBuffer) {
      const uint8 = new Uint8Array(data);
      let binary = '';
      const CHUNK_SIZE = 8192;
      for (let i = 0; i < uint8.length; i += CHUNK_SIZE) {
        const chunk = uint8.subarray(i, i + CHUNK_SIZE);
        binary += String.fromCharCode.apply(null, chunk);
      }
      try {
        return decodeURIComponent(escape(binary));
      } catch {
        return binary;
      }
    }

    // Blob
    if (data && typeof data === 'object' && data.constructor?.name === 'Blob') {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error || new Error('Blob read error'));
        reader.readAsText(data);
      });
    }

    // ArrayBuffer-like object
    if (data && typeof data === 'object' && ('byteLength' in data || data.byteLength !== undefined)) {
      const buf = data.buffer || data;
      const uint8 = new Uint8Array(buf);
      let binary = '';
      const CHUNK_SIZE = 8192;
      for (let i = 0; i < uint8.length; i += CHUNK_SIZE) {
        const chunk = uint8.subarray(i, i + CHUNK_SIZE);
        binary += String.fromCharCode.apply(null, chunk);
      }
      try {
        return decodeURIComponent(escape(binary));
      } catch {
        return binary;
      }
    }

    try {
      return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error || new Error('Blob read error'));
        reader.readAsText(data);
      });
    } catch {
      console.warn('[useGeminiLive] Failed to parse WebSocket data type:', typeof data);
      return '';
    }
  }, []);

  // ── Reset accumulated buffers for next turn ──
  const resetTurnBuffers = useCallback(() => {
    accumulatedAudioChunksRef.current = [];
    accumulatedInputTextRef.current = '';
    accumulatedOutputTextRef.current = '';
  }, []);

  // ── Connect ──
  const connect = useCallback(async (customSystemInstruction = '', greetingPrompt = '') => {
    // Clean up any existing connection
    if (wsRef.current) {
      try { wsRef.current.close(); } catch { }
      wsRef.current = null;
    }
    wsConnectedRef.current = false;
    wsReadyRef.current = false;
    resetTurnBuffers();

    // 1. Get ephemeral token
    console.log('[useGeminiLive] Requesting ephemeral token...');
    const res = await getLiveEphemeralTokenApi();
    if (!res || !res.token) {
      throw new Error('Failed to fetch ephemeral token.');
    }

    // 2. Connect WebSocket
    console.log('[useGeminiLive] Connecting to Gemini Live WebSocket...');
    const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=${res.token}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    // 3. On open: send setup message (matching useGeminiLive.ts:196-208)
    ws.onopen = () => {
      console.log('[useGeminiLive] WebSocket connected!');
      wsConnectedRef.current = true;

      const systemInstructionText = customSystemInstruction ||
        'You are Education Talk, a personal live voice AI education assistant for students. Speak warmly and simply. Help with studying, school subjects, exam preparation, homework, notes, and education-related questions.';

      const setupMessage = {
        setup: {
          model: 'models/gemini-3.8-live',
          generationConfig: {
            responseModalities: ['AUDIO'],
          },
          systemInstruction: {
            parts: [{ text: systemInstructionText }],
          },
          // tools: [{ googleSearch: {} }],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        },
      };

      ws.send(JSON.stringify(setupMessage));
      console.log('[useGeminiLive] Setup message sent.');
    };

    // 4. On message: parse and dispatch (matching useGeminiLive.ts:214-301)
    ws.onmessage = async (event) => {
      try {
        const textData = await parseMessageData(event.data);
        if (!textData) return;

        const msg = JSON.parse(textData);

        // Setup complete
        if (msg.setupComplete) {
          console.log('[useGeminiLive] Setup complete — ready for voice!');
          wsReadyRef.current = true;
          callbacksRef.current.onReady?.();

          // Immediately trigger Gemini to speak its opening greeting aloud
          if (greetingPrompt && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            const greetMsg = {
              clientContent: {
                turns: [
                  {
                    role: 'user',
                    parts: [{ text: greetingPrompt }],
                  },
                ],
                turnComplete: true,
              },
            };
            wsRef.current.send(JSON.stringify(greetMsg));
          }
          return;
        }

        const serverContent = msg?.serverContent;
        if (!serverContent) return;

        // User interrupted AI speech
        if (serverContent.interrupted) {
          console.log('[useGeminiLive] Speech interrupted by user.');
          callbacksRef.current.onInterrupted?.();
        }

        // Input transcription (what the user spoke)
        if (serverContent.inputTranscription) {
          const text = serverContent.inputTranscription.text || '';
          if (text) {
            accumulatedInputTextRef.current += text;
            callbacksRef.current.onInputTranscription?.(
              text,
              accumulatedInputTextRef.current
            );
          }
        }

        // Output transcription (what the AI answered)
        if (serverContent.outputTranscription) {
          const text = serverContent.outputTranscription.text || '';
          if (text) {
            accumulatedOutputTextRef.current += text;
            callbacksRef.current.onOutputTranscription?.(
              text,
              accumulatedOutputTextRef.current
            );
          }
        }

        // Audio parts (AI audio chunks) — emit immediately for real-time playback
        const parts = serverContent.modelTurn?.parts;
        if (parts && parts.length) {
          for (const part of parts) {
            if (part.inlineData?.data) {
              callbacksRef.current.onAudioChunk?.(part.inlineData.data);
              const bytes = decodeBase64(part.inlineData.data);
              accumulatedAudioChunksRef.current.push(bytes);
            }
          }
        }

        // Turn complete — merge and emit
        if (serverContent.turnComplete) {
          console.log('[useGeminiLive] Turn complete.');

          const totalBytes = accumulatedAudioChunksRef.current.reduce(
            (acc, val) => acc + val.length,
            0
          );
          const mergedAudio = new Uint8Array(totalBytes);
          let offset = 0;
          for (const chunk of accumulatedAudioChunksRef.current) {
            mergedAudio.set(chunk, offset);
            offset += chunk.length;
          }
          const audioBase64 = encodeBase64(mergedAudio);

          const result = {
            inputText: accumulatedInputTextRef.current.trim(),
            outputText: accumulatedOutputTextRef.current.trim(),
            audioBase64,
          };

          resetTurnBuffers();
          callbacksRef.current.onTurnComplete?.(result);
        }
      } catch (e) {
        console.warn('[useGeminiLive] Error processing message:', e);
      }
    };

    // 5. Error handling
    ws.onerror = (e) => {
      console.warn('[useGeminiLive] WebSocket error:', e);
      wsReadyRef.current = false;
      callbacksRef.current.onError?.(e?.message || 'WebSocket error');
    };

    ws.onclose = (e) => {
      console.log(`[useGeminiLive] WebSocket closed. Code: ${e.code}, Reason: ${e.reason}`);
      wsConnectedRef.current = false;
      wsReadyRef.current = false;
      wsRef.current = null;
      callbacksRef.current.onClose?.(e.code, e.reason || '');
    };
  }, [parseMessageData, resetTurnBuffers]);

  // ── Disconnect ──
  const disconnect = useCallback(() => {
    if (wsRef.current) {
      try { wsRef.current.close(); } catch { }
      wsRef.current = null;
    }
    wsConnectedRef.current = false;
    wsReadyRef.current = false;
    resetTurnBuffers();
  }, [resetTurnBuffers]);

  // ── Send audio frame (matching useGeminiLive.ts:331-345) ──
  const sendAudio = useCallback((base64Chunk) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN || !wsReadyRef.current) {
      return;
    }

    const message = {
      realtimeInput: {
        audio: {
          mimeType: 'audio/pcm;rate=16000',
          data: base64Chunk,
        },
      },
    };
    wsRef.current.send(JSON.stringify(message));
  }, []);

  // ── Status checks ──
  const isReady = useCallback(() => wsReadyRef.current, []);
  const isConnected = useCallback(() => wsConnectedRef.current, []);

  return {
    connect,
    disconnect,
    sendAudio,
    isReady,
    isConnected,
  };
}
