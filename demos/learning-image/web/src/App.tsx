import { useEffect, useRef, useState } from "react";
import type { Operation } from "./image.worker.ts";

const LESSONS: Array<{ kind: Operation["kind"]; label: string }> = [
  { kind: "grayscale", label: "Lesson 1 · Grayscale + histogram" },
  { kind: "brightness-contrast", label: "Lesson 2 · Brightness / contrast (lookup table)" },
  { kind: "box-blur", label: "Lesson 3 · Box blur (neighbourhood, needs width/height)" },
];

type ProcessingMode = "javascript" | "wasm";

interface WorkerResult {
  id: number;
  mode: ProcessingMode;
  pixels: ArrayBuffer;
  histogram: Uint32Array;
  computeMs: number;
  wasmInitMs: number;
}

interface WorkerError {
  id: number;
  error: string;
}

interface PendingRequest {
  resolve: (result: WorkerResult) => void;
  reject: (error: Error) => void;
}

interface Measurement {
  computeMs: number;
  roundTripMs: number;
  wasmInitMs: number;
}

const IMAGE_WIDTH = 1920;
const IMAGE_HEIGHT = 1080;
const MAX_IMAGE_EDGE = 2048;

function drawGeneratedImage(canvas: HTMLCanvasElement): void {
  canvas.width = IMAGE_WIDTH;
  canvas.height = IMAGE_HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("This browser could not create a 2D canvas context");
  }

  const gradient = context.createLinearGradient(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);
  gradient.addColorStop(0, "#e35843");
  gradient.addColorStop(0.45, "#30a9a0");
  gradient.addColorStop(1, "#283d8a");
  context.fillStyle = gradient;
  context.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);
  for (let index = 0; index < 32; index += 1) {
    context.fillStyle = `rgba(255, 255, 255, ${0.08 + (index % 4) * 0.03})`;
    context.fillRect(index * 67, (index * 97) % IMAGE_HEIGHT, 33, IMAGE_HEIGHT / 2);
  }
}

