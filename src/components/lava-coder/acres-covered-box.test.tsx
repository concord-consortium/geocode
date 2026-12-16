import { render, screen } from "@testing-library/react";
import { AcresCovered } from "./acres-covered-box";

const mockLavaSimulation: { acresCovered: number, lavaWorker: object | null, runNumber?: number } =
  { acresCovered: 0, lavaWorker: null };

jest.mock("./acres-covered-box.scss", () => ({}));

jest.mock("../../stores/lava-simulation-store", () => ({
  get lavaSimulation() { return mockLavaSimulation; }
}));

describe("AcresCovered", () => {
  beforeEach(() => {
    mockLavaSimulation.acresCovered = 0;
    mockLavaSimulation.lavaWorker = null;
    mockLavaSimulation.runNumber = undefined;
  });

  it("is not rendered when no lava simulation has been started", () => {
    render(<AcresCovered />);
    expect(screen.queryByText(/Total Area Covered/)).not.toBeInTheDocument();
  });

  it("shows the run number and the area covered by that eruption", () => {
    mockLavaSimulation.acresCovered = 1234.4;
    mockLavaSimulation.lavaWorker = {};
    mockLavaSimulation.runNumber = 2;
    render(<AcresCovered />);
    expect(screen.getByText("Run 2 – Total Area Covered:")).toBeInTheDocument();
    expect(screen.getByText("1,234 acres")).toBeInTheDocument();
  });
});
