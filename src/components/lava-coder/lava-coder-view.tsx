import { clsx } from "clsx";
import { reaction } from "mobx";
import { observer } from "mobx-react";
import { useCallback, useEffect, useState } from "react";
import { CameraMode, kDefaultCameraMode, useCameraControls } from "../../hooks/lava-coder/use-camera-controls";
import { useCesiumMouseEvents } from "../../hooks/lava-coder/use-cesium-mouse-events";
import { useCesiumViewer } from "../../hooks/lava-coder/use-cesium-viewer";
import { useElevationData } from "../../hooks/lava-coder/use-elevation-data";
import { useFlagLocations } from "../../hooks/lava-coder/use-flag-locations";
import { useHazardZones } from "../../hooks/lava-coder/use-hazard-zones";
import { useLavaOverlay } from "../../hooks/lava-coder/use-lava-overlay";
import { useRulerMode } from "../../hooks/lava-coder/use-ruler-mode";
import { useShowWindPattern } from "../../hooks/lava-coder/use-show-wind-pattern";
import { useTerrainProvider } from "../../hooks/lava-coder/use-terrain-provider";
import { useVentMarkers } from "../../hooks/lava-coder/use-vent-markers";
import { useVerticalExaggeration } from "../../hooks/lava-coder/use-vertical-exaggeration";
import { useVog } from "../../hooks/lava-coder/use-vog";
import { useWorldImagery } from "../../hooks/lava-coder/use-world-imagery";
import { kFeetPerMeter } from "../../simulations/lava-coder/lava-constants";
import { lavaSimulation } from "../../stores/lava-simulation-store";
import { LavaMapType, LavaMapTypes, uiStore } from "../../stores/ui-store";
import { CartographicEventCallback, ILatLongElevation } from "../../types/lava-coder/lava-coder-types";
import { AcresCovered } from "./acres-covered-box";
import { CompassHeading } from "./compass-heading";
import { ConcordAttribution } from "./concord-attribution";
import { LatLongPopup } from "./lat-long-popup";
import {
  HomeViewIcon, LatLongIcon, MapButtonIcon, MoveIcon, RotateHeadingIcon, RotatePitchIcon, RulerIcon,
  ZoomInIcon, ZoomOutIcon
} from "./lava-coder-icons";
import { LavaIconButton } from "./lava-icon-button";
import { ProgressBar } from "./progress-bar";
import { RulerLineLabel } from "./ruler-line-label";
import { VentKey } from "./vent-key";

import "./lava-coder-view.scss";

interface IProps {
  width: number;
  height: number;
  margin: string;
  running: boolean;
}

const round6 = (value: number) => Math.round(value * 1000000) / 1000000;

