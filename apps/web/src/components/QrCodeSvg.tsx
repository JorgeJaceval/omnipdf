import { useMemo } from 'react';
import { generateQrMatrix } from '../lib/qr';

export interface QrCodeSvgProps {
  value: string;
  size?: number;
  label?: string;
}

export function QrCodeSvg({ value, size = 144, label }: QrCodeSvgProps) {
  const matrix = useMemo(() => generateQrMatrix(value), [value]);
  const quietZone = 4;
  const gridSize = matrix.length;
  const viewSize = gridSize + quietZone * 2;

  return (
    <svg
      role="img"
      aria-label={label ?? `Código QR para ${value}`}
      data-testid="share-qr-svg"
      width={size}
      height={size}
      viewBox={`0 0 ${viewSize} ${viewSize}`}
      shapeRendering="crispEdges"
      className="rounded-lg border border-slate-700 bg-white p-1"
    >
      <rect x={0} y={0} width={viewSize} height={viewSize} fill="#ffffff" />
      {matrix.map((row, rIdx) =>
        row.map((dark, cIdx) =>
          dark ? (
            <rect
              key={`${rIdx}-${cIdx}`}
              x={cIdx + quietZone}
              y={rIdx + quietZone}
              width={1}
              height={1}
              fill="#0f172a"
            />
          ) : null,
        ),
      )}
    </svg>
  );
}
