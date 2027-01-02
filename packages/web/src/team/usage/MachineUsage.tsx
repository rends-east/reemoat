import type { ReactNode } from "react";
import { Skeleton } from "../../ui/bits";
import { HEADING, SECTION } from "../parts";
import { Retry } from "../automation/Fields";
import { href } from "../route";
import { useAnalytics } from "./hooks";
import { buckets, coverageWords, dayIn } from "./model";
import { HoursChart, MeasureChart, numberTiles, Tiles } from "./parts";

export function MachineUsage({ machineId }: { machineId: string }): ReactNode {
  const read = useAnalytics({ days: 30, machineId });
  const data = read.data;
  return (
    <section aria-label="Usage" data-block="section" className={SECTION}>
      <h2 className={`${HEADING} mb-2`}>Usage</h2>
      <p className="mb-2 text-xs text-muted">The last 30 days. Only runs given by reemoat are counted.</p>
      {read.failed !== null && <Retry onRetry={read.retry}>{read.failed}</Retry>}
      {data === null ? (
        read.failed === null && <Skeleton rows={2} />
      ) : (
        <div className="flex flex-col gap-3">
          <Tiles tiles={numberTiles(data.totals)} />
          {data.totals.runs > 0 && (
            <>
              <p className="text-xs text-muted">{coverageWords(data.totals.reported, data.totals.runs)}.</p>
              <h3 className="text-xs font-medium">Tokens by day</h3>
              <MeasureChart name="Tokens by day" measure="tokens" buckets={buckets(data.series, data.days, dayIn(data.tz, Date.now()))} />
              <h3 className="text-xs font-medium">Runs by hour of the day</h3>
              <HoursChart hours={data.hours} />
            </>
          )}
        </div>
      )}
      <a href={href.analytics(machineId)} className="tap mt-1 inline-flex min-h-9 items-center text-xs underline underline-offset-2">Open in Analytics</a>
    </section>
  );
}
