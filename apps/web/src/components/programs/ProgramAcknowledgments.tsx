/**
 * Target of the signed security.txt `Acknowledgments:` directive (FR-2.1): `/programs/<slug>#acknowledgments`.
 * The platform does not yet record researcher credits, so the list is honestly empty.
 */
export function ProgramAcknowledgments({ organizationName }: { organizationName: string }) {
  return (
    <section id="acknowledgments" className="u-stack" data-testid="program-acknowledgments" style={{ scrollMarginTop: 110 }}>
      <h2 style={{ fontSize: "var(--type-h4)" }}>Acknowledgments</h2>
      <p className="u-sm u-soft">Researchers that {organizationName} publicly thanks for valid reports are listed here. No one has been listed yet.</p>
    </section>
  );
}
