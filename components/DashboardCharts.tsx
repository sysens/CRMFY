'use client';

import { cn } from '@/lib/utils';
import React from 'react';
import { 
  ResponsiveContainer, 
  AreaChart, 
  Area, 
  RadialBarChart, 
  RadialBar, 
  Tooltip,
} from 'recharts';

interface SourcesChartProps {
  data?: { name: string; value: number; fill: string }[];
}

interface SourcesChartLayout {
  chartCenterX: string;
  innerRadius: string;
  outerRadius: string;
  barSize: number;
  startAngle: number;
  endAngle: number;
  wrapperHeightPx: number;
  wrapperWidthPx: number;
  labelLeftPx: number;
  labelMaxWidthPx: number;
  labelFontClassName: string;
  labelGapClassName: string;
}

function getSourcesChartLayout(labelCount: number): SourcesChartLayout {
  if (labelCount >= 5) {
    return {
      chartCenterX: '18%',
      innerRadius: '26%',
      outerRadius: '54%',
      barSize: 4,
      startAngle: 84,
      endAngle: 276,
      wrapperHeightPx: Math.min(248, 126 + labelCount * 18),
      wrapperWidthPx: 300,
      labelLeftPx: 70,
      labelMaxWidthPx: 176,
      labelFontClassName: 'text-[8px] sm:text-[9px]',
      labelGapClassName: 'gap-1',
    };
  }

  if (labelCount === 4) {
    return {
      chartCenterX: '20%',
      innerRadius: '28%',
      outerRadius: '58%',
      barSize: 5,
      startAngle: 80,
      endAngle: 280,
      wrapperHeightPx: 212,
      wrapperWidthPx: 292,
      labelLeftPx: 74,
      labelMaxWidthPx: 170,
      labelFontClassName: 'text-[8px] sm:text-[9px]',
      labelGapClassName: 'gap-1.5',
    };
  }

  if (labelCount === 3) {
    return {
      chartCenterX: '24%',
      innerRadius: '30%',
      outerRadius: '62%',
      barSize: 5,
      startAngle: 70,
      endAngle: 290,
      wrapperHeightPx: 186,
      wrapperWidthPx: 284,
      labelLeftPx: 88,
      labelMaxWidthPx: 164,
      labelFontClassName: 'text-[9px] sm:text-[10px]',
      labelGapClassName: 'gap-1.5',
    };
  }

    return {
      chartCenterX: '34%',
      innerRadius: '34%',
      outerRadius: '76%',
      barSize: 6,
      startAngle: 45,
      endAngle: 315,
      wrapperHeightPx: 160,
      wrapperWidthPx: 300,
      labelLeftPx: 116,
    labelMaxWidthPx: 178,
    labelFontClassName: 'text-[9px] sm:text-[10px]',
    labelGapClassName: 'gap-1.5 sm:gap-2',
  };
}

