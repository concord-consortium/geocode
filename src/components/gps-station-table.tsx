import React from "react";
import styled from "styled-components";
import { observer, inject } from "mobx-react";
import { BaseComponent, IBaseProps } from "./base";
import { round } from "../utilities/widget";
import { Datasets } from "../stores/data-sets";
import { filterStationByPositionData } from "../assets/data/seismic/position-time-data";

const StyledTable = styled.table`
  background-color: #DDEDFF;
  color: #434343;
  margin-top: 5px;
  border-spacing: 0;
  width: 430px;
  height: 104px;
  font-size: 16px;
  border: solid 1px #979797;

  thead>tr {
    background-color: white;
  }

  tr.horizontal-spacer {
    height: 2px;
    padding: 0;
    background-color: white;
  }
  td.horizontal-spacer {
    padding: 0;
  }
  td.vertical-spacer {
    padding: 0;
    width: 2px;
    background-color: white;
  }

  th, td {
    padding: 2px 2px 2px 10px;
  }

  td.value {
    text-align: right;
    padding-right: 10px;
  }

  td.na {
    font-style: italic;
  }

  td.load-failed {
    font-style: italic;
    padding-right: 10px;
  }

  td.load-failed button {
    margin-left: 8px;
  }

  thead tr th:first-child,
  tbody tr td:first-child {
    width: 100px;
    min-width: 100px;
  }
`;

// read by screen readers, but not shown
const StatusMessage = styled.div`
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
`;

interface IState {}
interface IProps extends IBaseProps {}

@inject("stores")
@observer
export class GPSStationTable extends BaseComponent<IProps, IState> {
  private tableRef = React.createRef<HTMLTableElement>();
  private retryButtonRef = React.createRef<HTMLButtonElement>();
  // The station whose Try again button had focus, so that the button gets focus back if the download fails
  // again. Focus moves to the table during the download; if the user moves it elsewhere, it stays there.
  private retryFocusStationId: string | undefined;

  public componentDidMount() {
    this.loadSelectedStationData();
  }

  public componentDidUpdate() {
    this.loadSelectedStationData();
    if (this.retryFocusStationId) {
      const { selectedGPSStation: station } = this.stores.seismicSimulation;
      if (station?.id !== this.retryFocusStationId) {
        this.retryFocusStationId = undefined;
      } else if (this.retryButtonRef.current) {
        this.retryFocusStationId = undefined;
        if (document.activeElement === this.tableRef.current) this.retryButtonRef.current.focus();
      } else if (Datasets.getGPSLoadState(station.id) !== "loading") {
        this.retryFocusStationId = undefined;
      }
    }
  }

  public render() {
    const { selectedGPSStation: station } = this.stores.seismicSimulation;
    if (!station) return;

    let installed = "N/A";
    let lastRecord = "N/A";
    let datesClass = "na";
    let statusMessage = "";
    const loadState = Datasets.getGPSLoadState(station.id);
    const positionData = Datasets.getGPSPositionTimeData(station.id);
    if (positionData.data) {
      installed = (positionData.data[0].Date as Date).toLocaleDateString("en-US");
      lastRecord = (positionData.data[positionData.data.length - 1].Date as Date).toLocaleDateString("en-US");
      datesClass = "";
      statusMessage = `Station ${station.id} installed ${installed}, last record ${lastRecord}.`;
    } else if (loadState === "loading" || (!loadState && filterStationByPositionData(station))) {
      installed = lastRecord = "Loading…";
      statusMessage = `Loading the dates for station ${station.id}…`;
    }
    if (loadState === "failed") {
      statusMessage = `The dates for station ${station.id} could not be downloaded.`;
    }

    return (
      <>
      <StyledTable ref={this.tableRef} tabIndex={-1}>
        <thead>
          <tr>
            <th colSpan={5}>
              GPS Station ID: {station.id}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Latitude</td>
            <td className="value">{round(station.latitude, 5)}</td>
            <td className="vertical-spacer"/>
            <td>Speed (mm/y)</td>
            <td className="value">{round(station.speed, 1)}</td>
          </tr>
          <tr className="horizontal-spacer"><td colSpan={5} className="horizontal-spacer"/></tr>
          <tr>
            <td>Longitude</td>
            <td className="value">{round(station.longitude, 5)}</td>
            <td className="vertical-spacer"/>
            <td>Direction (º from N)</td>
            <td className="value">{Math.round(station.direction)}</td>
          </tr>
          <tr className="horizontal-spacer"><td colSpan={5} className="horizontal-spacer"/></tr>
          {loadState === "failed"
            ? <tr>
                <td colSpan={5} className="load-failed">
                  <span id="gps-station-load-failed">
                    The station's dates could not be downloaded. Check your internet connection.
                  </span>
                  <button ref={this.retryButtonRef} onClick={this.handleRetry}
                          aria-describedby="gps-station-load-failed">
                    Try again
                  </button>
                </td>
              </tr>
            : <tr>
                <td>Installed</td>
                <td className={`value ${datesClass}`}>{installed}</td>
                <td className="vertical-spacer"/>
                <td>Last Record</td>
                <td className={`value ${datesClass}`}>{lastRecord}</td>
              </tr>
          }
        </tbody>
      </StyledTable>
      <StatusMessage role="status">{statusMessage}</StatusMessage>
      </>
    );
  }

  // Starts downloading the selected station's position data, unless it has been downloaded, is downloading,
  // or has failed. After a failure, the table leaves it to the Try again button, or a program, to download it.
  private loadSelectedStationData() {
    const { selectedGPSStation: station } = this.stores.seismicSimulation;
    if (station && filterStationByPositionData(station) && !Datasets.getGPSLoadState(station.id)) {
      this.loadStationData(station.id);
    }
  }

  private loadStationData(id: string) {
    // a failure is shown through the station's load state
    Datasets.loadGPSPositionTimeData(id).catch(() => undefined);
  }

  private handleRetry = () => {
    const { selectedGPSStation: station } = this.stores.seismicSimulation;
    if (!station) return;
    // the button is removed while the dates download, so focus moves to the table rather than the page
    const retryHadFocus = document.activeElement === this.retryButtonRef.current;
    this.retryFocusStationId = retryHadFocus ? station.id : undefined;
    this.loadStationData(station.id);
    if (retryHadFocus) this.tableRef.current?.focus();
  };
}
