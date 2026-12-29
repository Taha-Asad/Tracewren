import type { ReactNode } from "react";
import { Doc, Key, Lock, Node, Person, Result, Ring, Screen, Sealed } from "./parts";
import "./figures.css";

const cells = (x: number, y: number) => Array.from({ length: 6 }, (_, i) => <rect key={i} x={x + i * 13} y={y} width="10" height="16" rx="3" className={i < 4 ? "fig-navy" : "fig-ring"} />);

function phone(result?: ReactNode) {
  return (
    <>
      <path className="fig-trace" d="M150 100H214" /><Ring x={222} y={100} />
      <rect x="56" y="22" width="94" height="156" rx="12" className="fig-card" /><path className="fig-line" d="M94 33h18" />
      <path className="fig-text" d="M70 62h42" />{cells(65, 88)}<path className="fig-text" d="M70 126h64M70 142h40" />
      <Lock x={246} y={80} />{result}
    </>
  );
}

const record = (result: ReactNode) => (
  <>
    <Screen x={28} y={36} w={176} h={124} />
    <path className="fig-text" d="M44 76h40M44 96h128M44 116h96" /><rect x="40" y="130" width="152" height="18" rx="4" className="fig-fill" /><path className="fig-trace" d="M50 139h22M82 139h64" />
    <path className="fig-trace" d="M204 139H262V104" /><Ring x={262} y={92} r={8} />{result}
  </>
);

const recovery = (result?: ReactNode) => (
  <>
    <path className="fig-card" d="M60 84h200v80a8 8 0 0 1 -8 8H68a8 8 0 0 1 -8 -8zM48 60h224v24H48z" />
    <path className="fig-line" d="M142 100h36" /><Key x={126} y={122} /><path className="fig-trace" d="M160 60V34" /><Ring x={160} y={26} />{result}
  </>
);

const seal = (open?: boolean) => (
  <>
    <Doc x={26} y={52} /><path className="fig-trace" d="M102 100h28M190 100h28" /><Lock x={145} y={78} open={open} /><Sealed x={218} y={52} />
  </>
);

const store = (full: boolean) => (
  <>
    {[0, 1, 2].map((i) => <g key={i}><rect x="80" y={36 + i * 46} width="160" height="36" rx="7" className="fig-card" /><rect x="90" y={49 + i * 46} width={full ? 118 : [28, 46, 74][i]} height="10" rx="3" className="fig-navy" /><path className="fig-line" d={`M224 ${54 + i * 46}h.1`} /></g>)}
    {full && <Result x={240} y={36} tone="wait" />}
  </>
);

