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

interface IState {}
interface IProps extends IBaseProps {}

@inject("stores")
@observer
export class GPSStationTable extends BaseComponent<IProps, IState> {

  public componentDidMount() {
    this.loadSelectedStationData();
  }

  public componentDidUpdate() {
    this.loadSelectedStationData();
  }

  public render() {
    const { selectedGPSStation: station } = this.stores.seismicSimulation;
    if (!station) return;

    let installed = "N/A";
    let lastRecord = "N/A";
    let datesClass = "na";
    const loadState = Datasets.getGPSLoadState(station.id);
    const positionData = Datasets.getGPSPositionTimeData(station.id);
    if (positionData.data) {
      installed = (positionData.data[0].Date as Date).toLocaleDateString("en-US");
      lastRecord = (positionData.data[positionData.data.length - 1].Date as Date).toLocaleDateString("en-US");
      datesClass = "";
    } else if (loadState === "loading" || (!loadState && filterStationByPositionData(station))) {
      installed = lastRecord = "Loading…";
    }

    return (
      <StyledTable>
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
                  The station's dates could not be downloaded.
                  <button onClick={this.handleRetry}>Try again</button>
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
    );
  }

  // Starts downloading the selected station's position data, unless it has been downloaded, is downloading,
  // or has failed. After a failure, only the Try again button downloads it again.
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
    if (station) this.loadStationData(station.id);
  };
}
