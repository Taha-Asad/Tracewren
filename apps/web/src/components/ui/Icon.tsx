const PATHS = {
  arrow: "M3.5 10H16 M11 5 L16 10 L11 15",
  back: "M16.5 10H4 M9 5 L4 10 L9 15",
  down: "M5 7.5 L10 12.5 L15 7.5",
  right: "M7.5 5 L12.5 10 L7.5 15",
  check: "M4 10.5 L8 14.5 L16 6",
  x: "M5 5 L15 15 M15 5 L5 15",
  plus: "M10 4 V16 M4 10H16",
  lock: "M6.5 9 V6.5 C6.5 1.8 13.5 1.8 13.5 6.5 V9 M4.5 9H15.5 V17H4.5 Z",
  unlock: "M6.5 9 V6 C6.5 1.6 12.6 1.4 13.4 5 M4.5 9H15.5 V17H4.5 Z",
  search: "M8.8 3.5 C1.8 3.5 1.8 14 8.8 14 C15.8 14 15.8 3.5 8.8 3.5 Z M12.8 12.8 L17 17",
  bell: "M5 14 V9 C5 2.4 15 2.4 15 9 V14 L16.5 15.3H3.5 Z M8.3 17.6H11.7",
  file: "M5 2.5H11.5 L15.5 6.5 V17.5H5 Z M11.5 2.5 V6.5H15.5",
  clip: "M14.5 9 L9 14.5 C6.5 17 3 13.5 5.5 11 L11.5 5 C13.2 3.3 15.7 5.8 14 7.5 L8.5 13",
  clock: "M10 2.8 C0.5 2.8 0.5 17.2 10 17.2 C19.5 17.2 19.5 2.8 10 2.8 Z M10 6.2 V10.2 L12.8 12",
  user: "M10 3 C5.8 3 5.8 9.5 10 9.5 C14.2 9.5 14.2 3 10 3 Z M3.5 17.5 C4 10.8 16 10.8 16.5 17.5",
  key: "M7 6.5 C2.4 6.5 2.4 13.5 7 13.5 C11.6 13.5 11.6 6.5 7 6.5 Z M10.4 10H17.5 V13 M14.5 10 V12.4",
  warn: "M10 3 L17.8 16.8H2.2 Z M10 8 V11.6 M10 14 V14.2",
  info: "M10 2.8 C0.5 2.8 0.5 17.2 10 17.2 C19.5 17.2 19.5 2.8 10 2.8 Z M10 9 V13.6 M10 6.3 V6.5",
  download: "M10 3 V12.5 M6 8.8 L10 12.8 L14 8.8 M3.5 16.5H16.5",
  upload: "M10 13 V3.5 M6 7.2 L10 3.2 L14 7.2 M3.5 16.5H16.5",
  commit: "M2 10H6.5 M13.5 10H18 M6.5 6.5H13.5 V13.5H6.5 Z",
  copy: "M7 7H16.5 V16.5H7 Z M13 7 V3.5H3.5 V13H7",
  filter: "M3 5.5H17 M5.5 10H14.5 M8 14.5H12",
  menu: "M3 6H17 M3 10H17 M3 14H17",
  more: "M4 10H4.2 M10 10H10.2 M16 10H16.2",
  eye: "M2 10 C5.5 3.8 14.5 3.8 18 10 C14.5 16.2 5.5 16.2 2 10 Z M10 7.8 C7 7.8 7 12.2 10 12.2 C13 12.2 13 7.8 10 7.8 Z",
  reply: "M8 5 L3.5 9.5 L8 14 M3.5 9.5H12 C15 9.5 16.5 11.5 16.5 15",
  retry: "M16 10 C16 2 4 2 4 10 C4 17 13 18 15.5 13.2 M16.8 5.6 L16 10 L12 8.4",
  mail: "M2.8 4.5H17.2 V15.5H2.8 Z M3 5 L10 11 L17 5",
  globe: "M10 2.8 C0.5 2.8 0.5 17.2 10 17.2 C19.5 17.2 19.5 2.8 10 2.8 Z M2.8 10H17.2 M10 2.8 C6 6 6 14 10 17.2 C14 14 14 6 10 2.8",
  link: "M8.5 11.5 L11.5 8.5 M9 6 L11 4 C14 1.4 18.6 6 16 9 L14 11 M11 14 L9 16 C6 18.6 1.4 14 4 11 L6 9",
  book: "M10 5 C8 3.2 5 3 2.8 3.5 V15.5 C5 15 8 15.2 10 17 C12 15.2 15 15 17.2 15.5 V3.5 C15 3 12 3.2 10 5 Z M10 5 V17",
  trash: "M4 5.5H16 M8 5.5 V3.5H12 V5.5 M5.5 5.5 L6.3 16.5H13.7 L14.5 5.5",
  archive: "M3 4H17 V7.5H3 Z M4.5 7.5 V16H15.5 V7.5 M8 11H12",
  sun: "M10 6.5 C5.3 6.5 5.3 13.5 10 13.5 C14.7 13.5 14.7 6.5 10 6.5 Z M10 2 V3.5 M10 16.5 V18 M2 10H3.5 M16.5 10H18 M4.3 4.3 L5.4 5.4 M14.6 14.6 L15.7 15.7 M4.3 15.7 L5.4 14.6 M14.6 5.4 L15.7 4.3",
  moon: "M16.5 11.8 C11 14 6.5 9 8.8 3.5 C1.5 5.5 2.5 16.5 10 16.5 C13 16.5 15.5 14.6 16.5 11.8 Z",
  overview: "M3.5 3.5H9 V9H3.5 Z M11 3.5H16.5 V7H11 Z M11 9H16.5 V16.5H11 Z M3.5 11H9 V16.5H3.5 Z",
  reports: "M7 5H17 M7 10H17 M7 15H17 M3.3 5H3.5 M3.3 10H3.5 M3.3 15H3.5",
  scope: "M10 3.5 C1.4 3.5 1.4 16.5 10 16.5 C18.6 16.5 18.6 3.5 10 3.5 Z M10 1.8 V5.5 M10 14.5 V18.2 M1.8 10H5.5 M14.5 10H18.2",
  people: "M7.5 4 C4.2 4 4.2 9.5 7.5 9.5 C10.8 9.5 10.8 4 7.5 4 Z M2 16.5 C2.4 11 12.6 11 13 16.5 M12.6 4.3 C15.8 4.3 15.8 9.3 12.8 9.3 M14.6 12 C16.8 12.5 17.8 14.2 18 16.5",
  history: "M6 4 C3.4 4 3.4 8 6 8 C8.6 8 8.6 4 6 4 Z M6 12 C3.4 12 3.4 16 6 16 C8.6 16 8.6 12 6 12 Z M6 8 V12 M11 6H17 M11 14H17",
  gauge: "M3 14.5 C1 6 7 3.5 10 3.5 C13 3.5 19 6 17 14.5 M10 13 L13 8 M9.9 13H10.1",
  settings: "M3 6H10 M14 6H17 M12 4 V8 M3 14H6 M10 14H17 M8 12 V16",
  up: "M10 15.5 V5 M5.5 9.5 L10 5 L14.5 9.5",
  downArrow: "M10 4.5 V15 M5.5 10.5 L10 15 L14.5 10.5",
  sort: "M6.5 8 L10 4.5 L13.5 8 M6.5 12 L10 15.5 L13.5 12",
} as const;

