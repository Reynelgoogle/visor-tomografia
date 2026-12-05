import type { VolumeData } from '../types/dicom';

interface LruEntry<T> {
  key: string;
  value: T;
  bytes: number;
  lastUsed: number;
}

/**
 * Byte-budgeted Least-Recently-Used (LRU) memory cache for decoded DICOM volumes,
 * segmentation masks, or precomputed slices. Protects desktop/browser RAM on large CT series.
 */
export class ByteLruCache<T> {
  private map = new Map<string, LruEntry<T>>();
  private totalBytes = 0;
  private maxBytes: number;
  private clock = 0;
  private pinned = new Set<string>();
  private onEvict?: (key: string, value: T) => void;

  constructor(maxBytes: number, onEvict?: (key: string, value: T) => void) {
    this.maxBytes = Math.max(1024 * 1024, maxBytes);
    this.onEvict = onEvict;
  }

  setMaxBytes(maxBytes: number): number {
    this.maxBytes = Math.max(1024 * 1024, maxBytes);
    return this.evictIfNeeded();
  }

  pin(key: string): void {
    this.pinned.add(key);
  }

  unpin(key: string): void {
    this.pinned.delete(key);
  }

  get(key: string): T | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    entry.lastUsed = ++this.clock;
    // Refresh insertion order
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  set(key: string, value: T, bytes: number): number {
    const prev = this.map.get(key);
    if (prev) {
      this.totalBytes -= prev.bytes;
      this.map.delete(key);
    }
    const safeBytes = Math.max(0, Math.round(bytes));
    this.map.set(key, {
      key,
      value,
      bytes: safeBytes,
      lastUsed: ++this.clock
    });
    this.totalBytes += safeBytes;
    return this.evictIfNeeded(key);
  }

  delete(key: string): boolean {
    const prev = this.map.get(key);
    if (!prev) return false;
    this.totalBytes -= prev.bytes;
    this.map.delete(key);
    this.pinned.delete(key);
    this.onEvict?.(key, prev.value);
    return true;
  }

  clear(): void {
    for (const [k, e] of this.map.entries()) {
      this.onEvict?.(k, e.value);
    }
    this.map.clear();
    this.pinned.clear();
    this.totalBytes = 0;
  }

  stats(): { count: number; totalBytes: number; maxBytes: number; usagePct: number } {
    return {
      count: this.map.size,
      totalBytes: this.totalBytes,
      maxBytes: this.maxBytes,
      usagePct: this.maxBytes > 0 ? Math.min(100, Math.round((this.totalBytes / this.maxBytes) * 100)) : 0
    };
  }

  private evictIfNeeded(protectKey?: string): number {
    let evicted = 0;
    if (this.totalBytes <= this.maxBytes) return 0;
    for (const [k, entry] of this.map.entries()) {
      if (this.totalBytes <= this.maxBytes) break;
      if (k === protectKey || this.pinned.has(k)) continue;
      this.map.delete(k);
      this.totalBytes -= entry.bytes;
      evicted++;
      this.onEvict?.(k, entry.value);
    }
    return evicted;
  }
}

/** Shared runtime LRU cache for active/recent decoded volumes (default 768 MB budget). */
export const volumeMemoryCache = new ByteLruCache<VolumeData>(768 * 1024 * 1024);

/** Shared runtime LRU cache for per-series segmentation mask Uint8Arrays (default 256 MB budget). */
export const maskMemoryCache = new ByteLruCache<Uint8Array>(256 * 1024 * 1024);

export function getVolumeByteSize(v: VolumeData): number {
  return v.data.byteLength + (v.geometry?.slicePositions.length ?? 0) * 8;
}
