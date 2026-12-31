import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // Module workers let the analytics worker use ES imports (kernels, generated Wasm glue).
  worker: { format: "es" },
  build: {
    target: "es2022",
    rollupOptions: {
      output: {
        // Keep heavy chart/grid libraries in their own cacheable chunks.
        manualChunks: {
          echarts: ["echarts"],
          grid: ["ag-grid-community", "ag-grid-react"],
          charts: ["recharts", "uplot"],
          table: ["@tanstack/react-table", "@tanstack/react-virtual"],
        },
      },
    },
  },
});
