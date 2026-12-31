//! Image lab kernels.
//!
//! The lesson logic lives in plain Rust functions that return `Result<_, String>`; the
//! `#[wasm_bindgen]` exports at the bottom only convert errors to `JsValue`. Keeping
//! `JsValue` out of the kernels matters for testing: creating a `JsValue` calls into the JS
//! host, which panics under native `cargo test`.

use wasm_bindgen::prelude::*;

pub const MAX_BLUR_RADIUS: u32 = 8;

/// Integer luma (BT.601 weights in 8.8 fixed point). Shared by every lesson so JS and Rust agree exactly.
fn luma(red: u8, green: u8, blue: u8) -> u8 {
    ((77 * u32::from(red) + 150 * u32::from(green) + 29 * u32::from(blue) + 128) >> 8) as u8
}

fn luma_histogram(rgba: &[u8]) -> Vec<u32> {
    let mut histogram = vec![0_u32; 256];
    for pixel in rgba.chunks_exact(4) {
        histogram[usize::from(luma(pixel[0], pixel[1], pixel[2]))] += 1;
    }
    histogram
}

fn require_rgba(rgba: &[u8]) -> Result<(), String> {
    if rgba.len() % 4 != 0 {
        return Err("RGBA input length must be divisible by four".into());
    }
    Ok(())
}

/// Lesson 1 — per-pixel map: grayscale in place, returning the luma histogram.
pub fn grayscale(rgba: &mut [u8]) -> Result<Vec<u32>, String> {
    require_rgba(rgba)?;
    let mut histogram = vec![0_u32; 256];
    for pixel in rgba.chunks_exact_mut(4) {
        let gray = luma(pixel[0], pixel[1], pixel[2]);
        pixel[0] = gray;
        pixel[1] = gray;
        pixel[2] = gray;
        histogram[usize::from(gray)] += 1;
    }
    Ok(histogram)
}

/// Lesson 2 — per-pixel arithmetic with clamping.
/// `brightness` is added after contrast; `contrast` in -255..=254 uses the classic
/// `259(c+255) / 255(259-c)` curve, computed in 8.8 fixed point so JS can match bit-for-bit.
pub fn adjust_brightness_contrast(rgba: &mut [u8], brightness: i32, contrast: i32) -> Result<Vec<u32>, String> {
    require_rgba(rgba)?;
    if !(-255..=255).contains(&brightness) || !(-255..=254).contains(&contrast) {
        return Err("Brightness must be -255..255 and contrast -255..254".into());
    }
    let factor_q8 = (259 * i64::from(contrast + 255) * 256) / (255 * i64::from(259 - contrast));
    // A 256-entry lookup table turns three multiplications per pixel into three loads.
    let mut table = [0_u8; 256];
    for (value, slot) in table.iter_mut().enumerate() {
        let adjusted = ((factor_q8 * (value as i64 - 128)) >> 8) + 128 + i64::from(brightness);
        *slot = adjusted.clamp(0, 255) as u8;
    }
    for pixel in rgba.chunks_exact_mut(4) {
        pixel[0] = table[usize::from(pixel[0])];
        pixel[1] = table[usize::from(pixel[1])];
        pixel[2] = table[usize::from(pixel[2])];
    }
    Ok(luma_histogram(rgba))
}

/// Lesson 3 — a neighbourhood operation that needs image dimensions.
/// Separable box blur (horizontal then vertical pass) with edge clamping; alpha is preserved.
pub fn blur(rgba: &mut [u8], width: u32, height: u32, radius: u32) -> Result<Vec<u32>, String> {
    require_rgba(rgba)?;
    let expected = u64::from(width) * u64::from(height) * 4;
    if rgba.len() as u64 != expected {
        return Err("Pixel buffer does not match width × height × 4".into());
    }
    if radius == 0 || radius > MAX_BLUR_RADIUS {
        return Err("Blur radius must be between 1 and 8".into());
    }

    let (w, h, r) = (width as usize, height as usize, radius as i64);
    let window = 2 * radius + 1;
    let mut temp = rgba.to_vec();
    let clamp = |value: i64, max: usize| value.clamp(0, max as i64 - 1) as usize;

    for y in 0..h {
        for x in 0..w {
            for channel in 0..3 {
                let mut sum = 0_u32;
                for k in -r..=r {
                    sum += u32::from(rgba[(y * w + clamp(x as i64 + k, w)) * 4 + channel]);
                }
                temp[(y * w + x) * 4 + channel] = ((sum + window / 2) / window) as u8;
            }
        }
    }
    for y in 0..h {
        for x in 0..w {
            for channel in 0..3 {
                let mut sum = 0_u32;
                for k in -r..=r {
                    sum += u32::from(temp[(clamp(y as i64 + k, h) * w + x) * 4 + channel]);
                }
                rgba[(y * w + x) * 4 + channel] = ((sum + window / 2) / window) as u8;
            }
        }
    }
    Ok(luma_histogram(rgba))
}