export const SourcesChart = ({ data = [] }: SourcesChartProps) => {
    const chartData = (data || []).filter(d => d && typeof d.value === 'number');
    if (chartData.length === 0) {
      return <div className="flex h-full min-h-[160px] w-full items-center justify-center text-sm text-neutral-500 dark:text-neutral-400">Ma'lumot yo'q</div>;
    }

    const layout = getSourcesChartLayout(chartData.length)
    return (
      <div className="flex h-full w-full items-center justify-center">
        <div
          className="relative w-full overflow-visible"
          style={{
            height: `${layout.wrapperHeightPx}px`,
            maxWidth: `${layout.wrapperWidthPx}px`,
          }}
        >
          <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
              <RadialBarChart 
                cx={layout.chartCenterX}
                cy="50%" 
                innerRadius={layout.innerRadius}
                outerRadius={layout.outerRadius}
                barSize={layout.barSize}
                data={chartData}
                startAngle={layout.startAngle} 
                endAngle={layout.endAngle} 
              >
                <RadialBar
                  background={{ fill: 'var(--muted)' }}
                  dataKey="value"
                  cornerRadius={10}
                  label={false}
                />
                <Tooltip 
                   cursor={false}
                   contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                   itemStyle={{ fontSize: '12px', fontWeight: 'bold' }}
                />
              </RadialBarChart>
          </ResponsiveContainer>

          <div
            className={cn(
              'pointer-events-none absolute top-1/2 z-10 flex -translate-y-1/2 flex-col',
              layout.labelGapClassName
            )}
            style={{ left: `${layout.labelLeftPx}px` }}
          >
            {chartData.map((item, index) => (
              <div key={`${item.name}-${index}`} className="flex items-center gap-1.5">
              <div
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ background: item.fill || 'var(--primary)' }}
              />
              <span
                className={cn(
                  'whitespace-nowrap font-bold uppercase leading-tight text-neutral-500 dark:text-neutral-400',
                  layout.labelFontClassName
                )}
                style={{ maxWidth: `${layout.labelMaxWidthPx}px` }}
                title={item.name || ''}
              >
                {item.name || "Noma'lum"}
              </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
    };

interface ForecastChartProps {
  data?: { name: string; value: number }[];
}

export const ForecastChart = ({ data = [] }: ForecastChartProps) => {
  const chartData = (data || []).filter(d => d && typeof d.value === 'number');
  if (chartData.length === 0) {
    return <div className="w-full h-full min-h-[150px] flex items-center justify-center text-neutral-500 dark:text-neutral-400 text-sm">Ma'lumot yo'q</div>;
  }
  return (
    <div className="w-full h-full">
      <ResponsiveContainer width="100%" height={180} minWidth={1} minHeight={1}>
      <AreaChart
        data={chartData}
        margin={{ top: 10, right: 0, left: 0, bottom: 0 }}
      >
        <defs>
          <linearGradient id="colorValue" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#22c55e" stopOpacity={0.2}/>
            <stop offset="95%" stopColor="#22c55e" stopOpacity={0}/>
          </linearGradient>
        </defs>
          <Tooltip 
              contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
              labelStyle={{ color: 'var(--muted-foreground)' }}
          />
        <Area 
          type="monotone" 
          dataKey="value" 
          stroke="#22c55e" 
          strokeWidth={2}
          fillOpacity={1} 
          fill="url(#colorValue)" 
          activeDot={{ r: 4, strokeWidth: 0 }}
        />
      </AreaChart>
      </ResponsiveContainer>
    </div>
  );
};

interface FunnelChartProps {
  data: { 
    stageId?: string; 
    stageName: string; 
    count: number; 
    stageColor: string;
    conversionRate?: number;
    dropOffRate?: number;
  }[];
  onClickStage?: (stageId: string) => void;
}

export const FunnelChart = ({ data = [], onClickStage }: FunnelChartProps) => {
    if (!data || data.length === 0) {
      return <div className="w-full h-full flex items-center justify-center text-neutral-500 dark:text-neutral-400 text-sm">Ma'lumot yo'q</div>;
    }
    
    const counts = data.map(d => d?.count ?? 0);
    const maxCount = counts.length > 0 ? Math.max(...counts, 1) : 1;
    
    return (
      <div className="h-full max-h-[238px] w-full overflow-y-auto overflow-x-hidden pr-1 scrollbar-hide sm:max-h-[260px]">
        <div className="flex min-w-0 flex-col gap-2 py-2">
        {data.map((stage, i) => {
          const stageCount = stage?.count ?? 0;
          const width = maxCount > 0 ? (stageCount / maxCount) * 100 : 0;
          const conversionRate = stage?.conversionRate;
          const safeConversionRate = typeof conversionRate === 'number' && isFinite(conversionRate) ? Math.round(conversionRate) : null;
          
          return (
            <div key={stage?.stageId ?? i} className="flex flex-col gap-1 min-w-0">
              <div 
                className={cn(
                  `relative group `,
                  onClickStage && stage?.stageId && "cursor-pointer"
                )}
                onClick={() => stage?.stageId && onClickStage?.(stage.stageId)}
              >
                <div className="flex justify-between items-center mb-1 text-[9px] sm:text-[10px] font-bold uppercase tracking-tighter text-neutral-500 dark:text-neutral-400  transition-colors">
                  <span className={`truncate max-w-[80px] sm:max-w-[120px]`}>{stage?.stageName ?? 'Noma\'lum'}</span>
                  <span className="text-neutral-950 dark:text-neutral-50 whitespace-nowrap ml-1">{stageCount} bitim</span>
                </div>
                <div className="h-1 sm:h-2 w-full bg-secondary/30 rounded-full overflow-hidden flex justify-center group-hover:bg-secondary/50 transition-colors">
                  <div 
                    className="h-full rounded-full transition-all duration-700"
                    style={{ 
                      width: `${width}%`, 
                      backgroundColor: stage?.stageColor || 'var(--primary)',
                      opacity: 0.8 + (i * 0.05) 
                    }}
                  />
                </div>
              </div>
              {i < data.length - 1 && safeConversionRate !== null && (
                <div className="flex items-center justify-center -my-1 z-10">
                  <div className="bg-neutral-50 dark:bg-neutral-950 border border-border px-1.5 sm:px-2 py-0.5 rounded-full shadow-sm">
                    <span className="text-[8px] sm:text-[9px] font-black text-orange-500">
                      {safeConversionRate}% konversiya
                    </span>
                  </div>
                </div>
              )}
            </div>
          )
        })}
        </div>
        </div>
    );
  };
