import { types } from "mobx-state-tree";

export const Eruption = types.model("Eruption", {
  complete: false,
  coveredCells: 0,
  id: types.identifierNumber,
  pulseCount: 0,
  residual: types.number,
  totalVolume: types.number,
  ventLatitude: types.number,
  ventLongitude: types.number
})
.actions(self => ({
  setComplete() {
    self.complete = true;
  },
  setCoveredCells(coveredCells: number) {
    self.coveredCells = coveredCells;
  },
  setPulseCount(pulseCount: number) {
    self.pulseCount = pulseCount;
  }
}));

export type EruptionType = typeof Eruption.Type;

export interface EruptionSettings {
  residual: number;
  totalVolume: number;
  ventLatitude: number;
  ventLongitude: number;
}

export const EruptionHistory = types.model("EruptionHistory", {
  eruptions: types.map(Eruption)
})
.views(self => ({
  // Ids only ever increase, so insertion order is id order.
  get orderedEruptions() {
    return Array.from(self.eruptions.values());
  },
  getEruption(id: number) {
    return self.eruptions.get(String(id));
  }
}))
.views(self => ({
  get completedEruptions() {
    return self.orderedEruptions.filter(eruption => eruption.complete);
  },
  get latestEruption(): EruptionType | undefined {
    return self.orderedEruptions[self.orderedEruptions.length - 1];
  }
}))
.views(self => ({
  get nextId() {
    return (self.latestEruption?.id ?? 0) + 1;
  }
}))
.actions(self => ({
  addEruption(settings: EruptionSettings) {
    return self.eruptions.put({ id: self.nextId, ...settings });
  },
  removeEruption(id: number) {
    self.eruptions.delete(String(id));
  },
  clear() {
    self.eruptions.clear();
  }
}));

export type EruptionHistoryType = typeof EruptionHistory.Type;
