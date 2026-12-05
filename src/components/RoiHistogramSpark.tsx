import React from 'react';
import type { RoiHistogram } from '../types/dicom';

interface RoiHistogramSparkProps {
  histogram: RoiHistogram;
  mean: number;
}

export const RoiHistogramSpark: React.FC<RoiHistogramSparkProps> = ({ histogram, mean }) => {
  const { bins, min, max } = histogram;
  const maxBin = Math.max(1, ...bins);
  const w = 180;
  const h = 32;
  const barW = w / bins.length;
  const span = Math.max(1e-4, max - min);
  const meanX = Math.max(0, Math.min(w, ((mean - min) / span) * w));

  return (
    <div className="mt-1.5 pt-1 border-t border-[#DEDAD0]/80">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-8 block bg-[#F1F0EA] rounded border border-[#DEDAD0]/70"
        aria-label="Histograma HU del ROI"
      >
        {bins.map((count, i) => {
          const bh = (count / maxBin) * (h - 4);
          return (
            <rect
              key={i}
              x={i * barW + 0.4}
              y={h - bh - 1}
              width={Math.max(0.8, barW - 0.8)}
              height={bh}
              fill="#34D399"
              opacity={0.78}
            />
          );
        })}
        <line
          x1={meanX}
          y1={0}
          x2={meanX}
          y2={h}
          stroke="#FBBF24"
          strokeWidth={1}
          strokeDasharray="2 1.5"
        />
      </svg>
      <div className="flex justify-between font-mono text-[11px] text-[#8A8C92] mt-0.5">
        <span>{Math.round(min)} HU</span>
        <span className="text-[#9A6A1E]/90">μ {mean.toFixed(0)}</span>
        <span>{Math.round(max)} HU</span>
      </div>
    </div>
  );
};
