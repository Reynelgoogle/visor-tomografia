import { registerDicomFrameDecoder } from './dicomLoader';

export const J2K_TRANSFER_SYNTAXES = [
  '1.2.840.10008.1.2.4.90', // JPEG 2000 Lossless
  '1.2.840.10008.1.2.4.91', // JPEG 2000 Lossy / General
  '1.2.840.10008.1.2.4.92', // JPEG 2000 Part 2 Multicomponent Lossless
  '1.2.840.10008.1.2.4.93'  // JPEG 2000 Part 2 Multicomponent
] as const;

export const JPEGLS_TRANSFER_SYNTAXES = [
  '1.2.840.10008.1.2.4.80', // JPEG-LS Lossless
  '1.2.840.10008.1.2.4.81'  // JPEG-LS Lossy (Near-Lossless)
] as const;

interface EmscriptenFrameInfo {
  width: number;
  height: number;
  bitsPerSample: number;
  componentCount: number;
  isSigned: boolean;
}

interface EmscriptenDecoderInstance {
  getEncodedBuffer(size: number): Uint8Array;
  decode(): void;
  getFrameInfo(): EmscriptenFrameInfo;
  getDecodedBuffer(): Uint8Array;
  delete(): void;
}

interface OpenJpegModule {
  J2KDecoder: new () => EmscriptenDecoderInstance;
}

interface CharLsModule {
  JpegLSDecoder: new () => EmscriptenDecoderInstance;
}

type ModuleFactory<T> = (opts?: { locateFile?: (file: string) => string }) => Promise<T>;

let openJpegPromise: Promise<OpenJpegModule> | null = null;
let charLsPromise: Promise<CharLsModule> | null = null;
let registered = false;

export interface WasmCodecStatus {
  openjpegRegistered: boolean;
  charlsRegistered: boolean;
  openjpegLoaded: boolean;
  charlsLoaded: boolean;
}

let openjpegLoaded = false;
let charlsLoaded = false;

async function getOpenJpeg(): Promise<OpenJpegModule> {
  if (!openJpegPromise) {
    openJpegPromise = (async () => {
      const canTryWasm =
        typeof window !== 'undefined' &&
        (window.location.protocol === 'http:' || window.location.protocol === 'https:');
      if (canTryWasm) {
        try {
          const wasmMod = await import('@cornerstonejs/codec-openjpeg/decodewasmjs');
          const factory = (wasmMod.default ?? wasmMod) as unknown as ModuleFactory<OpenJpegModule>;
          const inst = await factory();
          openjpegLoaded = true;
          return inst;
        } catch {
          // Fall back to pure JS Emscripten build (also works under file:// in Tauri portable)
        }
      }
      const jsMod = await import('@cornerstonejs/codec-openjpeg/decode');
      const factory = (jsMod.default ?? jsMod) as unknown as ModuleFactory<OpenJpegModule>;
      const inst = await factory();
      openjpegLoaded = true;
      return inst;
    })().catch((err) => {
      openJpegPromise = null;
      throw err;
    });
  }
  return openJpegPromise;
}

async function getCharLs(): Promise<CharLsModule> {
  if (!charLsPromise) {
    charLsPromise = (async () => {
      const canTryWasm =
        typeof window !== 'undefined' &&
        (window.location.protocol === 'http:' || window.location.protocol === 'https:');
      if (canTryWasm) {
        try {
          const wasmMod = await import('@cornerstonejs/codec-charls/decodewasmjs');
          const factory = (wasmMod.default ?? wasmMod) as unknown as ModuleFactory<CharLsModule>;
          const inst = await factory();
          charlsLoaded = true;
          return inst;
        } catch {
          // Fall back to pure JS Emscripten build
        }
      }
      const jsMod = await import('@cornerstonejs/codec-charls/decode');
      const factory = (jsMod.default ?? jsMod) as unknown as ModuleFactory<CharLsModule>;
      const inst = await factory();
      charlsLoaded = true;
      return inst;
    })().catch((err) => {
      charLsPromise = null;
      throw err;
    });
  }
  return charLsPromise;
}

export async function decodeJpeg2000Frame(
  encodedFrame: Uint8Array,
  fallbackBitsAllocated: number
): Promise<{ bytes: Uint8Array; bitsAllocated: number; isBigEndian: boolean; info: EmscriptenFrameInfo }> {
  const mod = await getOpenJpeg();
  const decoder = new mod.J2KDecoder();
  try {
    const encBuf = decoder.getEncodedBuffer(encodedFrame.byteLength);
    encBuf.set(encodedFrame);
    decoder.decode();
    const info = decoder.getFrameInfo();
    const decView = decoder.getDecodedBuffer();
    // Copy out of Emscripten WASM heap before deleting decoder
    const copy = new Uint8Array(decView.byteLength);
    copy.set(decView);
    const bitsAllocated = info.bitsPerSample > 8 ? 16 : info.bitsPerSample > 0 ? 8 : fallbackBitsAllocated;
    return { bytes: copy, bitsAllocated, isBigEndian: false, info };
  } finally {
    decoder.delete();
  }
}

export async function decodeJpegLsFrame(
  encodedFrame: Uint8Array,
  fallbackBitsAllocated: number
): Promise<{ bytes: Uint8Array; bitsAllocated: number; isBigEndian: boolean; info: EmscriptenFrameInfo }> {
  const mod = await getCharLs();
  const decoder = new mod.JpegLSDecoder();
  try {
    const encBuf = decoder.getEncodedBuffer(encodedFrame.byteLength);
    encBuf.set(encodedFrame);
    decoder.decode();
    const info = decoder.getFrameInfo();
    const decView = decoder.getDecodedBuffer();
    const copy = new Uint8Array(decView.byteLength);
    copy.set(decView);
    const bitsAllocated = info.bitsPerSample > 8 ? 16 : info.bitsPerSample > 0 ? 8 : fallbackBitsAllocated;
    return { bytes: copy, bitsAllocated, isBigEndian: false, info };
  } finally {
    decoder.delete();
  }
}

/**
 * Registers real OpenJPEG (JPEG 2000) and CharLS (JPEG-LS) lazy decoders into dicomLoader.
 * Safe to call multiple times (idempotent). Codecs are only downloaded/initialized when a compressed frame is opened.
 */
export function registerBuiltinWasmCodecs(): void {
  if (registered) return;
  registered = true;

  for (const uid of J2K_TRANSFER_SYNTAXES) {
    registerDicomFrameDecoder(uid, async (encodedFrame, info) => {
      const res = await decodeJpeg2000Frame(encodedFrame, info.bitsAllocated);
      return {
        bytes: res.bytes,
        bitsAllocated: res.bitsAllocated,
        isBigEndian: res.isBigEndian
      };
    });
  }

  for (const uid of JPEGLS_TRANSFER_SYNTAXES) {
    registerDicomFrameDecoder(uid, async (encodedFrame, info) => {
      const res = await decodeJpegLsFrame(encodedFrame, info.bitsAllocated);
      return {
        bytes: res.bytes,
        bitsAllocated: res.bitsAllocated,
        isBigEndian: res.isBigEndian
      };
    });
  }
}

export function getWasmCodecStatus(): WasmCodecStatus {
  return {
    openjpegRegistered: registered,
    charlsRegistered: registered,
    openjpegLoaded,
    charlsLoaded
  };
}
