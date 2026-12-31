import { useEffect, useRef } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";

interface UPlotChartProps {
  options: uPlot.Options;
  data: uPlot.AlignedData;
  label: string;
}

/**
 * uPlot draws columnar typed arrays directly to canvas, which is why it stays fast with
 * hundreds of thousands of points. Options changes recreate the plot; data changes reuse it.
 */
export function UPlotChart({ options, data, label }: UPlotChartProps) {
  const container = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot>();
  const latestData = useRef(data);
  latestData.current = data;

  useEffect(() => {
    const element = container.current;
    if (!element) {
      return;
    }
    const instance = new uPlot({ ...options, width: element.clientWidth || options.width }, latestData.current, element);
    plot.current = instance;
    const observer = new ResizeObserver(() => instance.setSize({ width: element.clientWidth, height: options.height }));
    observer.observe(element);
    return () => {
      observer.disconnect();
      instance.destroy();
      plot.current = undefined;
    };
  }, [options]);

  useEffect(() => {
    plot.current?.setData(data);
  }, [data]);

  return <div ref={container} role="img" aria-label={label} />;
}
