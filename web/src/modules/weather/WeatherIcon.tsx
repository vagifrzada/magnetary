import type { WeatherKind } from '@magnetary/shared';
import type { ReactNode } from 'react';

const CLOUD = 'M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z';

function Sun() {
  return (
    <g>
      <circle cx={12} cy={12} r={5} className="fill-butter-deep" />
      <g className="stroke-butter-deep" strokeWidth={2} strokeLinecap="round">
        <path d="M12 1v2M12 21v2M1 12h2M21 12h2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
      </g>
    </g>
  );
}

function Moon() {
  return <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" className="fill-lilac-deep" />;
}

function Cloud({ transform }: { transform?: string }) {
  return (
    <path
      d={CLOUD}
      transform={transform}
      strokeWidth={1.6}
      strokeLinejoin="round"
      className="fill-track stroke-slate"
    />
  );
}

/** The cloud drawn smaller and lifted, to leave room for what falls from it. */
const HIGH_CLOUD = 'translate(2.4 0) scale(.8)';

function drawing(kind: WeatherKind, isDay: boolean): ReactNode {
  switch (kind) {
    case 'clear':
      return isDay ? <Sun /> : <Moon />;
    case 'partly-cloudy':
      return (
        <>
          <g transform="translate(1 1) scale(.6)">{isDay ? <Sun /> : <Moon />}</g>
          <Cloud transform="translate(8.2 9.5) scale(.65)" />
        </>
      );
    case 'cloudy':
      return <Cloud />;
    case 'fog':
      return (
        <>
          <Cloud transform="translate(2.4 -0.5) scale(.8)" />
          <path d="M5 18h14M8 21h8" className="stroke-slate" strokeWidth={1.6} strokeLinecap="round" />
        </>
      );
    case 'drizzle':
      return (
        <>
          <Cloud transform={HIGH_CLOUD} />
          <g className="fill-teal">
            <circle cx={8} cy={19} r={1} />
            <circle cx={12} cy={21} r={1} />
            <circle cx={16} cy={19} r={1} />
          </g>
        </>
      );
    case 'rain':
      return (
        <>
          <Cloud transform={HIGH_CLOUD} />
          <path
            d="M8 17.5l-1 3.5M12 17.5l-1 3.5M16 17.5l-1 3.5"
            className="stroke-teal"
            strokeWidth={1.8}
            strokeLinecap="round"
          />
        </>
      );
    case 'snow':
      return (
        <>
          <Cloud transform={HIGH_CLOUD} />
          <g className="fill-lilac-deep">
            <circle cx={8} cy={18.5} r={1.3} />
            <circle cx={12} cy={21} r={1.3} />
            <circle cx={16} cy={18.5} r={1.3} />
          </g>
        </>
      );
    case 'thunder':
      return (
        <>
          <Cloud transform={HIGH_CLOUD} />
          <path d="M13 14l-4 5.5h3L11 23l4.5-6h-3z" strokeLinejoin="round" className="fill-butter-deep" />
        </>
      );
  }
}

/** A weather picture drawn from theme tokens, 24 units square; the night variants are the moon in the sun's place. */
export function WeatherIcon({ kind, isDay, className }: { kind: WeatherKind; isDay: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      {drawing(kind, isDay)}
    </svg>
  );
}
