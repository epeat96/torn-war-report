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
  defaultVisible = true,
}: {
  members: MemberAttackMetrics[];
  meta: ReportMeta;
  defaultVisible?: boolean;
}) {
  const [visible, setVisible] = useState(defaultVisible);
  const id = useId();
  return (
    <section className="space-y-4" aria-label="Report charts">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-base-content/80">
          See member scores and hits taken in charts. Each chart also includes a plain data table below it.
        </p>
        <button
          type="button"
          className="btn btn-outline btn-xs min-h-9 h-auto whitespace-normal max-w-full min-w-0"
          aria-expanded={visible}
          aria-controls={id}
          onClick={() => setVisible((value) => !value)}
        >
          {visible ? "Hide charts" : "Show charts"}
        </button>
      </div>
      <div id={id} className="space-y-5">
        {visible && (
          <ChartBoundary>
            <Suspense
              fallback={
                <p role="status" className="news-clipping text-sm text-base-content/75">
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
