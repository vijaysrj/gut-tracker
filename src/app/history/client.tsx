"use client";

import dynamic from "next/dynamic";

// Dates depend on the viewer's clock and time zone, so render only in the browser.
const History = dynamic(() => import("./history"), {
  ssr: false,
  loading: () => <p className="p-8 text-center text-sm text-muted">Loading…</p>,
});

export default History;
