import * as React from "react";
import type { FixtureInstance, SymbolType } from "@/lib/editor/types";

/**
 * Draws a single fixture symbol in plan units.
 *
 * Symbols are drawn around (0, 0) and positioned by the caller's `transform`,
 * so they scale naturally with zoom and never depend on screen pixels.
 */

export interface FixtureSymbolProps {
  fixture: FixtureInstance;
  selected: boolean;
}

const SYMBOL_SIZE = 22;

export function SymbolShape({
  fixture,
}: {
  fixture: { symbol: SymbolType; color: string; rotation?: number; scale?: number };
}) {
  const color = fixture.color;
  switch (fixture.symbol) {
    case "trimless":
      return (
        <g data-symbol="trimless">
          {/* Flush outer plaster-in ring */}
          <circle
            r={9.5}
            fill="white"
            stroke={color}
            strokeWidth={1.5}
            strokeDasharray="2.5 2"
          />
          {/* Inner aperture */}
          <circle r={5.5} fill="none" stroke={color} strokeWidth={2} />
          {/* Center emitter */}
          <circle r={2} fill={color} />
        </g>
      );
    case "cob":
    case "spot":
      return (
        <g data-symbol="cob">
          {/* Outer spotlight housing */}
          <circle r={9.5} fill="white" stroke={color} strokeWidth={2} />
          {/* Concentric reflector ring */}
          <circle
            r={6.5}
            fill="none"
            stroke={color}
            strokeWidth={1}
            strokeDasharray="2 1.5"
          />
          {/* Solid central COB emitter */}
          <circle r={3.8} fill={color} />
        </g>
      );
    case "square_cob":
      return (
        <g data-symbol="square_cob">
          {/* Square outer housing with rounded corners */}
          <rect
            x={-9}
            y={-9}
            width={18}
            height={18}
            rx={2}
            fill="white"
            stroke={color}
            strokeWidth={2}
          />
          {/* Concentric reflector ring */}
          <circle
            r={5.5}
            fill="none"
            stroke={color}
            strokeWidth={1}
            strokeDasharray="2 1.5"
          />
          {/* Central COB emitter */}
          <circle r={3.2} fill={color} />
        </g>
      );
    case "rectangle_cob":
      return (
        <g data-symbol="rectangle_cob">
          {/* Rectangular outer housing with rounded corners */}
          <rect
            x={-14}
            y={-8}
            width={28}
            height={16}
            rx={2}
            fill="white"
            stroke={color}
            strokeWidth={2}
          />
          {/* Dual optical chambers and emitters */}
          <circle cx={-6} cy={0} r={4.5} fill="none" stroke={color} strokeWidth={1} />
          <circle cx={-6} cy={0} r={2.5} fill={color} />
          <circle cx={6} cy={0} r={4.5} fill="none" stroke={color} strokeWidth={1} />
          <circle cx={6} cy={0} r={2.5} fill={color} />
        </g>
      );
    case "surface":
    case "emergency":
      return (
        <g data-symbol="surface">
          {/* Square surface housing */}
          <rect
            x={-9}
            y={-9}
            width={18}
            height={18}
            rx={2}
            fill="white"
            stroke={color}
            strokeWidth={2}
          />
          {/* Inscribed optical chamber */}
          <circle r={5.5} fill="none" stroke={color} strokeWidth={1.5} />
          <circle r={2.5} fill={color} />
        </g>
      );
    case "magnetic_track":
      return (
        <g data-symbol="magnetic_track">
          {/* Parallel continuous track rails */}
          <line
            x1={-15}
            y1={-6}
            x2={15}
            y2={-6}
            stroke={color}
            strokeWidth={2}
            strokeLinecap="round"
          />
          <line
            x1={-15}
            y1={6}
            x2={15}
            y2={6}
            stroke={color}
            strokeWidth={2}
            strokeLinecap="round"
          />
          {/* End-stop tick marks */}
          <line
            x1={-15}
            y1={-7.5}
            x2={-15}
            y2={7.5}
            stroke={color}
            strokeWidth={1.5}
            strokeLinecap="round"
          />
          <line
            x1={15}
            y1={-7.5}
            x2={15}
            y2={7.5}
            stroke={color}
            strokeWidth={1.5}
            strokeLinecap="round"
          />
          {/* Magnetic snap-in module */}
          <rect
            x={-8}
            y={-3.5}
            width={16}
            height={7}
            rx={1.5}
            fill="white"
            stroke={color}
            strokeWidth={1.5}
          />
          <rect x={-5} y={-1.5} width={10} height={3} rx={0.5} fill={color} />
        </g>
      );
    case "wall_washer":
    case "flood":
      return (
        <g data-symbol="wall_washer">
          {/* Asymmetric scoop housing */}
          <path
            d="M -9 2 A 9 9 0 0 1 9 2 Z"
            fill="white"
            stroke={color}
            strokeWidth={2}
          />
          {/* Rear mounting baffle line */}
          <line
            x1={-11}
            y1={2}
            x2={11}
            y2={2}
            stroke={color}
            strokeWidth={2.5}
            strokeLinecap="round"
          />
          {/* Asymmetric wall-throw projection rays */}
          <line
            x1={-6}
            y1={-1}
            x2={-8}
            y2={-6}
            stroke={color}
            strokeWidth={1.5}
            strokeLinecap="round"
          />
          <line
            x1={0}
            y1={-2}
            x2={0}
            y2={-7.5}
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
          />
          <line
            x1={6}
            y1={-1}
            x2={8}
            y2={-6}
            stroke={color}
            strokeWidth={1.5}
            strokeLinecap="round"
          />
          {/* Center optic dot */}
          <circle cx={0} cy={2} r={2} fill={color} />
        </g>
      );
    case "laser_blade":
    case "batten":
      return (
        <g data-symbol="laser_blade">
          {/* Linear housing */}
          <rect
            x={-16}
            y={-5.5}
            width={32}
            height={11}
            rx={2}
            fill="white"
            stroke={color}
            strokeWidth={2}
          />
          {/* 5 micro-aperture optic cells */}
          {[-11, -5.5, 0, 5.5, 11].map((cx) => (
            <rect
              key={cx}
              x={cx - 1.6}
              y={-1.6}
              width={3.2}
              height={3.2}
              rx={0.6}
              fill={color}
            />
          ))}
        </g>
      );
    case "belt_light":
      return (
        <g data-symbol="belt_light">
          {/* Outer belt strap / curved track loop */}
          <rect
            x={-15}
            y={-5}
            width={30}
            height={10}
            rx={5}
            fill="white"
            stroke={color}
            strokeWidth={1.8}
          />
          {/* Inner luminous strip / core */}
          <rect
            x={-11}
            y={-2}
            width={22}
            height={4}
            rx={2}
            fill={color}
          />
          {/* Dual buckle / clamp accents */}
          <line
            x1={-7}
            y1={-5}
            x2={-7}
            y2={5}
            stroke={color}
            strokeWidth={1.2}
          />
          <line
            x1={7}
            y1={-5}
            x2={7}
            y2={5}
            stroke={color}
            strokeWidth={1.2}
          />
        </g>
      );
    case "downlight":
    default:
      return (
        <g data-symbol="downlight">
          {/* Recessed outer downlight bezel */}
          <circle r={9} fill="white" stroke={color} strokeWidth={2} />
          {/* Center emitter */}
          <circle r={3.2} fill={color} />
          {/* 4 cardinal alignment ticks */}
          <path
            d="M 0 -9 L 0 -13 M 0 9 L 0 13 M -9 0 L -13 0 M 9 0 L 13 0"
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
          />
        </g>
      );
  }
}