export const LavaCoderView = observer(function LavaCoderView_({ width, height, margin, running }: IProps) {
  const {
    initialCameraView, showLatLongButton, showRulerButton, verticalExaggeration,
    showMapType, showMapTypeTerrain, showMapTypeLabeledTerrain, showMapTypeStreet, mapType
  } = uiStore;
  const [lavaCoderElt, setLavaCoderElt] = useState<HTMLDivElement | null>(null);
  const mapLabels: Record<LavaMapType, string> = {
    terrain: "Terrain",
    terrainWithLabels: "Labeled",
    street: "Street"
  };
  const [isLatLongMode, setIsLatLongMode] = useState(false);
  const [cursor, setCursor] = useState<string | undefined>();

  const { terrainProvider } = useTerrainProvider();

  const viewer = useCesiumViewer(lavaCoderElt, mapType, terrainProvider);

  const {
    cameraMode, isAnimating, animateToCameraPitch, listenToCameraChange, setCameraMode, setDefaultCameraView, zoomIn,
    zoomOut
  } = useCameraControls({ viewer, initialCameraView, verticalExaggeration });

  const { replaceBaseLayer } = useWorldImagery();

  const { getSelectableEruptionAt, selectVentMarkerAt } = useVentMarkers({ viewer });
  // while true, the pointer cursor replaces the default cursor
  const [isOverVentMarker, setIsOverVentMarker] = useState(false);
  // No marker is clickable while an eruption is underway, and a reset removes the markers.
  useEffect(() => {
    return reaction(
      () => [lavaSimulation.currentEruption, lavaSimulation.resetCount],
      () => setIsOverVentMarker(false)
    );
  }, []);
  useFlagLocations({ viewer });
  useVerticalExaggeration(viewer, verticalExaggeration);

  useHazardZones(viewer, isLatLongMode, verticalExaggeration);

  const clearLatLong = useCallback(() => {
    setIsLatLongMode(false);
    uiStore.clearLatLongPoint();
  }, []);

  // Close the lat/long popup when the worker is reset (e.g., when a new simulation starts)
  useEffect(() => {
    return reaction(
      () => [lavaSimulation.lavaWorker, lavaSimulation.vogWorker],
      () => clearLatLong()
    );
  }, [clearLatLong]);

  useEffect(() => {
    return reaction(
      () => lavaSimulation.resetCount,
      () => clearLatLong()
    );
  }, [clearLatLong]);

  const latLongPopupMode = isLatLongMode && !running
                            ? uiStore.hasLatLongPoint ? "static" : "dynamic"
                            : undefined;

  useElevationData();

  useLavaOverlay(viewer);
  useVog(viewer, verticalExaggeration);
  useShowWindPattern(viewer);

  const {
    isRulerMode, getCursor: getRulerModeCursor, handleClick: handleRulerModeClick,
    handleMouseMove: handleRulerModeMouseMove, toggleRulerMode
  } = useRulerMode({ viewer, verticalExaggeration, animateToCameraPitch, listenToCameraChange, setCursor });
  // Ruler and Lat/Long modes keep their clicks, so a vent marker is only clickable outside them
  const isNormalMode = !isLatLongMode && !isRulerMode;

  // the Ruler button is the only way out of Ruler mode, so leave the mode if an author hides it
  useEffect(() => {
    if (!showRulerButton && isRulerMode) toggleRulerMode();
  }, [isRulerMode, showRulerButton, toggleRulerMode]);

  const handleMouseMove: CartographicEventCallback = useCallback(({ latitude, longitude, elevation, position }) => {
    let _cursor: string | undefined;
    if (isLatLongMode && !uiStore.hasLatLongPoint) _cursor = "crosshair";
    if (isRulerMode) {
      _cursor = getRulerModeCursor(position);
      handleRulerModeMouseMove({ latitude, longitude, elevation, position });
    }
    setCursor(_cursor);
    setIsOverVentMarker(isNormalMode && getSelectableEruptionAt(position) != null);
  }, [getRulerModeCursor, getSelectableEruptionAt, handleRulerModeMouseMove, isLatLongMode, isNormalMode, isRulerMode]);

  const setLatLongPoint = useCallback((latLong: ILatLongElevation) => {
    uiStore.setLatLongPoint(latLong.latitude, latLong.longitude, latLong.elevation);
  }, []);

  const handleClick: CartographicEventCallback = useCallback(({ latitude, longitude, elevation, position }) => {
    const isInHazardZone = lavaSimulation.isPointInHazardZone(latitude, longitude);
    elevation /= verticalExaggeration; // Adjust elevation for vertical exaggeration
    const elevationFeet = Math.round(elevation * kFeetPerMeter);
    // eslint-disable-next-line no-console
    console.log("Clicked at latitude:", round6(latitude), "longitude:", round6(longitude),
                "elevation:", `${Math.round(elevation)}m = ${elevationFeet}ft`,
                "in hazard zone:", isInHazardZone);
    if (isLatLongMode && !uiStore.hasLatLongPoint) {
      uiStore.setLatLongPoint(latitude, longitude, elevation);
      setCursor(undefined);
    }
    if (isRulerMode) {
      handleRulerModeClick({ latitude, longitude, elevation, position });
      setCursor(getRulerModeCursor(position));
    }
    if (isNormalMode) {
      setIsOverVentMarker(selectVentMarkerAt(position));
    }
  }, [getRulerModeCursor, handleRulerModeClick, isLatLongMode, isNormalMode, isRulerMode, selectVentMarkerAt,
      verticalExaggeration]);

  useCesiumMouseEvents(viewer, handleMouseMove, handleClick);

  function toggleCameraMode(mode: CameraMode) {
    setCameraMode(prev => prev === mode ? kDefaultCameraMode : mode);
  }

  function toggleMapType() {
    const availableMapTypes = LavaMapTypes.filter(type => {
      if (type === "terrain" && !showMapTypeTerrain) return false;
      if (type === "terrainWithLabels" && !showMapTypeLabeledTerrain) return false;
      if (type === "street" && !showMapTypeStreet) return false;
      return true;
    });
    const currMapIndex = availableMapTypes.indexOf(mapType);
    const nextMapType = availableMapTypes[(currMapIndex + 1) % availableMapTypes.length];
    uiStore.setMapType(nextMapType);
    replaceBaseLayer(viewer, nextMapType);
  }

  function toggleLatLongMode() {
    setIsLatLongMode(prev => !prev);
    uiStore.clearLatLongPoint();
  }

  const containerStyle: React.CSSProperties = { width, height, margin };
  // the stored cursor is only refreshed when the mouse moves over the globe, so it can outlast its mode
  const modeCursor = isNormalMode ? undefined : cursor;
  const simulationStyle = { cursor: isOverVentMarker ? "pointer" : modeCursor };

  const mapButtonLabel = `Map Type: ${mapLabels[mapType]}`;

  return (
    <div className="lava-coder-view" style={containerStyle}>
      <div
        className={clsx("lava-coder-simulation", cameraMode)}
        ref={elt => setLavaCoderElt(elt)}
        style={simulationStyle}
      />
      <ProgressBar />
      <div className="lava-overlay-controls-left">
        <div className="compass-heading-indicator">
          <CompassHeading viewer={viewer} />
        </div>
        <div className="home-view-controls">
          <LavaIconButton className="lava-icon-button home-view-button" onClick={() => setDefaultCameraView()}>
            <HomeViewIcon />
          </LavaIconButton>
        </div>
        <div className="zoom-controls">
          <LavaIconButton className="lava-icon-button zoom-in-button" onClick={() => zoomIn()}>
            <ZoomInIcon />
          </LavaIconButton>
          <LavaIconButton className="lava-icon-button zoom-out-button" onClick={() => zoomOut()}>
            <ZoomOutIcon />
          </LavaIconButton>
        </div>
        <div className="rotate-pan-controls">
          <LavaIconButton className="lava-icon-button rotate-pitch-button" isActive={cameraMode === "pitch"}
                          onClick={() => toggleCameraMode("pitch")} disabled={isRulerMode}>
            <RotatePitchIcon />
          </LavaIconButton>
          <LavaIconButton className="lava-icon-button rotate-heading-button" isActive={cameraMode === "heading"}
                          onClick={() => toggleCameraMode("heading")}>
            <RotateHeadingIcon />
          </LavaIconButton>
          <LavaIconButton className="lava-icon-button panning-mode-button" isActive={cameraMode === "panning"}
                          onClick={() => toggleCameraMode("panning")}>
            <MoveIcon />
          </LavaIconButton>
        </div>
      </div>
      { isLatLongMode && <VentKey /> }
      <div className="lava-overlay-controls-bottom bottom-left-controls">
        {showLatLongButton && (
          <LavaIconButton className="lat-long-button" width={26} label={"Lat/Long"} isActive={isLatLongMode}
                          onClick={() => toggleLatLongMode()} disabled={isRulerMode || running}>
            <LatLongIcon />
          </LavaIconButton>
        )}
        {showRulerButton && (
          <LavaIconButton className="ruler-button" width={26} label={"Ruler"} isActive={isRulerMode}
                          onClick={() => toggleRulerMode()} disabled={isLatLongMode || isAnimating || running}>
            <RulerIcon />
          </LavaIconButton>
        )}
      </div>
      <div className="lava-overlay-controls-bottom bottom-right-controls">
        {showMapType && (
          <LavaIconButton className="map-type-button" label={mapButtonLabel} onClick={() => toggleMapType()}>
            <MapButtonIcon mapType={mapType} />
          </LavaIconButton>
        )}
      </div>
      <AcresCovered />
      <ConcordAttribution />
      <LatLongPopup viewer={viewer} verticalExaggeration={verticalExaggeration}
                    mode={latLongPopupMode} onSetLatLongPoint={setLatLongPoint} />
      {isRulerMode && <RulerLineLabel viewer={viewer} listenToCameraChange={listenToCameraChange} />}
    </div>
  );
});
