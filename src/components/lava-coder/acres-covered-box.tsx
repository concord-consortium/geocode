import { observer } from "mobx-react";
import { lavaSimulation } from "../../stores/lava-simulation-store";

import "./acres-covered-box.scss";

export const AcresCovered = observer(function AcresCovered_() {
  // Only display if the simulation is running or has completed.
  if (!lavaSimulation.lavaWorker) return null;

  const { runNumber } = lavaSimulation;
  return (
    <div className="acres-covered-box">
      <div className="acres-covered-label">
        {runNumber != null && `Run ${runNumber} – `}Total Area Covered:
      </div>
      <div className="acres-covered-value">
        {Math.round(lavaSimulation.acresCovered).toLocaleString()} acres
      </div>
    </div>
  );
});
