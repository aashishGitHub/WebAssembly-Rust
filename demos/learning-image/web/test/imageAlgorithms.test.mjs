import assert from "node:assert/strict";
import test from "node:test";
import { boxBlur, brightnessContrast, grayscaleAndHistogram } from "../src/imageAlgorithms.ts";

test("converts RGB to grayscale, preserves alpha, and counts pixels", () => {
  const pixels = new Uint8Array([255, 0, 0, 73, 0, 255, 0, 91]);

  const histogram = grayscaleAndHistogram(pixels);

  assert.deepEqual([...pixels], [77, 77, 77, 73, 149, 149, 149, 91]);
  assert.equal(histogram[77], 1);
  assert.equal(histogram[149], 1);
  assert.equal(histogram.reduce((sum, count) => sum + count, 0), 2);
});

test("rejects a byte sequence that is not complete RGBA pixels", () => {
  assert.throws(
    () => grayscaleAndHistogram(new Uint8Array([1, 2, 3])),
    /divisible by four/,
  );
});

test("returns a zeroed histogram for an empty image", () => {
  const histogram = grayscaleAndHistogram(new Uint8Array());

  assert.equal(histogram.length, 256);
  assert.equal(histogram.reduce((sum, count) => sum + count, 0), 0);
});

// Lesson 2 and 3 expectations are identical to the Rust unit tests in rust/src/lib.rs.

test("lesson 2: zero brightness and contrast is the identity", () => {
  const pixels = new Uint8Array([0, 64, 200, 255, 255, 128, 1, 10]);
  const histogram = brightnessContrast(pixels, 0, 0);
  assert.deepEqual([...pixels], [0, 64, 200, 255, 255, 128, 1, 10]);
  assert.equal(histogram.reduce((sum, count) => sum + count, 0), 2);
});

test("lesson 2: brightness clamps and contrast stretches around mid-grey", () => {
  const bright = new Uint8Array([250, 10, 128, 7]);
  brightnessContrast(bright, 20, 0);
  assert.deepEqual([...bright], [255, 30, 148, 7]);

  const contrasted = new Uint8Array([100, 156, 128, 0]);
  brightnessContrast(contrasted, 0, 128);
  assert.deepEqual([...contrasted], [44, 211, 128, 0]);
  assert.throws(() => brightnessContrast(new Uint8Array(4), 0, 255), /contrast/);
});

test("lesson 3: box blur averages neighbours with edge clamping and keeps alpha", () => {
  const pixels = new Uint8Array([0, 0, 0, 1, 90, 0, 0, 2, 255, 0, 0, 3]);
  boxBlur(pixels, 3, 1, 1);
  assert.deepEqual([pixels[0], pixels[4], pixels[8]], [30, 115, 200]);
  assert.deepEqual([pixels[3], pixels[7], pixels[11]], [1, 2, 3]);
});

test("lesson 3: box blur validates dimensions and radius", () => {
  assert.throws(() => boxBlur(new Uint8Array(16), 3, 1, 1), /width × height/);
  assert.throws(() => boxBlur(new Uint8Array(16), 2, 2, 9), /radius/);
});

test("lesson 3: blurring a flat image leaves it unchanged", () => {
  const pixels = new Uint8Array(5 * 4 * 4).fill(77);
  boxBlur(pixels, 5, 4, 2);
  assert.ok(pixels.every((value) => value === 77));
});