const FIGURES = {
  /** An empty list: the trace arrives, nothing is on it yet. */
  queue: <><path className="fig-trace" d="M20 100H64" /><Ring x={71} y={100} />{[0, 1, 2].map((i) => <g key={i}><rect x="94" y={34 + i * 46} width="196" height="38" rx="7" className={i === 1 ? "fig-card" : "fig-ghost"} />{i === 1 && <path className="fig-text" d="M112 99h76M222 99h42" />}</g>)}</>,
  empty: <><Doc x={122} y={44} w={82} h={108} ghost /><path className="fig-trace" d="M30 98H98" /><Ring x={106} y={98} /><path className="fig-dash" d="M218 98h72" /></>,
  offline: <><Screen x={24} y={54} w={104} h={84} /><path className="fig-trace" d="M128 98h22" /><path className="fig-dash" d="M186 98h24" /><rect x="210" y="54" width="84" height="84" rx="7" className="fig-card" /><path className="fig-line" d="M210 82h84M210 110h84M224 68h.1M224 96h.1M224 124h.1" /><Result x={168} y={98} tone="bad" /></>,
  lost: <><path className="fig-trace" d="M18 130H96C122 130 118 72 146 72H164" /><Ring x={172} y={72} /><path className="fig-dash" d="M192 72H226C250 72 246 130 272 130H304" /><Node x={56} y={130} /><Node x={96} y={130} /></>,
  access: <><Person x={52} y={92} /><path className="fig-dash" d="M84 98h40" /><Screen x={136} y={42} w={156} h={116} /><Lock x={199} y={84} /></>,
  authenticator: phone(),
  authenticatorWrong: phone(<Result x={276} y={82} tone="bad" />),
  mail: <><path className="fig-card" d="M76 58h136a7 7 0 0 1 7 7v78a7 7 0 0 1 -7 7H76a7 7 0 0 1 -7 -7V65a7 7 0 0 1 7 -7z" /><path className="fig-line" d="M71 62l73 50l73 -50" /><path className="fig-trace" d="M219 104h42" /><Ring x={268} y={104} /></>,
  write: <><Doc x={70} y={36} w={108} h={132} lines={6} /><path className="fig-trace" d="M178 102h52" /><path className="fig-card" d="M232 118l6 -20l34 -34l14 14l-34 34z" /><path className="fig-line" d="M264 72l14 14" /></>,
  commit: <><path className="fig-trace" d="M22 124H270" /><path className="fig-line" d="M92 124C112 124 104 74 132 74H172C200 74 190 124 212 124" /><Node x={56} y={124} /><Node x={92} y={124} /><Ring x={152} y={74} /><Node x={212} y={124} /><Result x={282} y={124} tone="good" /></>,
  commitMissing: <><path className="fig-trace" d="M22 100H142" /><path className="fig-dash" d="M172 100H298" /><Node x={62} y={100} /><Node x={106} y={100} /><circle cx="157" cy="100" r="10" className="fig-ghost" /></>,
  domain: record(<Result x={262} y={66} tone="good" />),
  domainWaiting: record(<Result x={262} y={66} tone="wait" />),
  expired: <><circle cx="160" cy="98" r="56" className="fig-card" /><path className="fig-trace" d="M160 62v36l24 16" /><path className="fig-line" d="M160 48v6M160 142v6M110 98h6M204 98h6" /><path className="fig-dash" d="M30 98h62M228 98h62" /></>,
  /** One sealed report, opened by several people with a key each. */
  keys: <><path className="fig-trace" d="M118 100H168M168 48V152M168 48H196M168 100H196M168 152H196" /><Sealed x={42} y={52} />{[48, 100, 152].map((y) => <Key key={y} x={190} y={y - 9} />)}{[48, 100, 152].map((y) => <Ring key={y} x={274} y={y} />)}</>,
  recovery: recovery(),
  recoveryWrong: recovery(<Result x={262} y={60} tone="bad" />),
  seal: seal(),
  unseal: <><Sealed x={26} y={52} /><path className="fig-trace" d="M102 100h28M190 100h28" /><Lock x={145} y={78} open /><Doc x={218} y={52} /></>,
  sent: <>{seal()}<Result x={290} y={52} tone="good" /></>,
  retestFailed: <><path className="fig-trace" d="M28 84H232" /><path className="fig-badline" d="M244 98V118a16 16 0 0 1 -16 16H140a16 16 0 0 1 -16 -16V102M118 108l6 -7l6 7" /><Node x={52} y={84} /><Node x={124} y={84} /><Node x={184} y={84} /><Result x={244} y={84} tone="bad" /></>,
  verified: <><path className="fig-trace" d="M28 100H240" /><Node x={52} y={100} /><Node x={104} y={100} /><Node x={156} y={100} /><Node x={204} y={100} /><circle cx="256" cy="100" r="22" className="fig-ring" /><Result x={256} y={100} tone="good" /></>,
  storageOk: store(false),
  storageFull: store(true),
} satisfies Record<string, ReactNode>;

export type FigureName = keyof typeof FIGURES;

/** A small process diagram. Decorative by default: the words beside it say the same thing. */
export function Figure({ name, width = 280, label }: { name: FigureName; width?: number; label?: string }) {
  return (
    <svg className="fig" viewBox="0 0 320 200" width={width} height={Math.round(width * 0.625)} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} focusable="false">
      {FIGURES[name]}
    </svg>
  );
}
