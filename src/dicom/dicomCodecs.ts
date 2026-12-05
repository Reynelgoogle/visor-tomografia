export const DEFLATED_EXPLICIT_VR_LE = '1.2.840.10008.1.2.1.99';

export interface TransferSyntaxCapability {
  uid: string;
  name: string;
  support: 'native' | 'browser-8bit' | 'plugin-ready';
  notes: string;
}

export const TRANSFER_SYNTAX_MATRIX: TransferSyntaxCapability[] = [
  { uid: '1.2.840.10008.1.2', name: 'Implicit VR Little Endian', support: 'native', notes: 'Soporte nativo completo' },
  { uid: '1.2.840.10008.1.2.1', name: 'Explicit VR Little Endian', support: 'native', notes: 'Soporte nativo completo' },
  { uid: '1.2.840.10008.1.2.2', name: 'Explicit VR Big Endian', support: 'native', notes: 'Soporte nativo (retirado PS3.5)' },
  {
    uid: '1.2.840.10008.1.2.1.99',
    name: 'Deflated Explicit VR Little Endian',
    support: 'native',
    notes: 'Descompresión RFC 1951 (deflate-raw) integrada'
  },
  { uid: '1.2.840.10008.1.2.5', name: 'RLE Lossless', support: 'native', notes: 'Decodificador PackBits PS3.5 Annex G' },
  {
    uid: '1.2.840.10008.1.2.4.57',
    name: 'JPEG Lossless (Process 14)',
    support: 'native',
    notes: 'jpeg-lossless-decoder-js (8/12/16-bit)'
  },
  {
    uid: '1.2.840.10008.1.2.4.70',
    name: 'JPEG Lossless SV1 (Process 14 [1])',
    support: 'native',
    notes: 'jpeg-lossless-decoder-js (8/12/16-bit)'
  },
  {
    uid: '1.2.840.10008.1.2.4.50',
    name: 'JPEG Baseline (Process 1)',
    support: 'browser-8bit',
    notes: 'Decodificación vía createImageBitmap (8-bit)'
  },
  {
    uid: '1.2.840.10008.1.2.4.51',
    name: 'JPEG Extended (Process 2 & 4)',
    support: 'browser-8bit',
    notes: 'Decodificación 8-bit con aviso si BitsStored > 8'
  },
  {
    uid: '1.2.840.10008.1.2.4.80',
    name: 'JPEG-LS Lossless',
    support: 'plugin-ready',
    notes: 'Hook registerDicomFrameDecoder() listo para CharLS WASM'
  },
  {
    uid: '1.2.840.10008.1.2.4.81',
    name: 'JPEG-LS Near-Lossless',
    support: 'plugin-ready',
    notes: 'Hook registerDicomFrameDecoder() listo para CharLS WASM'
  },
  {
    uid: '1.2.840.10008.1.2.4.90',
    name: 'JPEG 2000 Image Compression (Lossless)',
    support: 'plugin-ready',
    notes: 'Hook registerDicomFrameDecoder() listo para OpenJPEG WASM'
  },
  {
    uid: '1.2.840.10008.1.2.4.91',
    name: 'JPEG 2000 Image Compression',
    support: 'plugin-ready',
    notes: 'Hook registerDicomFrameDecoder() listo para OpenJPEG WASM'
  }
];

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'undefined') {
    const copy = new Uint8Array(compressed.byteLength);
    copy.set(compressed);
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    const writePromise = writer.write(copy).then(() => writer.close());
    const reader = ds.readable.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          total += value.byteLength;
        }
      }
      await writePromise;
      const out = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) {
        out.set(c, off);
        off += c.byteLength;
      }
      return out;
    } catch {
      // Fall through to zlib attempt if stream includes 2-byte header
    }
    // Retry with standard zlib ('deflate') in case exporter added RFC 1950 header
    const dsZlib = new DecompressionStream('deflate');
    const w2 = dsZlib.writable.getWriter();
    const wp2 = w2.write(copy).then(() => w2.close());
    const r2 = dsZlib.readable.getReader();
    const chunks2: Uint8Array[] = [];
    let total2 = 0;
    while (true) {
      const { value, done } = await r2.read();
      if (done) break;
      if (value) {
        chunks2.push(value);
        total2 += value.byteLength;
      }
    }
    await wp2;
    const out2 = new Uint8Array(total2);
    let off2 = 0;
    for (const c of chunks2) {
      out2.set(c, off2);
      off2 += c.byteLength;
    }
    return out2;
  }
  throw new Error(
    'Este entorno no soporta DecompressionStream para Transfer Syntax Deflated (1.2.840.10008.1.2.1.99).'
  );
}

