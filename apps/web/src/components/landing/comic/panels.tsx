import type { ReactNode } from "react";
import { BRAND } from "@/lib/brand";
import { At, Beetle, Bricks, Clock, Commits, Drum, Frame, Glass, Jar, Key, Line, Roll, Sights, Sound, Tiles, Words, Wren } from "./ink";

export interface Panel { short: string; wide: boolean; title: string; text: string; low?: boolean; art: ReactNode }

/** Phones cut each drawing to the middle square, so what matters sits between the two side margins. */
export const PANELS: Panel[] = [
  {
    short: "Found", wide: true,
    title: "Somebody finds a hole.",
    text: "Late on a Friday, a stranger changes one number in your export and gets another company’s file.",
    art: (
      <>
        <At x={260} y={96} dim><Tiles rows={[2, 4, 3, 5, 4]} left /></At>
        <At x={1040} y={330} dim><Drum w={230} h={230} /></At>
        <Line dim d="M0 610H1240M60 610V560H190V610M90 560V500H160V560" />
        <At x={340} y={212}><Frame w={610} h={376}>
          <Words x={36} y={86} size={21} mono dim>POST /v2/export</Words>
          <Words x={36} y={124} size={21} mono>workspace_id</Words>
          <Line at={0.12} d="M200 98H420V136H200Z" />
          <Words x={216} y={124} size={21} mono>ws_8842</Words>
          <Line at={0.2} d="M36 176H260M36 206H220M36 236H250M36 266H180" />
          <Line at={0.25} d="M610 176L560 206L584 236L520 262L556 300L502 330L540 376" />
        </Frame></At>
        <At x={740} y={452}><Sights r={112} at={0.3} /></At>
        <At x={740} y={452} r={-58} s={1.35}><Beetle at={0.2} /></At>
        <Sound x={1190} y={215} size={170} anchor="end" r={-6} bug edge>?!</Sound>
      </>
    ),
  },
  {
    short: "Sealed", wide: false,
    title: "The lid goes on first.",
    text: "The report is encrypted in the researcher’s own browser, before anything is sent. No account needed.",
    art: (
      <>
        <At x={120} y={450} dim><Tiles rows={[1, 3, 2, 4]} /></At>
        <Line dim d="M0 610H900M720 610V470H860V610M740 500H840M740 530H810" />
        <At x={580} y={420} s={1.28}><Jar lid={40} sealed><At y={52} s={0.95} r={24}><Beetle at={0.2} /></At></Jar></At>
        <Sound x={776} y={430} size={104} anchor="end" r={90} edge>CLICK</Sound>
      </>
    ),
  },
  {
    short: "Carried", wide: false, low: true,
    title: "We carry it. We can’t open it.",
    text: `${BRAND} holds the sealed report and its deadline. The key was never ours, so the words stay closed to us too.`,
    art: (
      <>
        <At x={90} y={440} dim><Drum w={170} h={260} /></At><At x={826} y={430} dim><Drum w={170} h={300} bands={3} /></At>
        <Line dim d="M0 90H210M30 120H150M680 150H900M730 180H860" />
        <At x={598} y={240} s={0.49}><Wren /></At>
        <Line at={0.15} d="M584 238L528 326M620 238L672 326" />
        <At x={600} y={440} s={0.9}><Jar at={0.1} sealed>
          <Words x={0} y={-20} size={24} mono anchor="middle">tOaT0lu3</Words><Words x={0} y={14} size={24} mono anchor="middle">wZ0xNRWa</Words><Words x={0} y={48} size={24} mono anchor="middle">QJmPOlL6</Words><Words x={0} y={82} size={24} mono anchor="middle">ZAWw3gpz</Words>
        </Jar></At>
        <Line at={0.35} d="M390 190H440M370 230H430M400 270H450" />
        <Sound x={130} y={330} size={150}>???</Sound>
      </>
    ),
  },
  {
    short: "Opened", wide: true,
    title: "Your key opens it.",
    text: "Your team reads it, scores it and accepts it. From that moment a clock runs that both sides can see.",
    art: (
      <>
        <Line dim d="M0 610H1240M1010 610V240H1240M1010 330H1240M1010 420H1240M1010 510H1240" />
        <At x={1130} y={150} dim><Clock r={70} /></At>
        <At x={330} y={440} s={0.95}><Jar lid={0} /></At>
        <At x={132} y={300} r={-8}><Key at={0.15} /></At>
        <At x={650} y={430} s={1.25} r={18}><Beetle at={0.2} /></At>
        <At x={650} y={430} s={1.35}><Glass r={112} at={0.25} /></At>
        <Line at={0.3} d="M470 610V592M510 610V580M550 610V592M590 610V580M630 610V592M670 610V580M710 610V592M750 610V580M790 610V592M830 610V580" />
        <Sound x={1196} y={440} size={190} anchor="end" edge>8.1</Sound>
        <Words x={1190} y={486} size={24} anchor="end" edge>High. 30 days to fix.</Words>
      </>
    ),
  },
  {
    short: "Back again", wide: true,
    title: "The first fix doesn’t hold.",
    text: "The researcher runs the same steps on the live system, and the bug walks straight back in. The report goes back to your team, and the failed try stays on the record.",
    art: (
      <>
        <At x={210} y={210}><Bricks w={840} h={400} /></At>
        <Line dim d="M0 610H1240" />
        <At x={1150} y={300} dim><Commits /></At>
        <At x={480} y={270}><Line solid at={0.1} d="M0 0H300V250H0Z" /><Line at={0.18} d="M16 16a5 5 0 1 0 .1 0M284 16a5 5 0 1 0 .1 0M16 224a5 5 0 1 0 .1 0M284 224a5 5 0 1 0 .1 0" /><Words x={36} y={36} size={20} mono dim>v0.8.4</Words></At>
        <Line solid bug at={0.25} d="M590 270L618 326L584 362L640 398L600 452L650 520L690 470L676 420L716 380L670 340L684 270Z" />
        <At x={664} y={430} s={1.5} r={38}><Beetle at={0.3} /></At>
        <Sound x={1204} y={196} size={180} anchor="end" r={-5} bug edge>CRACK</Sound>
      </>
    ),
  },
  {
    short: "Proven", wide: false, low: true,
    title: "The second one does.",
    text: "Tested live by the person who found it. Now it may close, and the record says who tested it.",
    art: (
      <>
        <At x={90} y={170} dim><Roll w={150} h={270} entries={5} /></At><At x={800} y={150} dim><Roll w={150} h={300} entries={6} /></At>
        <At x={140}>
        <Line solid d="M280 130H620V500H280Z" /><Line at={0.06} d="M306 156H594V474H306ZM280 130L306 156M620 130L594 156M280 500L306 474M620 500L594 474" />
        <At x={450} y={280} s={1.3}><Beetle at={0.15} caught /></At>
        <Line solid at={0.3} d="M342 402H558V456H342Z" /><Words x={450} y={436} size={22} anchor="middle">Retested. Gone.</Words>
        <At x={556} y={132} s={0.24}><Wren flip /></At>
        </At>
        <Sound x={300} y={112} size={98}>FIXED</Sound>
      </>
    ),
  },
];
