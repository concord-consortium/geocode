import { render, screen } from "@testing-library/react";
import { ProgressBar } from "./progress-bar";

const mockLavaSimulation: { lavaWorker: object | null, pulseCount: number, runNumber?: number } =
  { lavaWorker: null, pulseCount: 0 };

jest.mock("./progress-bar.scss", () => ({}));

jest.mock("../../stores/lava-simulation-store", () => ({
  get lavaSimulation() { return mockLavaSimulation; }
}));

jest.mock("../../stores/ui-store", () => ({
  uiStore: { pulsesPerEruption: 10 }
}));

describe("ProgressBar", () => {
  beforeEach(() => {
    mockLavaSimulation.lavaWorker = null;
    mockLavaSimulation.pulseCount = 0;
    mockLavaSimulation.runNumber = undefined;
  });

  it("is not rendered when no lava simulation has been started", () => {
    render(<ProgressBar />);
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("is rendered with proportional progress while the lava simulation is running", () => {
    mockLavaSimulation.lavaWorker = {};
    mockLavaSimulation.pulseCount = 4;
    mockLavaSimulation.runNumber = 1;
    render(<ProgressBar />);
    expect(screen.getByRole("progressbar", { name: "Run 1 – Eruption Progress" }))
      .toHaveAttribute("aria-valuenow", "40");
  });

  it("remains rendered at 100% after the lava simulation completes", () => {
    mockLavaSimulation.lavaWorker = {};
    mockLavaSimulation.pulseCount = 10;
    render(<ProgressBar />);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  });

  it("is labeled with the number of the eruption it shows", () => {
    mockLavaSimulation.lavaWorker = {};
    mockLavaSimulation.runNumber = 3;
    render(<ProgressBar />);
    expect(screen.getByText("Run 3 – Eruption Progress")).toBeInTheDocument();
  });
});
