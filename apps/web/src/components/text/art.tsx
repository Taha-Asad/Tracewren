import { At, Beetle, Jar, Key, Line, Padlock, Roll, Sheets, Wren } from "@/components/landing/comic/ink";

/** Written promises, and a lock that stays open: the wren may come in. */
export const HarborArt = () => (
  <>
    <Line dim d="M20 312H440" />
    <At x={190} y={62}><Roll w={190} h={226} entries={4} /></At>
    <At x={96} y={236} s={1.55}><Padlock open at={0.05} /></At>
    <At x={322} y={62} s={0.22}><Wren /></At>
  </>
);

/** The papers two sides agree on, and the key they are about. */
export const TermsArt = () => (
  <>
    <Line dim d="M20 312H440" />
    <At x={196} y={118} s={1.58}><Sheets /></At>
    <At x={66} y={246} s={0.72} r={-14}><Key at={0.1} /></At>
    <At x={366} y={62} s={0.2}><Wren /></At>
  </>
);

/** What somebody trusted us with, behind a lid that we cannot lift. */
export const PrivacyArt = () => (
  <>
    <Line dim d="M20 312H440" />
    <At x={262} y={160} s={1.04}><Jar sealed><At y={52} r={16} s={0.9}><Beetle at={0.2} /></At></Jar></At>
    <At x={78} y={312} s={0.24}><Wren flip /></At>
  </>
);
