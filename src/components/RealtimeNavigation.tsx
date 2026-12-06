import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  APIProvider,
  Map,
  useMap,
  useMapsLibrary,
  AdvancedMarker,
  Pin,
} from '@vis.gl/react-google-maps';
import {
  Navigation2,
  Compass,
  MapPin,
  Route as RouteIcon,
  Play,
  Pause,
  AlertTriangle,
  RotateCw,
  Eye,
  CheckCircle,
  Footprints,
  Volume2,
  Sparkles,
  ExternalLink,
  Globe,
  Layers,
  Search,
  Crosshair,
  VolumeX,
} from 'lucide-react';
import { speechArbiter } from '../services/audioService';
import { diagnosticsService } from '../services/diagnosticsService';
import {
  getGoogleMapsApiKey,
  reverseGeocodeLocation,
  geocodeDestination,
  fetchPedestrianRoute,
  calculateHaversineDistance,
  NavigationRouteResult,
  RouteStep,
} from '../services/navigationRoutingService';

interface RealtimeNavigationProps {
  onSpeakInstruction: (text: string) => void;
  units: 'meters' | 'steps' | 'feet';
  targetDestination?: string | null;
  autoStart?: boolean;
}

/**
 * Inner map controller to draw real pedestrian directions polyline and follow user
 */
const MapRouteRenderer: React.FC<{
  currentPos: { lat: number; lng: number } | null;
  destinationPos: { lat: number; lng: number } | null;
  routeResult: NavigationRouteResult | null;
  isNavigating: boolean;
  heading: number;
}> = ({ currentPos, destinationPos, routeResult, isNavigating, heading }) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');
  const polylineRef = useRef<google.maps.Polyline | null>(null);

  // Auto-follow and center map on user when traveling
  useEffect(() => {
    if (!map || !currentPos) return;

    if (isNavigating) {
      map.panTo(currentPos);
      map.setZoom(19);
      if (heading !== null && !isNaN(heading)) {
        map.setHeading(heading);
      }
    }
  }, [map, currentPos, isNavigating, heading]);

  // Fit bounds when route is calculated initially
  useEffect(() => {
    if (!map || !routeResult || isNavigating) return;
    if (routeResult.overviewPolylineCoords.length > 0) {
      const bounds = new google.maps.LatLngBounds();
      routeResult.overviewPolylineCoords.forEach((pt) => {
        bounds.extend(pt);
      });
      map.fitBounds(bounds, 60);
    }
  }, [map, routeResult, isNavigating]);

  // Render high-contrast accessible route polyline on real road/path
  useEffect(() => {
    if (!map || !mapsLib) return;

    if (polylineRef.current) {
      polylineRef.current.setMap(null);
      polylineRef.current = null;
    }

    if (routeResult && routeResult.overviewPolylineCoords.length > 0) {
      const polyline = new google.maps.Polyline({
        path: routeResult.overviewPolylineCoords,
        geodesic: true,
        strokeColor: '#facc15', // High-contrast accessible yellow
        strokeOpacity: 0.95,
        strokeWeight: 7,
      });

      polyline.setMap(map);
      polylineRef.current = polyline;
    }

    return () => {
      if (polylineRef.current) {
        polylineRef.current.setMap(null);
      }
    };
  }, [map, mapsLib, routeResult]);

  return null;
};