fn to_js(message: String) -> JsValue {
    JsValue::from_str(&message)
}

// `&mut [u8]` is copied into Wasm memory, mutated, and copied back into the caller's array.

#[wasm_bindgen]
pub fn grayscale_and_histogram(rgba: &mut [u8]) -> Result<Vec<u32>, JsValue> {
    grayscale(rgba).map_err(to_js)
}

#[wasm_bindgen]
pub fn brightness_contrast(rgba: &mut [u8], brightness: i32, contrast: i32) -> Result<Vec<u32>, JsValue> {
    adjust_brightness_contrast(rgba, brightness, contrast).map_err(to_js)
}

#[wasm_bindgen]
pub fn box_blur(rgba: &mut [u8], width: u32, height: u32, radius: u32) -> Result<Vec<u32>, JsValue> {
    blur(rgba, width, height, radius).map_err(to_js)
}

#[cfg(test)]
mod tests {
    use super::{adjust_brightness_contrast, blur, grayscale};

    #[test]
    fn converts_rgb_to_gray_and_preserves_alpha() {
        let mut rgba = [255, 0, 0, 73];
        let histogram = grayscale(&mut rgba).expect("valid RGBA pixel");

        assert_eq!(rgba, [77, 77, 77, 73]);
        assert_eq!(histogram[77], 1);
        assert_eq!(histogram.iter().sum::<u32>(), 1);
    }

    #[test]
    fn rejects_incomplete_rgba_pixels() {
        let mut rgba = [1, 2, 3];
        assert!(grayscale(&mut rgba).is_err());
    }

    #[test]
    fn handles_empty_input() {
        let mut rgba = [];
        let histogram = grayscale(&mut rgba).expect("empty input is valid");

        assert_eq!(histogram.len(), 256);
        assert!(histogram.iter().all(|count| *count == 0));
    }

    #[test]
    fn contrast_zero_and_brightness_zero_is_identity() {
        let mut rgba = [0, 64, 200, 255, 255, 128, 1, 10];
        let histogram = adjust_brightness_contrast(&mut rgba, 0, 0).unwrap();
        assert_eq!(rgba, [0, 64, 200, 255, 255, 128, 1, 10]);
        assert_eq!(histogram.iter().sum::<u32>(), 2);
    }

    #[test]
    fn brightness_clamps_and_contrast_stretches_from_mid_grey() {
        let mut rgba = [250, 10, 128, 7];
        adjust_brightness_contrast(&mut rgba, 20, 0).unwrap();
        assert_eq!(rgba, [255, 30, 148, 7]);

        // factor = 259·383·256 / (255·131) = 760 (q8); (760·-28) >> 8 = -84 (arithmetic shift floors).
        let mut rgba = [100, 156, 128, 0];
        adjust_brightness_contrast(&mut rgba, 0, 128).unwrap();
        assert_eq!(rgba, [44, 211, 128, 0]);
        assert!(adjust_brightness_contrast(&mut rgba, 0, 255).is_err());
    }

    #[test]
    fn box_blur_averages_neighbours_with_edge_clamping() {
        // 3×1 image: red channel 0, 90, 255; alpha must be untouched.
        let mut rgba = [0, 0, 0, 1, 90, 0, 0, 2, 255, 0, 0, 3];
        blur(&mut rgba, 3, 1, 1).unwrap();
        assert_eq!([rgba[0], rgba[4], rgba[8]], [30, 115, 200]);
        assert_eq!([rgba[3], rgba[7], rgba[11]], [1, 2, 3]);
    }

    #[test]
    fn box_blur_rejects_mismatched_dimensions_and_radius() {
        let mut rgba = [0_u8; 16];
        assert!(blur(&mut rgba, 3, 1, 1).is_err());
        assert!(blur(&mut rgba, 2, 2, 9).is_err());
    }

    #[test]
    fn blurring_a_flat_image_leaves_it_unchanged() {
        let mut rgba = [77_u8; 5 * 4 * 4];
        blur(&mut rgba, 5, 4, 2).unwrap();
        assert!(rgba.iter().all(|value| *value == 77));
    }
}
