import { clsx } from "clsx";
import { observer } from "mobx-react";
import { useEffect, useRef } from "react";
import { EruptionType } from "../../models/eruption";
import { lavaSimulation } from "../../stores/lava-simulation-store";

import "./multirun-table.scss";

interface IMultirunTableRowProps {
  eruption: EruptionType;
}
const MultirunTableRow = observer(function MultirunTableRow_({ eruption }: IMultirunTableRowProps) {
  const selectable = lavaSimulation.canSelect(eruption);
  const foreground = eruption === lavaSimulation.foregroundEruption;
  const select = () => {
    if (selectable) lavaSimulation.setSelectedEruption(eruption.id);
  };

  return (
    <tr className={clsx("multirun-row", { selectable, foreground })} onClick={select}>
      <td className="run">
        <button
          // aria-current rather than a grid role, because this table has no grid keyboard navigation
          aria-current={foreground}
          aria-label={`Show run ${eruption.id} on the map`}
          className="run-button"
          disabled={!selectable}
          type="button"
        >
          {eruption.id}
        </button>
      </td>
      <td className="thickness">{eruption.residual.toLocaleString()}</td>
      <td className="volume">{eruption.totalVolume.toLocaleString()}</td>
      <td className="area">{Math.round(lavaSimulation.eruptionAcres(eruption)).toLocaleString()}</td>
    </tr>
  );
});

const MultirunTableContent = observer(function MultirunTableContent_() {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const rowCount = lavaSimulation.orderedMultirunEruptions.length;

  // Keep the newest row in view as eruptions are added
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [rowCount]);

  if (!lavaSimulation.hasMultirunTable) {
    return (
      <div className="multirun-empty">
        <p><b>No data yet</b></p>
        <p>
          Add a “Create a multirun data table” block to the top of your program. Run your program
          to collect your data.
        </p>
      </div>
    );
  }

  return (
    <div className="multirun-table-scroller" ref={scrollerRef}>
      <table className="multirun-table">
        <thead>
          <tr>
            <th className="run" scope="col">Run</th>
            <th className="thickness" scope="col">Lava Thickness (m)</th>
            <th className="volume" scope="col">Eruption Volume (m<sup>3</sup>)</th>
            <th className="area" scope="col">Total Area Covered (acres)</th>
          </tr>
        </thead>
        <tbody>
          {lavaSimulation.orderedMultirunEruptions.map(eruption => (
            <MultirunTableRow key={eruption.id} eruption={eruption} />
          ))}
        </tbody>
      </table>
    </div>
  );
});

export function MultirunTable() {
  return (
    <div className="multirun-table-container">
      <MultirunTableContent />
    </div>
  );
}
