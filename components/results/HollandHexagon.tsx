'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';

import { cn } from '@/lib/utils';

export interface HollandHexagonTrait {
  trait: string;
  percent: number | null;
}

interface HollandHexagonProps {
  traits: HollandHexagonTrait[];
  pending?: boolean;
  className?: string;
}

const AXES = [
  { name: 'Realistic', initial: 'R' },
  { name: 'Investigative', initial: 'I' },
  { name: 'Artistic', initial: 'A' },
  { name: 'Social', initial: 'S' },
  { name: 'Enterprising', initial: 'E' },
  { name: 'Conventional', initial: 'C' },
] as const;

const VIEW_SIZE = 360;
const CENTER = 180;
const PLOT_RADIUS = 98;
const LABEL_RADIUS = 134;
const START_ANGLE = -Math.PI / 2;

function pointAt(fraction: number, index: number): [number, number] {
  const angle = START_ANGLE + (index * Math.PI) / 3;
  const radius = PLOT_RADIUS * fraction;
  return [
    CENTER + Math.cos(angle) * radius,
    CENTER + Math.sin(angle) * radius,
  ];
}

function polygonPoints(fractions: number[]): string {
  return fractions
    .map((fraction, index) => {
      const [x, y] = pointAt(fraction / 100, index);
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(' ');
}

const OUTER_POINTS = polygonPoints([100, 100, 100, 100, 100, 100]);
const RING_67_POINTS = polygonPoints([67, 67, 67, 67, 67, 67]);
const RING_34_POINTS = polygonPoints([34, 34, 34, 34, 34, 34]);
const RING_END_POINTS = AXES.map((_, index) => {
  const [x, y] = pointAt(1, index);
  return { x, y };
});
const LABEL_POSITIONS = AXES.map((_, index) => {
  const [x, y] = pointAt(LABEL_RADIUS / PLOT_RADIUS, index);
  return { x, y };
});

function useMotionEnabled(): boolean {
  const [enabled, setEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setEnabled(!query.matches);
    update();
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', update);
      return () => query.removeEventListener('change', update);
    }
    // Older Safari fallback.
    query.addListener?.(update);
    return () => query.removeListener?.(update);
  }, []);

  return enabled;
}

function useMorphedValues(target: number[], motionEnabled: boolean): number[] {
  const targetKey = target.join('|');
  const [display, setDisplay] = useState<number[]>(() =>
    motionEnabled ? target.map(() => 12) : target
  );
  const displayRef = useRef(display);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    displayRef.current = display;
  }, [display]);

  useEffect(() => {
    const nextTarget = targetKey.split('|').map(Number);
    if (!motionEnabled) {
      displayRef.current = nextTarget;
      setDisplay(nextTarget);
      return;
    }

    const from = displayRef.current;
    const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const duration = 1000;

    const tick = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - start) / duration));
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = nextTarget.map((value, index) => {
        const startValue = from[index] ?? 12;
        return startValue + (value - startValue) * eased;
      });
      displayRef.current = next;
      setDisplay(next);
      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [targetKey, motionEnabled]);

  return motionEnabled ? display : target;
}

