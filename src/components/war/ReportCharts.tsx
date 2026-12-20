import React, { Component, lazy, Suspense, useId, useState } from "react";
import type { MemberAttackMetrics, ReportMeta } from "./types";
const DeviationChart = lazy(() =>
  import("./DeviationChart").then((module) => ({
    default: module.DeviationChart,
  })),
);
const LossesChart = lazy(() =>
  import("./LossesChart").then((module) => ({ default: module.LossesChart })),
);
class ChartBoundary extends Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <p role="status">
        Could not load charts. Use the tables below.
      </p>
    ) : (
      this.props.children
    );
  }
}
export function ReportCharts({
  members,
  meta,
}: {
  members: MemberAttackMetrics[];
  meta: ReportMeta;
}) {
  const [visible, setVisible] = useState(false);
  const id = useId();
  return (
    <section className="space-y-3" aria-label="Report charts">
      <p>
        See scores and hits taken in charts or tables.
      </p>
      <button
        className="btn min-h-11 h-auto whitespace-normal max-w-full min-w-0"
        aria-expanded={visible}
        aria-controls={id}
        onClick={() => setVisible((value) => !value)}
      >
        {visible ? "Hide charts" : "Show charts"}
      </button>
      <div id={id}>
        {visible && (
          <ChartBoundary>
            <Suspense
              fallback={
                <p role="status">
                  Loading charts… You can still use the tables.
                </p>
              }
            >
              <DeviationChart members={members} meta={meta} />
              <LossesChart members={members} />
            </Suspense>
          </ChartBoundary>
        )}
      </div>
    </section>
  );
}
