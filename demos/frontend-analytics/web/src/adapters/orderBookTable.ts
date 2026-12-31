/** TanStack Table adapters for the order-book ladder. */
import type { ColumnDef } from "@tanstack/react-table";
import { DEPTH_WIDTH, SIDE_BID } from "../kernels/ticks.ts";

export interface OrderBookRow {
  id: string;
  side: "bid" | "ask";
  price: number;
  size: number;
  cumulative: number;
  /** Cumulative size as a percentage of the deeper side, for depth bars. */
  depthPercent: number;
}

/** Converts packed `[side, price, size, cumulative]` rows; asks are reversed so the spread sits in the middle. */
export function toOrderBookRows(depth: Float64Array): OrderBookRow[] {
  if (depth.length % DEPTH_WIDTH !== 0) {
    throw new Error("Depth buffer length must be a multiple of four");
  }
  const bids: OrderBookRow[] = [];
  const asks: OrderBookRow[] = [];
  for (let offset = 0; offset < depth.length; offset += DEPTH_WIDTH) {
    const side = depth[offset] === SIDE_BID ? "bid" : "ask";
    const row: OrderBookRow = {
      id: `${side}-${depth[offset + 1].toFixed(2)}`,
      side,
      price: depth[offset + 1],
      size: depth[offset + 2],
      cumulative: depth[offset + 3],
      depthPercent: 0,
    };
    (side === "bid" ? bids : asks).push(row);
  }
  const maxCumulative = Math.max(1, ...bids.map((row) => row.cumulative), ...asks.map((row) => row.cumulative));
  const rows = [...asks.reverse(), ...bids];
  for (const row of rows) {
    row.depthPercent = (row.cumulative / maxCumulative) * 100;
  }
  return rows;
}

export function spread(rows: OrderBookRow[]): number | undefined {
  const bestAsk = rows.filter((row) => row.side === "ask").at(-1);
  const bestBid = rows.find((row) => row.side === "bid");
  return bestAsk && bestBid ? Number((bestAsk.price - bestBid.price).toFixed(10)) : undefined;
}

const integer = new Intl.NumberFormat("en-US");

// TanStack's documented pattern for heterogeneous column value types is `ColumnDef<Row, any>`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const orderBookColumns: ColumnDef<OrderBookRow, any>[] = [
  {
    accessorKey: "price",
    header: "Price",
    cell: (context) => context.getValue<number>().toFixed(2),
  },
  {
    accessorKey: "size",
    header: "Size",
    cell: (context) => integer.format(context.getValue<number>()),
  },
  {
    accessorKey: "cumulative",
    header: "Total",
    cell: (context) => integer.format(context.getValue<number>()),
  },
];
