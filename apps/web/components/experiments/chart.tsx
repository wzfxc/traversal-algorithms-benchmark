'use client';

/**
 * One chart with its export buttons. Loaded only in the browser (`next/dynamic`): ECharts
 * measures the document. Exports are drawn anew in the light theme, for the printed thesis.
 */
import { uk } from '@pathfinding/shared';
import * as echarts from 'echarts';
import ReactECharts from 'echarts-for-react';
import { useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';
import { THEMES, type ChartTheme } from '@/lib/experiment-charts';

const EXPORT = { width: 900, height: 520 };
const DARK = '(prefers-color-scheme: dark)';

function useTheme(): ChartTheme {
  const dark = useSyncExternalStore(
    (changed) => {
      const media = window.matchMedia(DARK);
      media.addEventListener('change', changed);
      return () => media.removeEventListener('change', changed);
    },
    () => window.matchMedia(DARK).matches,
  );
  return THEMES[dark ? 'dark' : 'light'];
}

function download(href: string, name: string): void {
  const link = document.createElement('a');
  link.href = href;
  link.download = name;
  link.click();
}

function exportSvg(option: echarts.EChartsOption, name: string): void {
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, ...EXPORT });
  chart.setOption({ ...option, backgroundColor: THEMES.light.surface });
  const url = URL.createObjectURL(new Blob([chart.renderToSVGString()], { type: 'image/svg+xml' }));
  chart.dispose();
  download(url, `${name}.svg`);
  URL.revokeObjectURL(url);
}

function exportPng(option: echarts.EChartsOption, name: string): void {
  const chart = echarts.init(document.createElement('div'), null, EXPORT);
  chart.setOption({ ...option, backgroundColor: THEMES.light.surface });
  // Large series are drawn over several frames unless flushed.
  chart.getZr().flush();
  download(chart.getDataURL({ type: 'png', pixelRatio: 2 }), `${name}.png`);
  chart.dispose();
}

export interface ChartProps {
  title: string;
  /** File name of an export. */
  name: string;
  build: (theme: ChartTheme) => echarts.EChartsOption;
  height?: number;
  note?: string;
  onClick?: (data: unknown) => void;
}

export default function Chart({ title, name, build, height = 360, note, onClick }: ChartProps) {
  const theme = useTheme();
  const forExport = () => ({
    ...build(THEMES.light),
    // The page names the chart outside the canvas; a file must name itself.
    title: { text: title, left: 'center', bottom: 0, textStyle: { fontSize: 13 } },
  });
  const roomForTitle = (option: echarts.EChartsOption) => ({
    ...option,
    // Below whatever the axis labels need.
    grid: {
      ...(option.grid as object),
      bottom: ((option.grid as { bottom?: number })?.bottom ?? 48) + 28,
    },
  });

  return (
    <figure className="min-w-0 space-y-1 rounded-md border p-3">
      <figcaption className="flex items-center gap-2">
        <h3 className="mr-auto text-sm font-medium">{title}</h3>
        <Button
          variant="outline"
          size="sm"
          onClick={() => exportPng(roomForTitle(forExport()), name)}
        >
          PNG
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => exportSvg(roomForTitle(forExport()), name)}
        >
          SVG
        </Button>
      </figcaption>
      <ReactECharts
        option={build(theme)}
        notMerge
        style={{ height }}
        onEvents={onClick && { click: (event: { data: unknown }) => onClick(event.data) }}
        aria-label={`${uk.experiments.chart}: ${title}`}
      />
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </figure>
  );
}
