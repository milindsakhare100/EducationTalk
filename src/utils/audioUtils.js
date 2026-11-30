/**
 * Audio Utilities ported from LiveTranslator
 */

const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * Custom base64 decoder
 */
export function decodeBase64(str) {
  if (!str) return new Uint8Array(0);
  const len = str.length;
  let bufferLength = len * 0.75;
  if (str[len - 1] === '=') {
    bufferLength--;
    if (str[len - 2] === '=') {
      bufferLength--;
    }
  }

  const bytes = new Uint8Array(bufferLength);
  let p = 0;
  for (let i = 0; i < len; i += 4) {
    const encoded1 = chars.indexOf(str[i]);
    const encoded2 = chars.indexOf(str[i + 1]);
    const encoded3 = str[i + 2] === '=' ? 64 : chars.indexOf(str[i + 2]);
    const encoded4 = str[i + 3] === '=' ? 64 : chars.indexOf(str[i + 3]);

    const bytes1 = (encoded1 << 2) | (encoded2 >> 4);
    const bytes2 = ((encoded2 & 15) << 4) | (encoded3 >> 2);
    const bytes3 = ((encoded3 & 3) << 6) | (encoded4 & 63);

    bytes[p++] = bytes1;
    if (encoded3 !== 64 && p < bufferLength) {
      bytes[p++] = bytes2;
    }
    if (encoded4 !== 64 && p < bufferLength) {
      bytes[p++] = bytes3;
    }
  }

  return bytes;
}

/**
 * Custom base64 encoder
 */
export function encodeBase64(bytes) {
  if (!bytes) return '';
  let result = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b1 = bytes[i];
    const b2 = i + 1 < len ? bytes[i + 1] : 0;
    const b3 = i + 2 < len ? bytes[i + 2] : 0;

    const chunk = (b1 << 16) | (b2 << 8) | b3;
    const enc1 = (chunk >> 18) & 63;
    const enc2 = (chunk >> 12) & 63;
    const enc3 = (chunk >> 6) & 63;
    const enc4 = chunk & 63;

    result += chars[enc1] + chars[enc2];
    if (i + 1 < len) {
      result += chars[enc3];
    } else {
      result += '=';
    }
    if (i + 2 < len) {
      result += chars[enc4];
    } else {
      result += '=';
    }
  }
  return result;
}

/**
 * Prepend a standard 44-byte WAV header to raw 16-bit Mono PCM base64 data.
 * Produces standard WAV base64 format identical to LiveTranslator audioUtils.
 */
export function pcmToWav(pcmBase64, sampleRate = 24000) {
  if (!pcmBase64) return '';
  const pcmBytes = decodeBase64(pcmBase64);

  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const subChunk2Size = pcmBytes.length;
  const chunkSize = 36 + subChunk2Size;

  const header = new ArrayBuffer(44);
  const view = new DataView(header);

  // Write "RIFF"
  view.setUint8(0, 82); // R
  view.setUint8(1, 73); // I
  view.setUint8(2, 70); // F
  view.setUint8(3, 70); // F

  // Write chunkSize
  view.setUint32(4, chunkSize, true);

  // Write "WAVE"
  view.setUint8(8, 87);  // W
  view.setUint8(9, 65);  // A
  view.setUint8(10, 86); // V
  view.setUint8(11, 69); // E

  // Write "fmt "
  view.setUint8(12, 102); // f
  view.setUint8(13, 109); // m
  view.setUint8(14, 116); // t
  view.setUint8(15, 32);  //  

  // Write subChunk1Size (16)
  view.setUint32(16, 16, true);

  // Write audioFormat (1 for PCM)
  view.setUint16(20, 1, true);

  // Write numChannels (1)
  view.setUint16(22, numChannels, true);

  // Write sampleRate
  view.setUint32(24, sampleRate, true);

  // Write byteRate
  view.setUint32(28, byteRate, true);

  // Write blockAlign
  view.setUint16(32, blockAlign, true);

  // Write bitsPerSample
  view.setUint16(34, bitsPerSample, true);

  // Write "data"
  view.setUint8(36, 100); // d
  view.setUint8(37, 97);  // a
  view.setUint8(38, 116); // t
  view.setUint8(39, 97);  // a

  // Write subChunk2Size
  view.setUint32(40, subChunk2Size, true);

  // Concatenate header and pcmBytes
  const wavBytes = new Uint8Array(44 + subChunk2Size);
  wavBytes.set(new Uint8Array(header), 0);
  wavBytes.set(pcmBytes, 44);

  return encodeBase64(wavBytes);
}
