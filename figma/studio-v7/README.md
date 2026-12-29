# BugBountyTracker, Studio v7

Open `BugBountyTracker-Studio-v7.figcraft` in FigCraft and press Present. It starts on a cover page with five ways in, including a list that opens every screen. `index.html` is an offline gallery of the same screens.

## Direction
- **One signature: the loop track.** Solid has happened, dashed is ahead, and a failed retest draws a line back to Fix that never disappears. A report that closed without a retest ends open, so it never looks fixed.
- **Whose move is it?** The queue is grouped by who has to act, and working screens open with the next step.
- **Colour.** One teal family. Ember and honey appear only for failure, lateness or waiting. Amber belongs to the beetle. Dark surfaces inside a report mean the researcher cannot see them.
- **Type.** Geist, with Geist Mono for real data only.
- **Illustration.** 17 scenes and 4 program marks drawn for this product on one isometric grid. A small beetle appears in the scenes and reacts to what happened: asleep in an empty inbox, pushing the lock down, carrying a loose cable. All are editable vectors that use the colour variables.
- **Motion.** Eight named moves, each with a duration and curve, on the Motion page. Reduced motion falls back to a 120 ms fade.

## Pages and SRS coverage
| Page | Covers |
|---|---|
| Start and guide | Cover, colour, type, track, illustrations, motion, rules, screen index |
| 1 Public site | SCR-01, trust and learning sections, Learn pages and a three-part lesson, a shipped-against-proven chart, directory, program page, site errors |
| 2 Send a report | SCR-02, sealing, recovery file, guest tracking |
| 3 Sign in and set up | Accounts, two-step sign-in, seven-step program setup |
| 4 Reports | Queue, locked and unlocked reports, scoring, conversation, team notes |
| 5 Fix and retest | Choosing a fix from recent commits, deployment, retest, failed retest, every way a report can close |
| 6 Keys | Device key, guest restore, sharing old reports with a new key |
| 7 Team and settings | Programs, security.txt, GitHub, people, history, storage, search, swipeable notifications, switching workspaces, token and storage codes |
| 8 Mobile | 390 px journeys and a 320 px check |
| 9 Dark mode | Queue, report, landing and sealing |
| Components | Main components |

On pages 1 to 8, main screens run left to right and edge states sit below them. Newer flows have their own labelled rows further down.

## Notes for building it
- Swipe right marks a notification as read. Swipe left shows Archive and Delete. The three dots do the same for mouse and keyboard users, and both actions offer Undo.
- In the prototype, "New report 0246" swipes right and "Jonah Brooks joined" swipes left. FigCraft allows one drag per row; the real app should allow both on every row.
- Picking a fix from recent commits is SRS FR-6.2c, and the notification inbox is FR-5.6 (both added 22 December 2026, not built yet).
- The chart on the landing page uses sample numbers. Replace or remove it before launch; never present it as customer data.

## Rebuild
```
tools/design/studio-v7/render.sh              # build, check and export every PNG
EXPORT=none tools/design/studio-v7/render.sh  # build and check only
```
`playback.py <file> <folder>` clicks through the prototype in FigCraft's presenter.

## Known limits
- This is design only. No application code was changed.
- The "b" mark in the header is a proposal, not an approved logo.
- Dark mode is applied to four representative screens. The variables carry dark values for all of them.
- FigCraft cannot show reduced motion, so that is a written specification.
- People, programs, reports and the testimonial are samples.
