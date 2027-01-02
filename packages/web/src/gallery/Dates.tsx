import { useState, type ReactNode } from "react";
import { Calendar, Card, DayField, DaySpan, spanChange, DayTime, FormGroup, FormRow, Inline, Stack, Text, TimeField, TimeWheels } from "@reemoat/ui";

export const title = "Dates";

const TODAY = "2026-12-27";

function Shown({ name, children }: { name: string; children: ReactNode }): ReactNode {
  return (
    <Stack gap="xs">
      <Text role="caption" tone="faint">{name}</Text>
      <Card>{children}</Card>
    </Stack>
  );
}

export default function Dates(): ReactNode {
  const [one, setOne] = useState<string | null>("2026-12-27");
  const [other, setOther] = useState<string | null>("2026-12-09");
  const [none, setNone] = useState<string | null>(null);
  const [marked, setMarked] = useState<string | null>("2026-12-14");
  const [time, setTime] = useState("09:30");
  const [moment, setMoment] = useState("2026-12-28T09:30");
  const [span, setSpan] = useState<{ start: string | null; due: string | null }>({ start: "2026-12-08", due: "2026-12-17" });
  const [capsule, setCapsule] = useState<string | null>("2026-12-28");
    return (
    <Stack gap="xl">
      <Inline gap="l" wrap align="start">
        <Shown name="Today chosen"><Calendar value={one} today={TODAY} onPick={setOne} /></Shown>
        <Shown name="Another day chosen"><Calendar value={other} today={TODAY} onPick={setOther} /></Shown>
        <Shown name="None"><Calendar value={none} today={TODAY} onPick={setNone} /></Shown>
        <Shown name="With marks"><Calendar value={marked} today={TODAY} onPick={setMarked} marks={new Set(["2026-12-03", "2026-12-14", "2026-12-27", "2026-12-30"])} /></Shown>
        <Shown name="DaySpan: a start and a due in one window">
          <DaySpan start={span.start} due={span.due} today={TODAY} onPick={(side, day) => setSpan((now) => ({ ...now, ...spanChange(now, side, day) }))} />
        </Shown>
      </Inline>
      <Inline gap="l" wrap align="start">
        <Shown name="Time wheels (value 09:30, a value between steps is kept)"><TimeWheels label="Time" value={time} onChange={setTime} /></Shown>
        <Shown name="DayTime and the day and time capsules, as the rows of a form">
          <FormGroup>
            <FormRow label="Starts"><DayTime label="Starts" value={moment} onChange={setMoment} /></FormRow>
            <FormRow label="Day"><DayField look="capsule" label="Due" value={capsule} onChange={setCapsule} /></FormRow>
            <FormRow label="Day, empty"><DayField look="capsule" label="From" placeholder="From" value={null} onChange={() => {}} /></FormRow>
            <FormRow label="Day, late"><DayField look="capsule" tone="late" label="Due" value="2026-12-20" onChange={() => {}} /></FormRow>
            <FormRow label="Time"><TimeField label="At" value={time} onChange={setTime} /></FormRow>
          </FormGroup>
        </Shown>
      </Inline>
    </Stack>
  );
}
