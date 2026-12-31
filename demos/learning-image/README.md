# Image processing: learning edition

This small standalone app lets you load a local image or create a deterministic generated image, then run one of three graduated lessons: grayscale + histogram, brightness/contrast via a lookup table, and a separable box blur. Each lesson has matching Rust and JavaScript implementations. Work through [LESSONS.md](LESSONS.md) for explanations, exercises, and answers.

## What to learn

1. The browser decodes the selected image and draws it into a canvas.
2. JavaScript sends a transferable pixel buffer to a module Worker.
3. The worker runs either the JavaScript baseline or the Rust/Wasm kernel.
4. The worker transfers the result buffer and histogram back for canvas rendering.
5. The UI reports operation time and checks that both paths produce the same result.

The Worker keeps the heavy loop off the UI thread. The Rust implementation may or may not beat the browser's optimized JavaScript for a particular image size; use the displayed measurement rather than assuming a result.

## Build and run

From the repository root in PowerShell:

```powershell
Set-Location .\demos\learning-image\rust
cargo test
rustup target add wasm32-unknown-unknown
Set-Location ..\web
npm install
npm run test:js
npm run dev
```

`npm run dev` generates the `wasm-bindgen` package with `wasm-pack --target web` before starting Vite. Open the local Vite URL printed in the terminal. For a production bundle, run `npm run build` from `web`; it rebuilds the generated package first.

## Interview walkthrough

- Explain why image pixels are represented as a flat RGBA byte buffer rather than thousands of JS objects.
- Identify every copy/transfer in the canvas → worker → Wasm → worker → canvas pipeline.
- Compare identical input and output for JS and Wasm; separate binding/transfer overhead from kernel time.
- Explain why grayscale is a learning workload, not proof of an industry-wide Wasm speedup.

The app only reads a user-selected local image in the browser; it does not upload the image.
