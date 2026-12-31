/**
 * JavaScript baselines for the image lessons. Each function mirrors the Rust export of the
 * same name in `rust/src/lib.rs` using identical integer arithmetic, so outputs match exactly.
 */

export const MAX_BLUR_RADIUS = 8;

function luma(red: number, green: number, blue: number): number {
  return (77 * red + 150 * green + 29 * blue + 128) >> 8;
}

function requireRgba(pixels: Uint8Array): void {
  if (pixels.length % 4 !== 0) {
    throw new Error("RGBA input length must be divisible by four");
  }
}

export function lumaHistogram(pixels: Uint8Array): Uint32Array {
  const histogram = new Uint32Array(256);
  for (let offset = 0; offset < pixels.length; offset += 4) {
    histogram[luma(pixels[offset], pixels[offset + 1], pixels[offset + 2])] += 1;
  }
  return histogram;
}

/** Lesson 1 — grayscale in place; returns the luma histogram. */
export function grayscaleAndHistogram(pixels: Uint8Array): Uint32Array {
  requireRgba(pixels);
  const histogram = new Uint32Array(256);
  for (let offset = 0; offset < pixels.length; offset += 4) {
    const gray = luma(pixels[offset], pixels[offset + 1], pixels[offset + 2]);
    pixels[offset] = gray;
    pixels[offset + 1] = gray;
    pixels[offset + 2] = gray;
    histogram[gray] += 1;
  }
  return histogram;
}

/** Lesson 2 — brightness/contrast via a 256-entry lookup table (8.8 fixed-point contrast factor). */
export function brightnessContrast(pixels: Uint8Array, brightness: number, contrast: number): Uint32Array {
  requireRgba(pixels);
  if (!Number.isInteger(brightness) || brightness < -255 || brightness > 255 || !Number.isInteger(contrast) || contrast < -255 || contrast > 254) {
    throw new Error("Brightness must be -255..255 and contrast -255..254");
  }
  // Both operands are positive, so Math.floor equals Rust's truncating integer division.
  const factorQ8 = Math.floor((259 * (contrast + 255) * 256) / (255 * (259 - contrast)));
  const table = new Uint8Array(256);
  for (let value = 0; value < 256; value += 1) {
    // `>>` is an arithmetic (flooring) shift, matching Rust's i64 `>>` for these magnitudes.
    const adjusted = ((factorQ8 * (value - 128)) >> 8) + 128 + brightness;
    table[value] = Math.min(255, Math.max(0, adjusted));
  }
  for (let offset = 0; offset < pixels.length; offset += 4) {
    pixels[offset] = table[pixels[offset]];
    pixels[offset + 1] = table[pixels[offset + 1]];
    pixels[offset + 2] = table[pixels[offset + 2]];
  }
  return lumaHistogram(pixels);
}

/** Lesson 3 — separable box blur with edge clamping; alpha is preserved. */
export function boxBlur(pixels: Uint8Array, width: number, height: number, radius: number): Uint32Array {
  requireRgba(pixels);
  if (pixels.length !== width * height * 4) {
    throw new Error("Pixel buffer does not match width × height × 4");
  }
  if (!Number.isInteger(radius) || radius < 1 || radius > MAX_BLUR_RADIUS) {
    throw new Error("Blur radius must be between 1 and 8");
  }

  const window = 2 * radius + 1;
  const half = Math.floor(window / 2);
  const temp = pixels.slice();
  const clamp = (value: number, max: number) => Math.min(max - 1, Math.max(0, value));

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      for (let channel = 0; channel < 3; channel += 1) {
        let sum = 0;
        for (let k = -radius; k <= radius; k += 1) {
          sum += pixels[(y * width + clamp(x + k, width)) * 4 + channel];
        }
        temp[(y * width + x) * 4 + channel] = Math.floor((sum + half) / window);
      }
    }
  }
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      for (let channel = 0; channel < 3; channel += 1) {
        let sum = 0;
        for (let k = -radius; k <= radius; k += 1) {
          sum += temp[(clamp(y + k, height) * width + x) * 4 + channel];
        }
        pixels[(y * width + x) * 4 + channel] = Math.floor((sum + half) / window);
      }
    }
  }
  return lumaHistogram(pixels);
}
