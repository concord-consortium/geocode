import { fireEvent, render, screen, within } from "@testing-library/react";
import { MultirunTable } from "./multirun-table";

interface MockEruption {
  complete: boolean;
  coveredCells: number;
  id: number;
  residual: number;
  totalVolume: number;
}

const canSelectCompleted = (eruption: MockEruption) => eruption.complete;

const mockLavaSimulation = {
  canSelect: jest.fn(canSelectCompleted),
  eruptionAcres: (eruption: MockEruption) => eruption.coveredCells / 2,
  foregroundEruption: undefined as MockEruption | undefined,
  hasMultirunTable: false,
  orderedMultirunEruptions: [] as MockEruption[],
  setSelectedEruption: jest.fn()
};

jest.mock("./multirun-table.scss", () => ({}));

jest.mock("../../stores/lava-simulation-store", () => ({
  get lavaSimulation() { return mockLavaSimulation; }
}));

function makeEruption(id: number, overrides: Partial<MockEruption> = {}): MockEruption {
  return { complete: true, coveredCells: 2469, id, residual: 5, totalVolume: 200000000, ...overrides };
}

function bodyRows() {
  return screen.getAllByRole("row").slice(1);
}

describe("MultirunTable", () => {
  beforeEach(() => {
    mockLavaSimulation.canSelect.mockImplementation(canSelectCompleted);
    mockLavaSimulation.foregroundEruption = undefined;
    mockLavaSimulation.hasMultirunTable = false;
    mockLavaSimulation.orderedMultirunEruptions = [];
    mockLavaSimulation.setSelectedEruption.mockClear();
  });

  it("explains how to create a table when there is none", () => {
    render(<MultirunTable />);

    expect(screen.getByText(/Create a multirun data table/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("shows the table and no explanation once a table exists", () => {
    mockLavaSimulation.hasMultirunTable = true;
    render(<MultirunTable />);

    expect(screen.queryByText(/Create a multirun data table/)).not.toBeInTheDocument();
    const headers = screen.getAllByRole("columnheader").map(header => header.textContent);
    expect(headers).toEqual([
      "Run", "Lava Thickness (m)", "Eruption Volume (m3)", "Total Area Covered (acres)"
    ]);
    expect(bodyRows()).toHaveLength(0);
  });

  it("shows one formatted row per eruption, numbered by eruption id", () => {
    mockLavaSimulation.hasMultirunTable = true;
    mockLavaSimulation.orderedMultirunEruptions = [makeEruption(3), makeEruption(4, { residual: 10, coveredCells: 3 })];
    render(<MultirunTable />);

    const rows = bodyRows();
    expect(rows).toHaveLength(2);
    const firstCells = within(rows[0]).getAllByRole("cell").map(cell => cell.textContent);
    expect(firstCells).toEqual(["3", "5", (200000000).toLocaleString(), (1235).toLocaleString()]);
    const secondCells = within(rows[1]).getAllByRole("cell").map(cell => cell.textContent);
    expect(secondCells).toEqual(["4", "10", (200000000).toLocaleString(), "2"]);
  });

  it("highlights the foreground eruption's row", () => {
    const eruptions = [makeEruption(1), makeEruption(2)];
    mockLavaSimulation.hasMultirunTable = true;
    mockLavaSimulation.orderedMultirunEruptions = eruptions;
    mockLavaSimulation.foregroundEruption = eruptions[1];
    render(<MultirunTable />);

    const [first, second] = bodyRows();
    expect(first).not.toHaveClass("foreground");
    expect(second).toHaveClass("foreground");
    expect(within(first).getByRole("button")).toHaveAttribute("aria-pressed", "false");
    expect(within(second).getByRole("button")).toHaveAttribute("aria-pressed", "true");
  });

  it("selects a completed eruption when its row or its button is clicked", () => {
    mockLavaSimulation.hasMultirunTable = true;
    mockLavaSimulation.orderedMultirunEruptions = [makeEruption(1), makeEruption(2)];
    render(<MultirunTable />);

    const [first, second] = bodyRows();
    expect(first).toHaveClass("selectable");
    fireEvent.click(first);
    expect(mockLavaSimulation.setSelectedEruption).toHaveBeenLastCalledWith(1);

    fireEvent.click(within(second).getByRole("button", { name: "Show run 2 on the map" }));
    expect(mockLavaSimulation.setSelectedEruption).toHaveBeenLastCalledWith(2);
    expect(mockLavaSimulation.setSelectedEruption).toHaveBeenCalledTimes(2);
  });

  it("allows no selection of eruptions the store says cannot be selected", () => {
    mockLavaSimulation.hasMultirunTable = true;
    mockLavaSimulation.orderedMultirunEruptions = [makeEruption(1), makeEruption(2, { complete: false })];
    mockLavaSimulation.canSelect.mockReturnValue(false);
    render(<MultirunTable />);

    bodyRows().forEach(row => {
      expect(row).not.toHaveClass("selectable");
      expect(within(row).getByRole("button")).toBeDisabled();
      fireEvent.click(row);
    });
    expect(mockLavaSimulation.setSelectedEruption).not.toHaveBeenCalled();
  });

  it("scrolls to the newest row", () => {
    const scrollHeight = jest.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(500);
    mockLavaSimulation.hasMultirunTable = true;
    mockLavaSimulation.orderedMultirunEruptions = [makeEruption(1), makeEruption(2), makeEruption(3)];
    render(<MultirunTable />);

    expect(screen.getByRole("table").parentElement?.scrollTop).toBe(500);
    scrollHeight.mockRestore();
  });
});
