export interface GoogleLatLngLiteral {
  lat: number;
  lng: number;
}

export interface GoogleLatLngPoint {
  lat(): number;
  lng(): number;
}

export interface GoogleMapBounds {
  getNorthEast(): GoogleLatLngPoint;
  getSouthWest(): GoogleLatLngPoint;
  contains(position: GoogleLatLngLiteral): boolean;
  extend(position: GoogleLatLngLiteral): GoogleMapBounds;
}

export interface GoogleMapInstance {
  fitBounds(bounds: GoogleMapBounds, padding?: number): void;
  getBounds(): GoogleMapBounds | undefined;
  getZoom(): number | undefined;
  setZoom(zoom: number): void;
  panTo(position: GoogleLatLngLiteral): void;
  getDiv(): HTMLElement;
  getProjection(): { fromLatLngToContainerPixel(position: GoogleLatLngLiteral | GoogleLatLngPoint): { x: number; y: number } | null } | undefined;
  addListener(eventName: string, listener: () => void): { remove(): void };
}

export interface GoogleMarker {
  setMap(map: GoogleMapInstance | null): void;
  addListener(eventName: string, listener: () => void): { remove(): void };
}

export interface GoogleInfoWindow {
  open(options: { map: GoogleMapInstance; anchor: GoogleMarker }): void;
}

export interface GoogleMapsApi {
  Map: new (container: HTMLElement, options: Record<string, unknown>) => GoogleMapInstance;
  Marker: new (options: Record<string, unknown>) => GoogleMarker;
  InfoWindow: new (options: { content: HTMLElement }) => GoogleInfoWindow;
  LatLngBounds: new () => GoogleMapBounds;
  LatLng: new (lat: number, lng: number) => GoogleLatLngPoint;
  SymbolPath: { CIRCLE: string };
  event: { clearInstanceListeners(instance: object): void; trigger(instance: object, eventName: string): void };
}

interface GoogleWindow extends Window {
  google?: { maps?: GoogleMapsApi };
  __realtiqGoogleMapsSdkReady?: () => void;
}

let sdkPromise: Promise<GoogleMapsApi> | null = null;
const sdkCallbackName = '__realtiqGoogleMapsSdkReady';
const sdkLoadTimeoutMs = 30_000;

const isGoogleMapsReady = (maps: GoogleMapsApi | undefined): maps is GoogleMapsApi =>
  Boolean(maps && typeof maps.Map === 'function' && typeof maps.Marker === 'function' && typeof maps.LatLngBounds === 'function');

export const googleMapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim() ?? '';

export const loadGoogleMapsSdk = (): Promise<GoogleMapsApi> => {
  const browser = window as GoogleWindow;
  if (sdkPromise) return sdkPromise;
  const loadedMaps = browser.google?.maps;
  if (isGoogleMapsReady(loadedMaps)) return Promise.resolve(loadedMaps);
  if (!googleMapsApiKey) return Promise.reject(new Error('Google Maps is not available on this website right now.'));

  sdkPromise = new Promise<GoogleMapsApi>((resolve, reject) => {
    let script = document.getElementById('realtiq-google-maps-sdk') as HTMLScriptElement | null;
    if (script && new URL(script.src, window.location.href).searchParams.get('callback') !== sdkCallbackName) {
      script.remove();
      script = null;
    }
    const isExisting = Boolean(script);
    script ??= document.createElement('script');
    let timeoutId = 0;
    let settled = false;
    const cleanup = () => {
      window.clearTimeout(timeoutId);
      script?.removeEventListener('error', failToLoad);
      if (browser[sdkCallbackName] === complete) delete browser[sdkCallbackName];
    };
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      script?.remove();
      reject(error);
    };
    const failToLoad = () => fail(new Error('Google Maps could not be loaded.'));
    const complete = () => {
      const maps = browser.google?.maps;
      if (!isGoogleMapsReady(maps)) {
        fail(new Error('Google Maps could not be initialized.'));
        return;
      }
      if (settled) return;
      settled = true;
      cleanup();
      resolve(maps);
    };
    browser[sdkCallbackName] = complete;
    script.addEventListener('error', failToLoad, { once: true });
    timeoutId = window.setTimeout(() => fail(new Error('Google Maps took too long to initialize.')), sdkLoadTimeoutMs);
    if (!isExisting) {
      script.id = 'realtiq-google-maps-sdk';
      script.async = true;
      script.defer = true;
      script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(googleMapsApiKey)}&loading=async&callback=${sdkCallbackName}&v=weekly`;
      document.head.appendChild(script);
    }
  }).catch((error: unknown) => {
    sdkPromise = null;
    throw error;
  });
  return sdkPromise;
};

