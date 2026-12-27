'use client';

import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '~/components/ui/chart';

export type DailyPoint = { date: string; started: number; completed: number; label: string };

export default function SimpleGameDailyAreaChart({ daily }: { daily: DailyPoint[] }) {
  return (
    <ChartContainer
      className="h-64 w-full"
      config={{
        started: { label: 'Started', color: 'hsl(var(--chart-1))' },
        completed: { label: 'Completed', color: 'hsl(var(--chart-2))' }
      }}
    >
      <AreaChart data={daily}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} />
        <YAxis tickLine={false} axisLine={false} allowDecimals={false} />
        <ChartTooltip content={<ChartTooltipContent />} />
        <Area
          type="monotone"
          dataKey="started"
          stroke="var(--color-started)"
          fill="var(--color-started)"
          fillOpacity={0.18}
        />
        <Area
          type="monotone"
          dataKey="completed"
          stroke="var(--color-completed)"
          fill="var(--color-completed)"
          fillOpacity={0.28}
        />
      </AreaChart>
    </ChartContainer>
  );
}
