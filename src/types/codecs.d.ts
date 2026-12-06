declare module '@cornerstonejs/codec-openjpeg/decode' {
  export interface OpenJpegFrameInfo {
    width: number;
    height: number;
    bitsPerSample: number;
    componentCount: number;
    isSigned: boolean;
  }
  export interface OpenJpegDecoderInstance {
    getEncodedBuffer(size: number): Uint8Array;
    decode(): void;
    getFrameInfo(): OpenJpegFrameInfo;
    getDecodedBuffer(): Uint8Array;
    delete(): void;
  }
  export interface OpenJpegModule {
    J2KDecoder: new () => OpenJpegDecoderInstance;
  }
  const init: (opts?: Record<string, unknown>) => Promise<OpenJpegModule>;
  export default init;
}

declare module '@cornerstonejs/codec-openjpeg/decodewasmjs' {
  import type { OpenJpegModule } from '@cornerstonejs/codec-openjpeg/decode';
  const init: (opts?: Record<string, unknown>) => Promise<OpenJpegModule>;
  export default init;
}

declare module '@cornerstonejs/codec-charls/decode' {
  export interface CharLsFrameInfo {
    width: number;
    height: number;
    bitsPerSample: number;
    componentCount: number;
    isSigned?: boolean;
  }
  export interface CharLsDecoderInstance {
    getEncodedBuffer(size: number): Uint8Array;
    decode(): void;
    getFrameInfo(): CharLsFrameInfo;
    getDecodedBuffer(): Uint8Array;
    delete(): void;
  }
  export interface CharLsModule {
    JpegLSDecoder: new () => CharLsDecoderInstance;
  }
  const init: (opts?: Record<string, unknown>) => Promise<CharLsModule>;
  export default init;
}

declare module '@cornerstonejs/codec-charls/decodewasmjs' {
  import type { CharLsModule } from '@cornerstonejs/codec-charls/decode';
  const init: (opts?: Record<string, unknown>) => Promise<CharLsModule>;
  export default init;
}

declare module '@cornerstonejs/codec-openjpeg' {
  const init: (opts?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  export default init;
}

declare module '@cornerstonejs/codec-charls' {
  const init: (opts?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  export default init;
}

