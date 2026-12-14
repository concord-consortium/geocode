import React from "react";
import { Provider } from "mobx-react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { GPSStationTable } from "./gps-station-table";

const csv = "Date,North (mm),East (mm)\n2010-01-01,1.00,-1.50\n2010-01-03,3.00,-3.50\n";
const okResponse = () => ({ ok: true, status: 200, text: () => Promise.resolve(csv) });
const failedResponse = () => ({ ok: false, status: 404, text: () => Promise.resolve("") });

const renderTable = (id: string) => {
  const station = { id, latitude: 1, longitude: 2, speed: 3, direction: 4 };
  const stores = { seismicSimulation: { selectedGPSStation: station } };
  return render(<Provider stores={stores}><GPSStationTable /></Provider>);
};

describe("GPSStationTable", () => {
  let fetchMock: jest.Mock;

  beforeEach(() => {
    fetchMock = jest.fn(() => Promise.resolve(okResponse()));
    (globalThis as any).fetch = fetchMock;
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    delete (globalThis as any).fetch;
    jest.restoreAllMocks();
  });

  // each test uses a different station, as downloaded data is kept for the session
  it("shows and announces that the dates are loading, then the dates", async () => {
    renderTable("HARV");
    expect(screen.getAllByText("Loading…")).toHaveLength(2);
    expect(screen.getByRole("status")).toHaveTextContent("Loading the dates for station HARV…");

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Station HARV installed"));
    expect(screen.queryByText("Loading…")).not.toBeInTheDocument();
  });

  it("announces a failure, and keeps keyboard focus on Try again when retrying fails again", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(failedResponse()));
    renderTable("P513");
    const button = await screen.findByRole("button", { name: "Try again" });
    expect(screen.getByRole("status")).toHaveTextContent("The dates for station P513 could not be downloaded.");

    button.focus();
    fireEvent.click(button);
    // the button is removed while the dates download, and focus moves to the table
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
    expect(screen.getByRole("table")).toHaveFocus();

    const retryButton = await screen.findByRole("button", { name: "Try again" });
    expect(retryButton).toHaveFocus();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("leaves focus alone when the user moves it elsewhere before retrying fails again", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(failedResponse()));
    renderTable("BVPP");
    const elsewhere = document.createElement("button");
    document.body.appendChild(elsewhere);
    const button = await screen.findByRole("button", { name: "Try again" });

    button.focus();
    fireEvent.click(button);
    elsewhere.focus();

    await screen.findByRole("button", { name: "Try again" });
    expect(elsewhere).toHaveFocus();
    elsewhere.remove();
  });

  it("doesn't move focus when the download is retried by a program rather than the button", async () => {
    fetchMock.mockImplementationOnce(() => Promise.resolve(failedResponse()));
    renderTable("FGST");
    await screen.findByRole("button", { name: "Try again" });

    const { Datasets } = await import("../stores/data-sets");
    await act(() => Datasets.loadGPSPositionTimeData("FGST").then(() => undefined));
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
    expect(document.body).toHaveFocus();
  });
});
