# Tracewren interface design

Source of truth for how the web app looks and behaves. Colours, type, spacing and radii live in
`src/styles/tokens.css`; shared pieces in `src/styles/ui.css` and `src/components/ui`. Components never
hold a colour of their own.

## Direction

A case file, not a dashboard. Tracewren handles evidence, so the interface reads like a well-kept record:
navy structure, white working surfaces, thin rules instead of floating cards, and one recurring device, the
**trace**: a line that ends in an open ring, taken from the wing of the wren in the logo. It marks how far a
report has come, links audit entries, and joins the parts of every diagram. A filled node has happened, a ring
is where things are now, a hollow node has not happened.

## Colour

| Role | Light | Used for |
|---|---|---|
| `--c-action`, `--c-deep` | `#17263D` | Navigation, main actions, selected states |
| `--c-actionHover` | `#101D30` | Hover on the above |
| `--c-inkSoft` | `#596779` | Secondary text |
| `--c-slate` | `#53657B` | Icons, diagram strokes |
| `--c-lineStrong` | `#78869A` | Edges of inputs and controls (3.7:1 on white) |
| `--c-faint` | `#8490A0` | Decoration only. 3.2:1 on white, so never for text that must be read |
| `--c-canvas` / `--c-white` / `--c-tint2` | `#F5F7FA` / `#FFFFFF` / `#EDF1F5` | Page, surface, secondary surface |
| `--c-line` | `#DFE5EC` | Rules |
| `--c-ink` | `#172333` | Text |
| `--c-good`, `--c-waitFill`, `--c-bad`, `--c-info` | `#237A57`, `#A96B18`, `#B33A3A`, `#315F8C` | Meaning only, always next to words |

`--c-wait` (`#8A5611`) is the warning colour for small text: `#A96B18` reaches only 4.4:1 on white.
Light is the default. The dark theme uses the same roles and stays behind the theme switch.

**Accent.** `--c-accent` (`#FF6A47`, the coral of the drawings) with `--c-onAccent` words marks the one main action on public
pages, step numbers, the current menu entry and the severity band in use. Coral words on light grounds use `--c-accentInk`.
In the workspace main actions stay navy, because red there means danger.

## Type

Geist, already self-hosted. Weights 400, 500, 600. Display 32 to 40, page heading 26 to 32, section 20 to 24,
component 16 to 18, body 15, supporting 14, labels 13. Geist Mono only for things a person compares or copies:
report numbers, commits, fingerprints, vectors.

Public pages carry `u-public`, which makes every text size a step larger (body 18, lead 19 to 22, supporting 16).

`--g-severity` is the only gradient: the severity scale from low to critical, used where a score is shown on a line.

## Space, shape and depth

4 px steps: 4, 8, 12, 16, 24, 32, 48, 64. Controls 8 to 12 px radius, surfaces 14 px, public cards 20 px
(`--radius-card`). No square corners and no pills or circles. Depth has steps: `--shadow-panel` rests on the page,
`--shadow-card` stands off it, `--shadow-lift` is on top or hovered, `--shadow-night` is for dark grounds and `--shadow-paper`
(warm) for cream ones. A shadow never reaches the next card. Prefer one large card with rules inside to a row of small ones.
Coral is never the ground of a whole section. On dark grounds a
card is also lighter than the ground (`--c-nightCard`), since a shadow alone does not show there.

## Layout

- **Workspace**: 248 px navy sidebar (workspace, sections, person) and a sticky bar that says where you are, with
  search, key state and notifications. Below 1024 px the sidebar becomes a drawer.
- **Reports queue**: one table, grouped by who has to act. Below 1240 px each row becomes a stacked entry.
- **Report**: a case folder (`components/report/CaseFolder`), the same for the team and the researcher. The ear carries the number and
  the program; the navy cover carries the title, the score, a line of facts, where the report stands and its trace. The team's tabs are dividers
  along the bottom edge, and the open one has the colour of the page. Below it a wide reading column and a 340 px rail: the next step
  with one main action and quieter ways out, then the facts that are not on the cover. In one column the next step comes first. On phones the
  trace stays one line and names only the stop it is at.