export default function App() {
  const inputCanvas = useRef<HTMLCanvasElement>(null);
  const outputCanvas = useRef<HTMLCanvasElement>(null);
  const workerRef = useRef<Worker | undefined>(undefined);
  const nextId = useRef(1);
  const pending = useRef(new Map<number, PendingRequest>());
  const [dimensions, setDimensions] = useState(`${IMAGE_WIDTH} × ${IMAGE_HEIGHT}`);
  const [histogram, setHistogram] = useState<Uint32Array>();
  const [measurements, setMeasurements] = useState<Partial<Record<ProcessingMode, Measurement>>>({});
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Ready. Choose an operation to process the input.");
  const [lesson, setLesson] = useState<Operation["kind"]>("grayscale");
  const [brightness, setBrightness] = useState(20);
  const [contrast, setContrast] = useState(40);
  const [radius, setRadius] = useState(2);
  const operation: Operation =
    lesson === "grayscale"
      ? { kind: "grayscale" }
      : lesson === "brightness-contrast"
        ? { kind: "brightness-contrast", brightness, contrast }
        : { kind: "box-blur", radius };

  useEffect(() => {
    const worker = new Worker(new URL("./image.worker.ts", import.meta.url), {
      type: "module",
    });
    workerRef.current = worker;
    worker.addEventListener("message", (event: MessageEvent<WorkerResult | WorkerError>) => {
      const message = event.data;
      const request = pending.current.get(message.id);
      if (!request) {
        return;
      }
      pending.current.delete(message.id);

      if ("error" in message) {
        request.reject(new Error(message.error));
        return;
      }

      request.resolve(message);
    });

    // Without these, a crashed worker never replies and every pending request (and the busy UI) hangs.
    const failWorker = (reason: string) => {
      worker.terminate();
      if (workerRef.current === worker) {
        workerRef.current = undefined;
      }
      for (const request of pending.current.values()) {
        request.reject(new Error(`${reason}. Reload the page to try again.`));
      }
      pending.current.clear();
    };
    worker.addEventListener("error", (event) => {
      event.preventDefault();
      failWorker(`Image worker crashed: ${event.message || "unknown error"}`);
    });
    worker.addEventListener("messageerror", () => failWorker("Image worker sent a message that could not be read"));

    return () => {
      worker.terminate();
      for (const request of pending.current.values()) {
        request.reject(new Error("Image worker stopped"));
      }
      pending.current.clear();
    };
  }, []);

  useEffect(() => {
    const canvas = inputCanvas.current;
    if (!canvas) {
      return;
    }
    try {
      drawGeneratedImage(canvas);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  }, []);

  async function loadImage(file: File): Promise<void> {
    setBusy(true);
    setStatus("Loading image locally…");
    try {
      const bitmap = await createImageBitmap(file);
      try {
        const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
        const width = Math.max(1, Math.round(bitmap.width * scale));
        const height = Math.max(1, Math.round(bitmap.height * scale));
        const canvas = inputCanvas.current;
        const context = canvas?.getContext("2d");
        if (!canvas || !context) {
          throw new Error("The image canvas is unavailable");
        }

        canvas.width = width;
        canvas.height = height;
        context.drawImage(bitmap, 0, 0, width, height);
        const output = outputCanvas.current;
        if (output) {
          output.width = width;
          output.height = height;
          output.getContext("2d")?.clearRect(0, 0, width, height);
        }
        setDimensions(`${width} × ${height}`);
        setHistogram(undefined);
        setMeasurements({});
        setStatus("Image loaded locally. Choose JavaScript or WebAssembly to process it.");
      } finally {
        bitmap.close();
      }
    } finally {
      setBusy(false);
    }
  }

  function process(mode: ProcessingMode): Promise<WorkerResult> {
    const canvas = inputCanvas.current;
    const context = canvas?.getContext("2d");
    const worker = workerRef.current;
    if (!canvas || !context || !worker) {
      return Promise.reject(new Error("Image processing is not ready"));
    }

    // Preserve the dimensions paired with this pixel buffer across the worker round-trip.
    const width = canvas.width;
    const height = canvas.height;
    const imageData = context.getImageData(0, 0, width, height);
    const pixels = new Uint8Array(imageData.data);
    const pixelBuffer = pixels.buffer;
    if (!(pixelBuffer instanceof ArrayBuffer)) {
      return Promise.reject(new Error("Image pixel buffer is not transferable"));
    }
    const id = nextId.current++;
    const startedAt = performance.now();

    return new Promise<WorkerResult>((resolve, reject) => {
      pending.current.set(id, { resolve, reject });
      worker.postMessage({ id, mode, operation, width, height, pixels: pixelBuffer }, [pixelBuffer]);
    }).then((result) => {
      const output = outputCanvas.current;
      const outputContext = output?.getContext("2d");
      if (!output || !outputContext) {
        throw new Error("The output canvas is unavailable");
      }
      if (result.pixels.byteLength !== width * height * 4) {
        throw new Error("Worker returned pixels with an unexpected image size");
      }

      output.width = width;
      output.height = height;
      outputContext.putImageData(
        new ImageData(new Uint8ClampedArray(result.pixels), width, height),
        0,
        0,
      );

      setHistogram(result.histogram);
      setMeasurements((current) => ({
        ...current,
        [mode]: {
          computeMs: result.computeMs,
          roundTripMs: performance.now() - startedAt,
          wasmInitMs: result.wasmInitMs,
        },
      }));
      return result;
    });
  }

  async function run(mode: ProcessingMode): Promise<void> {
    setBusy(true);
    setStatus(`Processing with ${mode === "wasm" ? "Rust/WebAssembly" : "JavaScript"} in a worker…`);
    try {
      await process(mode);
      setStatus("Complete. Compare compute and round-trip times on this device.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  const maxBin = histogram ? Math.max(1, ...histogram) : 1;

  return (
    <main className="page-shell">
      <header className="hero">
        <p className="eyebrow">Rust + WebAssembly · learning edition</p>
        <h1>Image Processing Lab</h1>
        <p>
          Apply the same grayscale transform in JavaScript or Rust/Wasm. Both run in a
          module worker so image processing does not block this page's interactions.
        </p>
      </header>

      <section className="panel controls" aria-labelledby="controls-title">
        <div>
          <h2 id="controls-title">Input and operation</h2>
          <p className="muted">
            {dimensions} pixels · generated locally or loaded from your device
          </p>
        </div>
        <label className="file-picker">
          <span>Choose local image</span>
          <input
            type="file"
            accept="image/*"
            disabled={busy}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) {
                void loadImage(file).catch((error: unknown) => {
                  setStatus(error instanceof Error ? error.message : String(error));
                });
              }
            }}
          />
        </label>
        <div className="lesson-controls">
          <label>
            Lesson
            <select value={lesson} disabled={busy} onChange={(event) => setLesson(event.currentTarget.value as Operation["kind"])}>
              {LESSONS.map((item) => (
                <option key={item.kind} value={item.kind}>{item.label}</option>
              ))}
            </select>
          </label>
          {lesson === "brightness-contrast" && (
            <>
              <label>
                Brightness {brightness}
                <input type="range" min={-255} max={255} value={brightness} onChange={(event) => setBrightness(Number(event.currentTarget.value))} />
              </label>
              <label>
                Contrast {contrast}
                <input type="range" min={-255} max={254} value={contrast} onChange={(event) => setContrast(Number(event.currentTarget.value))} />
              </label>
            </>
          )}
          {lesson === "box-blur" && (
            <label>
              Radius {radius}
              <input type="range" min={1} max={8} value={radius} onChange={(event) => setRadius(Number(event.currentTarget.value))} />
            </label>
          )}
        </div>
        <div className="button-row">
          <button disabled={busy} onClick={() => void run("javascript")}>
            Run JavaScript
          </button>
          <button className="primary" disabled={busy} onClick={() => void run("wasm")}>
            Run Rust / Wasm
          </button>
        </div>
        <p role="status" aria-live="polite" className="status">
          {status}
        </p>
      </section>

      <section className="image-grid" aria-label="Image comparison">
        <figure className="panel image-panel">
          <figcaption>Input</figcaption>
          <canvas ref={inputCanvas} />
        </figure>
        <figure className="panel image-panel">
          <figcaption>Output ({LESSONS.find((item) => item.kind === lesson)?.label})</figcaption>
          <canvas ref={outputCanvas} />
        </figure>
      </section>

      <section className="lower-grid">
        <div className="panel">
          <h2>Measurements</h2>
          <p className="muted">
            Compute time excludes worker startup; round-trip includes worker messaging and
            buffer transfer. First Wasm use also reports initialization time.
          </p>
          <div className="measurement-grid">
            <MeasurementCard label="JavaScript" value={measurements.javascript} />
            <MeasurementCard label="Rust / Wasm" value={measurements.wasm} />
          </div>
          <p className="note">
            These are local measurements, not a universal speed guarantee. Compare the
            same image and build on your target device.
          </p>
        </div>

        <div className="panel">
          <h2>Luma histogram of the output</h2>
          <p className="muted">Number of pixels at each 8-bit gray value, from 0 to 255.</p>
          <div className="histogram" role="img" aria-label="Pixel count histogram">
            {histogram ? (
              [...histogram].map((count, index) => (
                <span
                  key={index}
                  title={`${index}: ${count} pixels`}
                  style={{ height: `${(count / maxBin) * 100}%` }}
                />
              ))
            ) : (
              <p className="muted">Run either implementation to calculate the histogram.</p>
            )}
          </div>
        </div>
      </section>
      <footer>
        <span>Local-only image processing · no upload</span>
        <span>JS baseline and Wasm share the same integer luma formula</span>
      </footer>
    </main>
  );
}

function MeasurementCard({
  label,
  value,
}: {
  label: string;
  value?: Measurement;
}) {
  return (
    <div className="metric-card">
      <h3>{label}</h3>
      {value ? (
        <dl>
          <div>
            <dt>Kernel</dt>
            <dd>{value.computeMs.toFixed(2)} ms</dd>
          </div>
          <div>
            <dt>Round-trip</dt>
            <dd>{value.roundTripMs.toFixed(2)} ms</dd>
          </div>
          {value.wasmInitMs > 0 && (
            <div>
              <dt>First init</dt>
              <dd>{value.wasmInitMs.toFixed(2)} ms</dd>
            </div>
          )}
        </dl>
      ) : (
        <p className="muted">Not measured yet</p>
      )}
    </div>
  );
}
