import type { FixtureInstance } from "@/lib/editor/types";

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

function SymbolShape({ fixture }: { fixture: FixtureInstance }) {
  const color = fixture.color;
  switch (fixture.symbol) {
    case "spot":
      return (
        <g>
          <circle r={9} fill="white" stroke={color} strokeWidth={2.5} />
          <path
            d="M -4 -4 L 4 4 M 4 -4 L -4 4"
            stroke={color}
            strokeWidth={2}
            strokeLinecap="round"
          />
        </g>
      );
    case "batten":
      return (
        <g>
          <rect
            x={-14}
            y={-5}
            width={28}
            height={10}
            rx={3}
            fill="white"
            stroke={color}
            strokeWidth={2.5}
          />
          <path d="M -8 0 L 8 0" stroke={color} strokeWidth={2} strokeLinecap="round" />
        </g>
      );
    case "emergency":
      return (
        <g>
          <rect
            x={-12}
            y={-8}
            width={24}
            height={16}
            rx={2}
            fill="white"
            stroke={color}
            strokeWidth={2.5}
          />
          <path
            d="M -6 0 L 6 0 M 2 -4 L 6 0 L 2 4"
            stroke={color}
            strokeWidth={2}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );
    case "flood":
      return (
        <g>
          <path
            d="M -11 -7 L 11 -7 L 7 7 L -7 7 Z"
            fill="white"
            stroke={color}
            strokeWidth={2.5}
            strokeLinejoin="round"
          />
          <path d="M -4 -7 L -4 7 M 4 -7 L 4 7" stroke={color} strokeWidth={1.5} />
        </g>
      );
    case "downlight":
    default:
      return (
        <g>
          <circle r={10} fill="white" stroke={color} strokeWidth={2.5} />
          <circle r={4} fill={color} />
          <path
            d="M 0 -10 L 0 -14 M 0 10 L 0 14 M -10 0 L -14 0 M 10 0 L 14 0"
            stroke={color}
            strokeWidth={1.5}
            strokeLinecap="round"
          />
        </g>
      );
  }
}

export function FixtureSymbol({ fixture, selected }: FixtureSymbolProps) {
  return (
    <g
      transform={`translate(${fixture.x} ${fixture.y})`}
      data-fixture-id={fixture.id}
      className="cursor-pointer"
      aria-label={`${fixture.model} at ${fixture.x}, ${fixture.y}`}
    >
      {/* Generous invisible hit area so small symbols stay clickable. */}
      <circle
        r={SYMBOL_SIZE / 2 + 4}
        fill="transparent"
        stroke="none"
        pointerEvents="all"
      />
      {selected && (
        <circle
          r={SYMBOL_SIZE / 2 + 2}
          fill="none"
          stroke="#F59E0B"
          strokeWidth={2.5}
          strokeDasharray="4 3"
          pointerEvents="none"
        />
      )}
      <SymbolShape fixture={fixture} />
      {selected && (
        <circle
          r={2}
          cx={SYMBOL_SIZE / 2 + 2}
          cy={SYMBOL_SIZE / 2 + 2}
          fill="#F59E0B"
          pointerEvents="none"
        />
      )}
      <title>{`${fixture.model} · ${fixture.wattage} W · ${fixture.cct}\n(${fixture.x}, ${fixture.y})`}</title>
      {selected && (
        <text
          y={-SYMBOL_SIZE / 2 - 8}
          textAnchor="middle"
          className="fill-amber-600 text-[9px] font-semibold"
          pointerEvents="none"
        >
          {fixture.model}
        </text>
      )}
    </g>
  );
}