export type IconName = keyof typeof PATHS;

interface IconProps {
  name: IconName;
  size?: number;
  weight?: number;
  className?: string;
}

/** One stroke weight on a 20 px grid. Decorative by default: the words beside it carry the meaning. */
export function Icon({ name, size = 20, weight = 1.7, className = "" }: IconProps) {
  return (
    <svg className={`u-icon ${className}`.trim()} width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** The product mark: a wren whose wing is a trace ending in an open ring. `size` is its width. */
export function Mark({ size = 30 }: { size?: number }) {
  return (
    <svg className="u-icon" width={size} height={Math.round(size * 0.86)} viewBox="146 118 540 464" fill="currentColor" fillRule="evenodd" aria-hidden="true" focusable="false">
      <path d="M186 135C162 136 149 188 170 219L240 319C240 335 242 350 247 364C262 352 286 324 308 306L206 151C200 141 195 135 186 135ZM676 233C668 227 640 227 610 230C592 212 565 197 531 197C465 197 440 245 402 272C360 290 320 306 288 343C262 371 240 390 207 398C216 405 240 408 270 408C330 408 420 386 465 342A22 22 0 1 1 478 349C430 398 350 419 269 422C289 450 315 473 352 486L397 549C380 552 361 557 361 569H463C462 553 440 553 428 547C416 535 398 515 393 496H410C430 520 462 547 483 567H560C553 549 520 551 498 545C480 533 459 512 447 494C495 485 527 463 552 436C586 398 588 350 603 303C612 275 640 245 676 233ZM563.5 232A18 18 0 1 0 563.6 232Z" />
    </svg>
  );
}