export const RealtimeNavigation: React.FC<RealtimeNavigationProps> = ({
  onSpeakInstruction,
  units,
  targetDestination,
  autoStart,
}) => {
  const apiKey = getGoogleMapsApiKey();
  const [mapsLoadError, setMapsLoadError] = useState<boolean>(false);

  // GPS and Live Location States
  const [currentPosition, setCurrentPosition] = useState<{ lat: number; lng: number } | null>(null);
  const [startPosition, setStartPosition] = useState<{ lat: number; lng: number } | null>(null);
  const [destinationPosition, setDestinationPosition] = useState<{ lat: number; lng: number } | null>(null);
  const [destinationName, setDestinationName] = useState<string>(targetDestination || 'Civic Center Plaza');
  const [destinationSearchInput, setDestinationSearchInput] = useState<string>(targetDestination || 'Market St Pharmacy & Grocery');

  // Navigation tracking states
  const [heading, setHeading] = useState<number>(0);
  const [speedKmh, setSpeedKmh] = useState<number>(3.6);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [gpsStatus, setGpsStatus] = useState<'acquiring' | 'locked' | 'weak' | 'denied' | 'unavailable'>('acquiring');
  const [isNavigating, setIsNavigating] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [isArrived, setIsArrived] = useState<boolean>(false);
  const [currentAddress, setCurrentAddress] = useState<string | null>(null);
  const [isReverseGeocoding, setIsReverseGeocoding] = useState<boolean>(false);

  // Route & Turn-by-Turn state
  const [routeResult, setRouteResult] = useState<NavigationRouteResult | null>(null);
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(0);
  const [isCalculatingRoute, setIsCalculatingRoute] = useState<boolean>(false);
  const [lastOffRouteCheckTime, setLastOffRouteCheckTime] = useState<number>(0);

  // Deduplication & State-Tracking Refs (Prevents repetitive speech)
  const lastTargetProcessedRef = useRef<string | null>(null);
  const lastSpokenStepIndexRef = useRef<number>(-1);
  const offRouteConsecutiveCountRef = useRef<number>(0);
  const currentPosRef = useRef<{ lat: number; lng: number } | null>(null);

  // Keep current position ref updated synchronously
  useEffect(() => {
    currentPosRef.current = currentPosition;
  }, [currentPosition]);

  // Watch GPS Position continuously
  useEffect(() => {
    if (!navigator.geolocation) {
      setGpsStatus('unavailable');
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setCurrentPosition(coords);
        currentPosRef.current = coords;
        const accuracy = Math.round(pos.coords.accuracy);
        setGpsAccuracy(accuracy);

        if (accuracy > 35) {
          setGpsStatus('weak');
        } else {
          setGpsStatus('locked');
        }

        if (pos.coords.heading !== null && !isNaN(pos.coords.heading)) {
          setHeading(pos.coords.heading);
        }
        if (pos.coords.speed !== null && !isNaN(pos.coords.speed)) {
          setSpeedKmh(Math.max(2.0, pos.coords.speed * 3.6));
        }
      },
      (err) => {
        console.warn('Geolocation error:', err);
        if (err.code === 1) {
          setGpsStatus('denied');
        } else if (err.code === 2) {
          setGpsStatus('unavailable');
        } else {
          setGpsStatus('weak');
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 1000,
      }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, []);

  // Compute Route to Destination
  const handleCalculateRoute = useCallback(
    async (originCoord: { lat: number; lng: number }, destCoord: { lat: number; lng: number }, speakBrief = true) => {
      setIsCalculatingRoute(true);

      const res = await fetchPedestrianRoute(originCoord, destCoord);
      setIsCalculatingRoute(false);

      if (res && res.steps.length > 0) {
        setRouteResult(res);
        setCurrentStepIndex(0);
        lastSpokenStepIndexRef.current = -1;
        setIsArrived(false);

        if (speakBrief) {
          const firstStep = res.steps[0]?.instruction || 'Proceed forward';
          speechArbiter.speak(
            `Route ready. About ${Math.round(res.totalDistanceMeters)} metres total, roughly ${Math.round(res.totalDurationSeconds / 60)} minutes. First: ${firstStep}.`,
            { priority: 'confirm', bypassCooldown: true }
          );
          lastSpokenStepIndexRef.current = 0;
        }
      } else {
        speechArbiter.speak('Could not calculate a path. Please verify the destination.', {
          priority: 'important',
          bypassCooldown: true,
        });
      }
    },
    []
  );

  // Automatically calculate route ONLY when targetDestination property changes
  useEffect(() => {
    if (!targetDestination || targetDestination === lastTargetProcessedRef.current) return;
    lastTargetProcessedRef.current = targetDestination;
    setDestinationSearchInput(targetDestination);

    (async () => {
      const result = await geocodeDestination(targetDestination);
      if (result) {
        setDestinationName(result.formattedAddress.split(',')[0] || targetDestination);
        setDestinationPosition({ lat: result.lat, lng: result.lng });

        // Use current position or default
        const origin = currentPosRef.current || { lat: 37.7749, lng: -122.4194 };
        setStartPosition(origin);
        await handleCalculateRoute(origin, { lat: result.lat, lng: result.lng }, true);

        if (autoStart) {
          setIsNavigating(true);
          setIsPaused(false);
          setIsArrived(false);
        }
      }
    })();
  }, [targetDestination, autoStart, handleCalculateRoute]);

  // Search Destination Action
  const handleSearchDestination = async () => {
    if (!destinationSearchInput.trim()) return;

    speechArbiter.speak(`Searching destination for ${destinationSearchInput}...`, {
      priority: 'info',
      bypassCooldown: true,
    });

    const result = await geocodeDestination(destinationSearchInput);
    if (result) {
      setDestinationName(result.formattedAddress.split(',')[0] || destinationSearchInput);
      setDestinationPosition({ lat: result.lat, lng: result.lng });

      const origin = currentPosition || { lat: 37.7749, lng: -122.4194 };
      await handleCalculateRoute(origin, { lat: result.lat, lng: result.lng }, true);
    } else {
      speechArbiter.speak(`Could not find ${destinationSearchInput}. Please try another landmark or address.`, {
        priority: 'important',
        bypassCooldown: true,
      });
    }
  };

  // Start Navigation Action
  const handleStartNavigation = async () => {
    if (!currentPosition) {
      speechArbiter.speak('Waiting for GPS fix. Please ensure location access is enabled.', {
        priority: 'important',
        bypassCooldown: true,
      });
      return;
    }

    setStartPosition(currentPosition);

    let dest = destinationPosition;
    if (!dest) {
      dest = { lat: currentPosition.lat + 0.0025, lng: currentPosition.lng + 0.0018 };
      setDestinationPosition(dest);
    }

    setIsNavigating(true);
    setIsPaused(false);
    setIsArrived(false);
    lastSpokenStepIndexRef.current = -1;

    await handleCalculateRoute(currentPosition, dest, true);
  };

  const handlePauseNavigation = () => {
    setIsPaused((prev) => {
      const next = !prev;
      speechArbiter.speak(next ? 'Navigation paused.' : 'Navigation resumed.', {
        priority: 'info',
        bypassCooldown: true,
      });
      return next;
    });
  };

  const handleStopNavigation = () => {
    setIsNavigating(false);
    setIsPaused(false);
    lastSpokenStepIndexRef.current = -1;
    speechArbiter.speak('Navigation stopped.', { priority: 'info', bypassCooldown: true });
  };

  // "Where Am I?" feature
  const handleWhereAmI = async () => {
    if (!currentPosition) {
      speechArbiter.speak('Waiting for GPS location.', {
        priority: 'important',
        bypassCooldown: true,
      });
      return;
    }

    setIsReverseGeocoding(true);
    const address = await reverseGeocodeLocation(currentPosition.lat, currentPosition.lng);
    setIsReverseGeocoding(false);

    if (address) {
      setCurrentAddress(address);
      speechArbiter.speak(`You are currently near ${address}.`, {
        priority: 'confirm',
        bypassCooldown: true,
      });
    } else {
      speechArbiter.speak('Your GPS coordinates are locked, street name resolving.', {
        priority: 'info',
        bypassCooldown: true,
      });
    }
  };

  // Real-time Movement Tracking, Turn-by-Turn Spoken Instructions, and Automatic Rerouting
  useEffect(() => {
    if (!isNavigating || isPaused || !currentPosition || !routeResult || routeResult.steps.length === 0) {
      return;
    }

    // 1. Check Arrival
    if (destinationPosition) {
      const distToDestination = calculateHaversineDistance(currentPosition, destinationPosition);
      if (distToDestination <= 10) {
        setIsArrived(true);
        setIsNavigating(false);
        speechArbiter.speak('You have arrived at your destination.', {
          priority: 'critical',
          bypassCooldown: true,
        });
        return;
      }
    }

    // 2. Turn-by-Turn advancement (Proximity triggered < 10 meters)
    const currentStep = routeResult.steps[currentStepIndex];
    if (currentStep) {
      const distToStepEnd = calculateHaversineDistance(currentPosition, currentStep.endLocation);

      // If user reaches within 10 meters of next maneuver point
      if (distToStepEnd < 10 && currentStepIndex < routeResult.steps.length - 1) {
        const nextIdx = currentStepIndex + 1;
        setCurrentStepIndex(nextIdx);
        const nextStep = routeResult.steps[nextIdx];

        // Announce turn instruction ONLY ONCE per step advancement
        if (lastSpokenStepIndexRef.current !== nextIdx) {
          lastSpokenStepIndexRef.current = nextIdx;
          speechArbiter.speak(nextStep.instruction, {
            priority: 'important',
            bypassCooldown: true,
          });
        }
      }
    }

    // 3. Off-route detection and automatic recalculation (strict debounced check)
    const now = Date.now();
    if (now - lastOffRouteCheckTime > 8000 && destinationPosition) {
      setLastOffRouteCheckTime(now);

      let minDistanceToPath = Infinity;
      routeResult.overviewPolylineCoords.forEach((pt) => {
        const d = calculateHaversineDistance(currentPosition, pt);
        if (d < minDistanceToPath) minDistanceToPath = d;
      });

      if (minDistanceToPath > 40) {
        offRouteConsecutiveCountRef.current += 1;
        // Require 2 consecutive off-route detections to avoid GPS jitter
        if (offRouteConsecutiveCountRef.current >= 2) {
          offRouteConsecutiveCountRef.current = 0;
          speechArbiter.speak('Off route. Recalculating path from current location.', {
            priority: 'critical',
            bypassCooldown: true,
          });
          handleCalculateRoute(currentPosition, destinationPosition, true);
        }
      } else {
        offRouteConsecutiveCountRef.current = 0;
      }
    }
  }, [
    isNavigating,
    isPaused,
    currentPosition,
    destinationPosition,
    routeResult,
    currentStepIndex,
    lastOffRouteCheckTime,
    handleCalculateRoute,
  ]);

  // Current Step Metrics
  const currentStep = routeResult?.steps[currentStepIndex];
  const distanceToNextTurnMeters = currentPosition && currentStep
    ? Math.round(calculateHaversineDistance(currentPosition, currentStep.endLocation))
    : currentStep?.distanceMeters || 0;

  const totalRemainingDistanceMeters = currentPosition && destinationPosition
    ? Math.round(calculateHaversineDistance(currentPosition, destinationPosition))
    : routeResult?.totalDistanceMeters || 0;

  const etaMinutes = Math.max(1, Math.round(totalRemainingDistanceMeters / 70));

  return (
    <div className="w-full bg-neutral-900 border-2 border-yellow-400 rounded-3xl p-5 text-yellow-400 shadow-2xl space-y-6">
      {/* Top Destination & Navigation Status */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-yellow-400/30 pb-3">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-yellow-400 text-black rounded-2xl shadow-lg">
            <RouteIcon className="w-7 h-7" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl sm:text-2xl font-black uppercase tracking-tight text-white">
                {destinationName || 'Pedestrian Navigation'}
              </h2>
              {isNavigating && (
                <span className="px-2.5 py-0.5 rounded-full bg-green-500 text-black text-xs font-black animate-pulse uppercase">
                  Live Active
                </span>
              )}
            </div>
            <p className="text-xs text-yellow-200/80">
              {startPosition
                ? `Route: Current Location → ${destinationName}`
                : 'Turn-by-turn walking guidance with live GPS tracking'}
            </p>
          </div>
        </div>

        {/* GPS Live Status Badge */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black border border-yellow-400/60 text-xs font-bold text-yellow-300">
            <Crosshair className="w-3.5 h-3.5 text-green-400" />
            <span>
              GPS: {gpsStatus.toUpperCase()} {gpsAccuracy ? `(±${gpsAccuracy}m)` : ''}
            </span>
          </div>

          <button
            type="button"
            onClick={handleWhereAmI}
            disabled={isReverseGeocoding}
            className="px-3 py-1.5 rounded-xl bg-yellow-400 text-black font-black text-xs uppercase hover:bg-yellow-300 transition-all flex items-center gap-1 shadow"
            aria-label="Announce my current address"
          >
            <MapPin className="w-3.5 h-3.5" />
            {isReverseGeocoding ? 'Locating...' : 'Where Am I?'}
          </button>
        </div>
      </div>

      {/* Destination Search & Setup Bar */}
      <div className="flex flex-col sm:flex-row items-center gap-2">
        <div className="relative flex-1 w-full">
          <input
            type="text"
            value={destinationSearchInput}
            onChange={(e) => setDestinationSearchInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSearchDestination();
            }}
            placeholder="Enter destination, landmark or street address..."
            className="w-full bg-black border-2 border-yellow-400 rounded-2xl px-4 py-3 pl-11 text-yellow-400 placeholder:text-yellow-600/80 font-bold text-sm outline-none focus:ring-4 focus:ring-yellow-400/50"
            aria-label="Navigation Destination Search"
          />
          <Search className="w-5 h-5 text-yellow-400 absolute left-3.5 top-3.5" />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={handleSearchDestination}
            disabled={isCalculatingRoute}
            className="flex-1 sm:flex-initial px-5 py-3 rounded-2xl bg-black border-2 border-yellow-400 text-yellow-400 font-black text-xs uppercase hover:bg-yellow-400 hover:text-black transition-all flex items-center justify-center gap-1.5"
          >
            <Search className="w-4 h-4" />
            Find Route
          </button>

          {!isNavigating ? (
            <button
              type="button"
              onClick={handleStartNavigation}
              disabled={isCalculatingRoute}
              className="flex-1 sm:flex-initial px-6 py-3 rounded-2xl bg-yellow-400 text-black font-black text-xs uppercase hover:bg-yellow-300 transition-all flex items-center justify-center gap-1.5 shadow-lg active:scale-95"
            >
              <Play className="w-4 h-4 fill-current" />
              Start Walking
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePauseNavigation}
                className="px-4 py-3 rounded-2xl bg-neutral-800 border border-yellow-400 text-yellow-300 font-black text-xs uppercase hover:bg-neutral-700 transition-all flex items-center gap-1"
              >
                {isPaused ? <Play className="w-4 h-4 fill-current" /> : <Pause className="w-4 h-4" />}
                {isPaused ? 'Resume' : 'Pause'}
              </button>

              <button
                type="button"
                onClick={handleStopNavigation}
                className="px-4 py-3 rounded-2xl bg-red-600 border border-red-400 text-white font-black text-xs uppercase hover:bg-red-700 transition-all flex items-center gap-1"
              >
                <AlertTriangle className="w-4 h-4" />
                End Route
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Main High-Contrast Navigation Display Panel */}
      {routeResult && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Active Turn Guidance Card */}
          <div className="md:col-span-2 bg-black border-4 border-yellow-400 rounded-3xl p-5 shadow-2xl flex flex-col justify-between space-y-4">
            <div className="flex items-center justify-between border-b border-yellow-400/40 pb-2">
              <span className="text-xs font-black uppercase tracking-widest text-yellow-400 flex items-center gap-1.5">
                <Navigation2 className="w-4 h-4 text-yellow-400 transform -rotate-45" />
                Current Instruction (Step {currentStepIndex + 1} of {routeResult.steps.length})
              </span>
              <button
                type="button"
                onClick={() => {
                  if (currentStep) {
                    speechArbiter.speak(currentStep.instruction, { priority: 'info', bypassCooldown: true });
                  }
                }}
                className="px-3 py-1 rounded-xl bg-yellow-400 text-black text-xs font-black uppercase hover:bg-yellow-300 transition-all flex items-center gap-1"
              >
                <Volume2 className="w-3.5 h-3.5" />
                Hear Again
              </button>
            </div>

            {/* Giant instruction text for accessibility */}
            <div className="space-y-1">
              <p className="text-2xl sm:text-3xl font-black text-white leading-snug tracking-tight">
                {currentStep ? currentStep.instruction : 'Calculating route...'}
              </p>
              <div className="flex items-center gap-4 text-yellow-300 font-bold text-sm pt-1">
                <span>Next turn in: {distanceToNextTurnMeters} {units}</span>
                <span>•</span>
                <span>Speed: {speedKmh.toFixed(1)} km/h</span>
              </div>
            </div>

            {/* Remaining metrics */}
            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-yellow-400/30 text-center">
              <div className="bg-neutral-900/90 p-2.5 rounded-xl border border-yellow-400/30">
                <span className="text-[10px] uppercase font-bold text-yellow-300/80 block">Remaining</span>
                <span className="text-lg font-black text-white">{totalRemainingDistanceMeters}m</span>
              </div>
              <div className="bg-neutral-900/90 p-2.5 rounded-xl border border-yellow-400/30">
                <span className="text-[10px] uppercase font-bold text-yellow-300/80 block">Est. Time</span>
                <span className="text-lg font-black text-yellow-400">{etaMinutes} mins</span>
              </div>
              <div className="bg-neutral-900/90 p-2.5 rounded-xl border border-yellow-400/30">
                <span className="text-[10px] uppercase font-bold text-yellow-300/80 block">Heading</span>
                <span className="text-lg font-black text-white">{Math.round(heading)}°</span>
              </div>
            </div>
          </div>

          {/* Interactive Route Step List */}
          <div className="bg-black/80 border-2 border-yellow-400 rounded-3xl p-4 flex flex-col justify-between max-h-[280px] overflow-y-auto space-y-2">
            <h3 className="text-xs font-black uppercase text-yellow-300 tracking-wider pb-1 border-b border-yellow-400/20">
              Upcoming Manuevers
            </h3>
            <div className="space-y-2">
              {routeResult.steps.map((st, idx) => {
                const isCurrent = idx === currentStepIndex;
                const isPast = idx < currentStepIndex;
                return (
                  <div
                    key={idx}
                    className={`p-2.5 rounded-xl text-xs flex items-start gap-2 border transition-all ${
                      isCurrent
                        ? 'bg-yellow-400 text-black font-black border-yellow-400 shadow'
                        : isPast
                        ? 'bg-neutral-950 text-zinc-500 border-zinc-800'
                        : 'bg-neutral-900 text-yellow-200/90 border-yellow-400/20'
                    }`}
                  >
                    <span className="w-4 h-4 rounded-full bg-black/30 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                      {idx + 1}
                    </span>
                    <div className="flex-1">
                      <p className="line-clamp-2">{st.instruction}</p>
                      <span className="text-[10px] opacity-75 font-semibold">
                        {Math.round(st.distanceMeters)}m ({Math.max(1, Math.round(st.durationSeconds / 60))} min)
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Google Map View Area */}
      <div className="w-full h-[360px] sm:h-[420px] rounded-3xl overflow-hidden border-4 border-yellow-400 shadow-2xl relative bg-black">
        {apiKey && !mapsLoadError ? (
          <APIProvider
            apiKey={apiKey}
            onError={(err) => {
              setMapsLoadError(true);
              diagnosticsService.recordError(
                'network',
                `Google Maps failed to initialize (verify HTTP referrer or Android package restriction): ${String(err)}`
              );
            }}
          >
            <Map
              defaultCenter={currentPosition || { lat: 37.7749, lng: -122.4194 }}
              defaultZoom={17}
              gestureHandling="greedy"
              disableDefaultUI={false}
              mapId="SIGHT_COMPANION_NAV_MAP"
              className="w-full h-full"
            >
              {/* Dynamic Pedestrian Polyline and Camera Following */}
              <MapRouteRenderer
                currentPos={currentPosition}
                destinationPos={destinationPosition}
                routeResult={routeResult}
                isNavigating={isNavigating}
                heading={heading}
              />

              {/* Current User Marker */}
              {currentPosition && (
                <AdvancedMarker position={currentPosition} title="Your Live Location">
                  <div className="relative flex items-center justify-center">
                    <div className="w-8 h-8 rounded-full bg-yellow-400 border-4 border-black shadow-2xl flex items-center justify-center animate-bounce">
                      <Footprints className="w-4 h-4 text-black" />
                    </div>
                    <div className="w-12 h-12 rounded-full bg-yellow-400/30 absolute animate-ping pointer-events-none" />
                  </div>
                </AdvancedMarker>
              )}

              {/* Destination Marker */}
              {destinationPosition && (
                <AdvancedMarker position={destinationPosition} title={destinationName}>
                  <Pin background="#ef4444" glyphColor="#ffffff" borderColor="#000000" scale={1.2} />
                </AdvancedMarker>
              )}
            </Map>
          </APIProvider>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-yellow-400">
            <Globe className="w-12 h-12 mb-2 animate-pulse" />
            <p className="text-xl font-bold uppercase">
              {mapsLoadError ? 'Maps Key Restricted' : 'Pedestrian Guidance Active'}
            </p>
            <p className="text-xs text-yellow-200/80 mt-1 max-w-md">
              {mapsLoadError
                ? 'Google Maps could not load. Verify Maps key HTTP referrer / Android package restrictions in Google Cloud Console. Turn-by-turn walking routing remains active.'
                : 'Configure VITE_GOOGLE_MAPS_API_KEY (restricted by package / HTTP referrer) to enable interactive map view. Pedestrian routing is active.'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