export const FixtureSymbol = React.memo(function FixtureSymbol({
  fixture,
  selected,
}: FixtureSymbolProps) {
  const scale = fixture.scale ?? 1.0;
  const scaledSize = SYMBOL_SIZE * scale;
  const innerTransform = [
    fixture.rotation ? `rotate(${fixture.rotation})` : "",
    scale !== 1.0 ? `scale(${scale})` : "",
  ]
    .filter(Boolean)
    .join(" ") || undefined;

  return (
    <g
      transform={`translate(${fixture.x} ${fixture.y})`}
      data-fixture-id={fixture.id}
      className="cursor-pointer"
      aria-label={`${fixture.model} at ${fixture.x}, ${fixture.y}`}
    >
      {/* Generous invisible hit area so small symbols stay clickable. */}
      <circle
        r={Math.max(12, scaledSize / 2 + 4)}
        fill="transparent"
        stroke="none"
        pointerEvents="all"
      />
      {selected && (
        <circle
          r={scaledSize / 2 + 2}
          fill="none"
          stroke="#F59E0B"
          strokeWidth={2.5}
          strokeDasharray="4 3"
          pointerEvents="none"
        />
      )}
      <g transform={innerTransform}>
        <SymbolShape fixture={fixture} />
      </g>
      {selected && (
        <circle
          r={2}
          cx={scaledSize / 2 + 2}
          cy={scaledSize / 2 + 2}
          fill="#F59E0B"
          pointerEvents="none"
        />
      )}
      <title>{`${fixture.model} · ${fixture.wattage} W · ${fixture.cct}\n(${fixture.x}, ${fixture.y})`}</title>
      {selected && (
        <text
          y={-scaledSize / 2 - 8}
          textAnchor="middle"
          className="fill-amber-600 text-[9px] font-semibold"
          pointerEvents="none"
        >
          {fixture.model}
        </text>
      )}
    </g>
  );
});
