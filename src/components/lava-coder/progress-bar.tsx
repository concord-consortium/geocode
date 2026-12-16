import { observer } from "mobx-react";
import { lavaSimulation } from "../../stores/lava-simulation-store";
import { uiStore } from "../../stores/ui-store";

import "./progress-bar.scss";

export const ProgressBar = observer(function ProgressBar_() {
  // The lava worker exists only once a lava eruption has passed validation and started running.
  // It is cleared on reset, so the bar stays (at 100%) after the eruption completes until the next reset.
  if (!lavaSimulation.lavaWorker) return null;

  const percent = lavaSimulation.pulseCount / uiStore.pulsesPerEruption * 100;
  const style = { width: `${percent}%` };
  const { runNumber } = lavaSimulation;
  const label = runNumber != null ? `Run ${runNumber} – Eruption Progress` : "Eruption Progress";
  return (
    <div className="progress-bar-area">
      <div className="progress-bar-container">
        <div className="progress-bar" role="progressbar" aria-label={label}
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}>
          <div className="fill" style={style} />
          <div className="outline" />
          <div className="label">{label}</div>
        </div>
      </div>
    </div>
  );
});