/**
 * Checks if a Part 10 DICOM buffer uses Deflated Explicit VR Little Endian
 * (1.2.840.10008.1.2.1.99). If so, inflates the dataset after Group 0002 File Meta
 * Information and returns a standard Explicit VR Little Endian Part 10 buffer ready
 * for `dicomParser.parseDicom`.
 */
export async function maybeInflateDeflatedDicom(byteArray: Uint8Array): Promise<Uint8Array> {
  if (byteArray.byteLength < 140) return byteArray;
  // Verify Part 10 'DICM' magic
  if (
    byteArray[128] !== 0x44 ||
    byteArray[129] !== 0x49 ||
    byteArray[130] !== 0x43 ||
    byteArray[131] !== 0x4d
  ) {
    return byteArray;
  }

  // Parse Group 0002 directly (DICOM Part 10 mandates Explicit VR Little Endian for File Meta Info)
  // This avoids calling dicomParser.parseDicom on a deflated stream where it throws before inflating.
  const dv = new DataView(byteArray.buffer, byteArray.byteOffset, byteArray.byteLength);
  const longVRs = new Set(['OB', 'OD', 'OF', 'OL', 'OW', 'SQ', 'UC', 'UN', 'UR', 'UT']);
  let offset = 132;
  let datasetOffset = 132;
  let tsUid = '';
  let tsDataOffset = -1;
  let tsDataLen = 0;

  while (offset + 8 <= byteArray.byteLength) {
    const group = dv.getUint16(offset, true);
    if (group !== 0x0002) break;
    const elem = dv.getUint16(offset + 2, true);
    const vr = String.fromCharCode(byteArray[offset + 4], byteArray[offset + 5]);
    let len = 0;
    let dataStart = 0;
    if (longVRs.has(vr)) {
      if (offset + 12 > byteArray.byteLength) break;
      len = dv.getUint32(offset + 8, true);
      dataStart = offset + 12;
    } else {
      len = dv.getUint16(offset + 6, true);
      dataStart = offset + 8;
    }
    if (len === 0xffffffff || dataStart + len > byteArray.byteLength) break;

    if (elem === 0x0000 && len === 4) {
      const groupLen = dv.getUint32(dataStart, true);
      datasetOffset = dataStart + 4 + groupLen;
    } else if (elem === 0x0010) {
      tsDataOffset = dataStart;
      tsDataLen = len;
      let s = '';
      for (let i = 0; i < len; i++) {
        const ch = byteArray[dataStart + i];
        if (ch === 0) break;
        s += String.fromCharCode(ch);
      }
      tsUid = s.trim();
    }

    offset = dataStart + len;
    if (offset > datasetOffset && datasetOffset === 132) {
      datasetOffset = offset;
    }
  }
  if (datasetOffset < offset) datasetOffset = offset;

  if (tsUid !== DEFLATED_EXPLICIT_VR_LE) {
    return byteArray;
  }

  if (datasetOffset <= 132 || datasetOffset >= byteArray.byteLength) {
    return byteArray;
  }

  const compressedBody = byteArray.subarray(datasetOffset);
  const inflatedBody = await inflateRawBytes(compressedBody);

  // Build new header rewriting TransferSyntaxUID (0002,0010) to 1.2.840.10008.1.2.1
  const outHeader = new Uint8Array(datasetOffset);
  outHeader.set(byteArray.subarray(0, datasetOffset));
  if (tsDataOffset >= 0 && tsDataLen >= 20) {
    const newTs = '1.2.840.10008.1.2.1';
    for (let i = 0; i < tsDataLen; i++) {
      outHeader[tsDataOffset + i] = i < newTs.length ? newTs.charCodeAt(i) : 0x00;
    }
  }

  const combined = new Uint8Array(outHeader.byteLength + inflatedBody.byteLength);
  combined.set(outHeader, 0);
  combined.set(inflatedBody, outHeader.byteLength);
  return combined;
}

/**
 * Helper used in tests and export tooling to compress a Part 10 DICOM buffer into
 * Deflated Explicit VR Little Endian (1.2.840.10008.1.2.1.99).
 */
export async function deflateRawBytes(plain: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') {
    throw new Error('CompressionStream no está disponible en este entorno.');
  }
  const copy = new Uint8Array(plain.byteLength);
  copy.set(plain);
  const cs = new CompressionStream('deflate-raw');
  const writer = cs.writable.getWriter();
  const wp = writer.write(copy).then(() => writer.close());
  const reader = cs.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  await wp;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}
