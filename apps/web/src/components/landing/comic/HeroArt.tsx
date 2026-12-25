import { At, Beetle, Clock, Commits, Drum, Frame, Jar, Key, Line, Padlock, Roll, Sheets, Sights, Tiles } from "./ink";

/** The two halves of the opening drawing. Each runs under the window in the middle. */
export function ArtLeft() {
  return (
    <svg viewBox="0 0 620 860" preserveAspectRatio="xMaxYMid slice" aria-hidden="true" focusable="false">
      <At x={-10} y={470} dim><Drum w={230} h={240} /></At><At x={90} y={150} dim><Sights r={78} /></At><At x={30} y={800} dim><Frame w={250} h={160} /></At><At x={250} y={16} dim><Commits /></At>
      <At x={500} y={86}><Tiles rows={[1, 2, 4, 3, 5]} left at={0.1} /></At>
      <Line solid at={0.05} d="M500 70H590V250H500Z" /><Line at={0.15} d="M500 70L526 36H616V250M590 70L616 36M500 150H590" />
      <At x={214} y={330} r={-14}><Key at={0.15} /></At>
      <At x={330} y={420}><Roll w={210} h={280} entries={5} at={0.2} /></At>
      <At x={214} y={600} s={0.9}><Drum w={170} h={180} at={0.25} /></At>
      <At x={214} y={545} s={0.62} r={-72}><Beetle at={0.35} /></At>
      <Line at={0.3} d="M560 780H440V830H300M300 822a8 8 0 1 0 .1 0M568 772a8 8 0 1 0 .1 0" />
    </svg>
  );
}

export function ArtRight() {
  return (
    <svg viewBox="0 0 620 860" preserveAspectRatio="xMinYMid slice" aria-hidden="true" focusable="false">
      <At x={520} y={60} dim><Tiles rows={[4, 2, 3]} /></At><At x={560} y={400} dim><Clock r={80} /></At><At x={470} y={740} dim><Sheets /></At>
      <At x={150} y={84}><Sheets at={0.1} /></At>
      <At x={400} y={150}><Clock r={72} at={0.15} /></At>
      <Line at={0.2} d="M130 330H330V270M330 254a8 8 0 1 0 .1 0M130 360H400V300M400 284a8 8 0 1 0 .1 0M400 330H450M458 322a8 8 0 1 0 .1 0" />
      <Line solid at={0.2} d="M60 790V740H130V690H200V640H270V790Z" />
      <At x={300} y={610} s={1.14}><Jar at={0.25}><At y={44} s={0.96} r={-22}><Beetle at={0.35} /></At></Jar></At>
      <At x={474} y={600} s={1.05}><Padlock at={0.3} /></At>
    </svg>
  );
}
