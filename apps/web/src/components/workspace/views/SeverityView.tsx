import { CvssCalculatorWidget } from "../CvssCalculatorWidget";
import { PageHead } from "./PageHead";

/** The calculator on its own. To score a report, open it: that also records who scored it and why. */
export function SeverityView() {
  return <><PageHead title="CVSS calculator">Try out a CVSS 3.1 base score. Nothing here is saved. To score a report, open it and choose Score it.</PageHead><CvssCalculatorWidget /></>;
}