export function HollandHexagon({ traits, pending = false, className }: HollandHexagonProps) {
  const motionEnabled = useMotionEnabled();
  const gradientId = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  const targetValues = useMemo(() => {
    return AXES.map((axis) => {
      const match = (traits || []).find((item) => {
        const key = String(item?.trait || '').trim().toLowerCase();
        return key === axis.name.toLowerCase() || key === axis.initial.toLowerCase();
      });
      const percent = Number(match?.percent);
      if (!Number.isFinite(percent)) return 0;
      return Math.max(0, Math.min(100, percent));
    });
  }, [traits]);

  const topIndices = useMemo(() => {
    return targetValues
      .map((value, index) => ({ value, index }))
      .sort((a, b) => b.value - a.value || a.index - b.index)
      .slice(0, 3)
      .map((item) => item.index);
  }, [targetValues]);

  const topSet = new Set(topIndices);
  const displayValues = useMorphedValues(targetValues, motionEnabled);
  const displayPoints = polygonPoints(displayValues);
  const ariaLabel = `Holland RIASEC score shape. ${AXES.map(
    (axis, index) => `${axis.name} ${Math.round(targetValues[index] || 0)}%`
  ).join(', ')}.`;

  return (
    <div className={cn('relative w-full', className)}>
      <svg
        viewBox={`0 0 ${VIEW_SIZE} ${VIEW_SIZE}`}
        className={cn(
          'hex-svg h-auto w-full',
          motionEnabled && 'hex-animated',
          pending && 'hex-living'
        )}
        role="img"
        aria-label={ariaLabel}
      >
        <defs>
          <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#2E58A6" stopOpacity="0.26" />
            <stop offset="100%" stopColor="#032B61" stopOpacity="0.4" />
          </linearGradient>
        </defs>

        {RING_END_POINTS.map((point, index) => (
          <line
            key={`spoke-${AXES[index].name}`}
            x1={CENTER}
            y1={CENTER}
            x2={point.x}
            y2={point.y}
            className="hex-spoke"
          />
        ))}

        <polygon points={RING_34_POINTS} className="hex-grid-ring" />
        <polygon points={RING_67_POINTS} className="hex-grid-ring" />
        <polygon points={OUTER_POINTS} className="hex-outer-ring" />

        {RING_END_POINTS.map((point, index) => (
          <circle
            key={`halo-${AXES[index].name}`}
            cx={point.x}
            cy={point.y}
            r={9}
            className="hex-halo"
            style={{ animationDelay: `${index * 0.24}s` }}
          />
        ))}

        <g className="hex-score-group">
          <polygon
            points={displayPoints}
            fill={`url(#${gradientId})`}
            className="hex-shape-polygon"
          />
          {displayValues.map((value, index) => {
            const [x, y] = pointAt(value / 100, index);
            const isTop = topSet.has(index);
            return (
              <circle
                key={`vertex-${AXES[index].name}`}
                cx={x}
                cy={y}
                r={4.3}
                strokeWidth={2}
                className={isTop ? 'hex-vertex-top' : 'hex-vertex-rest'}
              />
            );
          })}
        </g>

        {AXES.map((axis, index) => {
          const position = LABEL_POSITIONS[index];
          const isTop = topSet.has(index);
          const percentage = Math.round(displayValues[index] ?? 0);
          return (
            <g key={axis.name}>
              <circle
                cx={position.x}
                cy={position.y}
                r={19}
                className={cn('hex-chip', isTop ? 'hex-chip-top' : 'hex-chip-rest')}
                style={{ animationDelay: `${index * 0.24}s` }}
              />
              <text
                x={position.x}
                y={position.y - 1}
                textAnchor="middle"
                fontSize="13"
                fontWeight="700"
                className={isTop ? 'hex-chip-letter-top' : 'hex-chip-letter-rest'}
              >
                {axis.initial}
              </text>
              <text
                x={position.x}
                y={position.y + 11}
                textAnchor="middle"
                fontSize="9.5"
                fontWeight="600"
                className={isTop ? 'hex-chip-pct-top' : 'hex-chip-pct-rest'}
              >
                {percentage}%
              </text>
            </g>
          );
        })}
      </svg>

      <style>{`
        .hex-svg { overflow: visible; }
        .hex-grid-ring { fill: none; stroke: #D7E2F1; stroke-width: 1; }
        .hex-spoke { stroke: #DCE6F3; stroke-width: 1; }
        .hex-outer-ring {
          fill: none;
          stroke: #032B61;
          stroke-width: 1.8;
          stroke-linejoin: round;
          stroke-dasharray: 620;
          stroke-dashoffset: 0;
          opacity: 0.55;
        }
        .hex-animated .hex-outer-ring { animation: hexRingDraw 1.15s ease-out both; }
        .hex-shape-polygon { stroke: #2E58A6; stroke-width: 2.4; stroke-linejoin: round; }
        .hex-svg.hex-living .hex-score-group {
          animation: hexPulse 4.2s ease-in-out infinite;
          transform-box: view-box;
          transform-origin: 180px 180px;
        }
        .hex-halo {
          fill: none;
          stroke: #C6902A;
          stroke-width: 2;
          opacity: 0;
          transform-box: fill-box;
          transform-origin: center;
          pointer-events: none;
        }
        .hex-svg.hex-living .hex-halo { animation: hexHaloWave 3.6s ease-in-out infinite; }
        .hex-chip { transition: fill 0.35s ease, stroke 0.35s ease; }
        .hex-chip-top { fill: #032B61; stroke: #032B61; stroke-width: 1.5; }
        .hex-chip-rest { fill: #FFFFFF; stroke: #C9D6E8; stroke-width: 1.5; }
        .hex-svg.hex-living .hex-chip-top { animation: hexChipTopWave 3.6s ease-in-out infinite; }
        .hex-svg.hex-living .hex-chip-rest { animation: hexChipWave 3.6s ease-in-out infinite; }
        .hex-chip-letter-top { fill: #FFFFFF; }
        .hex-chip-letter-rest { fill: #032B61; }
        .hex-chip-pct-top { fill: rgba(255, 255, 255, 0.78); }
        .hex-chip-pct-rest { fill: #6B86B4; }
        .hex-vertex-top { fill: #C6902A; stroke: #FFFFFF; }
        .hex-vertex-rest { fill: #FFFFFF; stroke: #2E58A6; }
        @keyframes hexRingDraw {
          from { stroke-dashoffset: 620; opacity: 0.2; }
          to { stroke-dashoffset: 0; opacity: 0.55; }
        }
        @keyframes hexPulse {
          0%, 100% { transform: scale(0.962); opacity: 0.86; }
          50% { transform: scale(1.022); opacity: 1; }
        }
        @keyframes hexHaloWave {
          0%, 100% { opacity: 0; transform: scale(0.55); }
          12% { opacity: 0.6; transform: scale(0.95); }
          28% { opacity: 0; transform: scale(1.55); }
        }
        @keyframes hexChipTopWave {
          0%, 100% { stroke: #032B61; }
          12% { stroke: #C6902A; }
          28% { stroke: #032B61; }
        }
        @keyframes hexChipWave {
          0%, 100% { fill: #FFFFFF; stroke: #C9D6E8; }
          12% { fill: #FCF6E8; stroke: #C6902A; }
          28% { fill: #FFFFFF; stroke: #C9D6E8; }
        }
        @media (prefers-reduced-motion: reduce) {
          .hex-svg.hex-animated .hex-outer-ring,
          .hex-svg.hex-living .hex-score-group,
          .hex-svg.hex-living .hex-halo,
          .hex-svg.hex-living .hex-chip-top,
          .hex-svg.hex-living .hex-chip-rest {
            animation: none !important;
          }
          .hex-outer-ring { stroke-dashoffset: 0 !important; opacity: 0.55 !important; }
          .hex-halo { opacity: 0 !important; }
        }
      `}</style>
    </div>
  );
}