- **Program page** (`components/programs/page.module.css`): a navy opening from edge to edge (`ProgramHero`) with the program's name, whether its
  domain is proven, and the way to report. The company's own banner fades into the navy before it
  reaches the words; below 1200 px it is a band above them. Without a banner, wide screens show a board of squares with the picture made
  from the program's name (`Identicon`), which lights up once. Below it `SectionBar` stays in view and marks the part being read. Then scope (one surface,
  two halves), rules as open text and time limits, with one column beside them for contact and the key check. The thanks take the full width:
  a contribution graph like GitHub's (`ThanksGraph`) in shades of `--c-good`, beside it the five most thanked (`TopContributors`), below
  both everybody's picture and name. Dates open on pointing, focus or tap. The sheet ends in navy with an empty place and the way to report.
  Its own team gets the same page without any way to report: a note says whose program it is, and the main action leads to the workspace.
  Four surfaces at most, never one inside another. No tab, type or button for something that does not exist. Problems are never invited by email.
- **Pages of words** (`components/text/TextPage`: safe harbor, terms, privacy): a navy opening with one line drawing (`art.tsx`), then the text
  with its contents beside it (`SectionBar side`), which becomes the sliding bar below 961 px. Published documents are shown word for word;
  their contents list comes from their own headings. While a document is not published its page shows a draft (`content/legal-drafts.ts`) under a notice that it is not in effect.
- **Small tables**: on phones, facts and time limits are tables with a heading row or one fact per line, never two columns of pairs.
  Addresses, file names and vectors go through `Breaks`, so they only continue on a new line after a separator.
- **CVSS**: two groups of metrics on the left, a result panel with the calculation on the right.
- **Public pages**: about 60% words, 40% diagrams that explain a process.
- **Landing page**: the exception to the quiet rules, on purpose. One bug's story as a line-art comic on a night ground
  (`components/landing/comic`). Every later section has its own move, set by `--p` from `Inked`: a bug on the severity ruler,
  one report shown whole on paper and sealed beside it, and three stacked cards that can be tampered with. Soft 20 to 32 px corners, layered shadows, paper caption boxes, outlined lettering. The bug is
  `--c-seal` until a retest passes, then white. Scrolling
  moves a camera over the page of panels, on phones over smaller upright ones; in short windows and with reduced motion
  the panels stack. On phones a "Scroll down" button and sideways swipes move it too, because the panels travel sideways. The `--c-night*`, `--c-seal` and `--c-washi` tokens belong to this page, the Security page and the 404 page only.
- **Security page**: the same drawing style. It says what we can read, what we cannot, and what we cannot protect against.
  Every claim there must match the code.
- **Field guide** (`/guide`): a booklet with turning pages, `components/guide`. `turning.ts` decides which page follows; the
  text lives in `pages.tsx`, an even number of pages. `/guide#researchers` and `/guide#teams` open at a part.
- **Header**: a navy bar floating over every public page, links centred, with a Learn panel grouped by who is asking. Below
  960 px it is a plain bar with a drawer. Pages leave `--header` free at the top.
- **Going to another page**: `PageTurn` is the outermost element of a public page, and the header stays put. The new page slides up over the old
  one in 560 ms. Blog pictures grow from the card into the article. Workspace pages switch at once.
- **Workspace and Settings** are one app (`WorkspaceApp`) at two addresses. Moving between them never loads a page, so an opened key stays
  open; idle, switching workspace, revoking that key, signing out or a reload closes it.
- **Loading**: `Loading` for a page or panel (the wren hops along the trace), `LoadingLine` for one line, `busy` on a button, and
  `RouteTrace`, a coral line across the top when the next page takes longer than 180 ms.
- **Missing page** (`components/lost`): the landing page's night ground and line kit; an open jar is the 0 of 404.
- **A new password or passphrase** is chosen in `NewSecret`, with what it needs listed under the field and ticked off while typing.
  The list comes from `lib/secret-needs.ts` and holds only rules that are really checked. A field for an existing one has no list.
- **Files** are chosen with `FilePick`, never the browser's own file button. A wrong file is named at the picker.
- **Blog** (`/blog`): articles in `components/blog/articles.tsx`; every article names public sources whose link and subject were checked.
- **Example quotes** (`Voices`): a row that slides one card at a time, with two arrows. The quotes are made up, signed with roles, and labelled as examples in the section itself. Keep the label until
  the quotes are real.
- **Learn**: both guides are one path down the middle; words and pictures change sides.

## Rules that do not bend

1. What the researcher can read and what only the team can read never share a surface. Internal notes have their own
   ground colour, their own label and their own composer.
2. Status is words with a small mark, never a coloured pill. Severity is words with four bars.
3. No navigation entry for something that does not exist, and no number that did not come from the server.
4. A consequence is stated before a security-critical action, not after it.
5. Touch targets are 44 by 44 px. Focus is always visible. Motion is 120 to 240 ms and stops with
   `prefers-reduced-motion`.
6. Diagrams use a 1.5 px stroke, the navy and slate roles, and flat shapes. No picture without a job.
