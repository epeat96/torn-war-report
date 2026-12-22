import React, { Component, lazy, Suspense, useId, useState } from "react";
import type {
  MemberAttackMetrics,
  MemberReviveMetrics,
  ReportMeta,
} from "./types";
import type { ScoringConfig } from "../../lib/warConfig";
import type { WarArmoryXanaxAudit } from "../../lib/war-armory-audit";

export interface ReportChartsProps {
  members: MemberAttackMetrics[];
  meta: ReportMeta;
  revives?: MemberReviveMetrics[];
  scoringConfig?: ScoringConfig;
  defaultVisible?: boolean;
  armoryTrackingEnabled?: boolean;
  armoryXanaxAudit?: WarArmoryXanaxAudit | null;
  armoryXanaxLoading?: boolean;
  armoryXanaxError?: unknown;
  armoryXanaxFromCache?: boolean;
  xanaxLookbackHours?: number;
  onChangeLookbackHours?: (hours: number) => void;
  onLoadWarArmoryXanax?: () => void;
  onEnableArmoryTracking?: () => void;
  armoryPageHref?: string;
}

const WarChartsSuite = lazy(() =>
  import("./WarChartsSuite").then((module) => ({
    default: module.WarChartsSuite,
  })),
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
  revives = [],
  scoringConfig,
  defaultVisible = true,
  armoryTrackingEnabled,
  armoryXanaxAudit,
  armoryXanaxLoading,
  armoryXanaxError,
  armoryXanaxFromCache,
  xanaxLookbackHours,
  onChangeLookbackHours,
  onLoadWarArmoryXanax,
  onEnableArmoryTracking,
  armoryPageHref,
}: ReportChartsProps) {
  const [visible, setVisible] = useState(defaultVisible);
  const id = useId();
  return (
    <section className="space-y-4" aria-label="Report charts">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-base-content/80">
          All war, outside, loss, assist, revive, respect, and Fair Fight charts ranked from most useful at the top. Each chart includes a plain data table below it.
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
              <WarChartsSuite
                members={members}
                meta={meta}
                revives={revives}
                scoringConfig={scoringConfig}
                sectionPrefix={id}
                armoryTrackingEnabled={armoryTrackingEnabled}
                armoryXanaxAudit={armoryXanaxAudit}
                armoryXanaxLoading={armoryXanaxLoading}
                armoryXanaxError={armoryXanaxError}
                armoryXanaxFromCache={armoryXanaxFromCache}
                xanaxLookbackHours={xanaxLookbackHours}
                onChangeLookbackHours={onChangeLookbackHours}
                onLoadWarArmoryXanax={onLoadWarArmoryXanax}
                onEnableArmoryTracking={onEnableArmoryTracking}
                armoryPageHref={armoryPageHref}
              />
            </Suspense>
          </ChartBoundary>
        )}
      </div>
    </section>
  );
}
