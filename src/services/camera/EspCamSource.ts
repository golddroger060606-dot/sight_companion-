import { CameraSource, CameraStatus, CameraState } from './types';

export type CaptureMethod = 'poll' | 'stream';

export class EspCamSource implements CameraSource {
  private host: string;
  private method: CaptureMethod;
  private currentState: CameraState = 'stopped';
  private lastFrame: ImageBitmap | null = null;
  private lastFrameTimestamp = 0;
  private battery: number | null = null;
  private rssi: number | null = null;
  private resolution = '640x480';
  private fps = 0;
  private frameCount = 0;
  private fpsTimer: ReturnType<typeof setInterval> | null = null;
  private healthTimer: ReturnType<typeof setInterval> | null = null;
  private statusTimer: ReturnType<typeof setTimeout> | null = null;
  private connectionStartedAt = 0;
  private isRunning = false;
  private abortController: AbortController | null = null;
  public onStateChange?: (state: CameraState) => void;

  constructor(host = '192.168.4.1', method: CaptureMethod = 'poll') {
    this.host = host;
    this.method = method;
  }

  public setHost(host: string) {
    this.host = host;
  }

  public setMethod(method: CaptureMethod) {
    this.method = method;
    if (this.isRunning) {
      this.restart();
    }
  }

  public getHost(): string {
    return this.host;
  }

  private setState(state: CameraState) {
    if (this.currentState !== state) {
      this.currentState = state;
      if (this.onStateChange) {
        this.onStateChange(state);
      }
    }
  }

  private async restart() {
    await this.stop();
    await this.start();
  }

  async start(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    this.connectionStartedAt = Date.now();
    this.lastFrameTimestamp = 0;
    this.setState('connecting');
    this.abortController = new AbortController();

    // Start status polling
    this.startStatusPolling();
    this.startHealthMonitor();

    if (this.method === 'poll') {
      this.startPollLoop();
    } else {
      this.startStreamLoop();
    }
  }

  async stop(): Promise<void> {
    this.isRunning = false;
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    if (this.statusTimer) {
      clearTimeout(this.statusTimer);
      this.statusTimer = null;
    }
    if (this.fpsTimer) {
      clearInterval(this.fpsTimer);
      this.fpsTimer = null;
    }
    if (this.healthTimer) {
      clearInterval(this.healthTimer);
      this.healthTimer = null;
    }
    if (this.lastFrame) {
      this.lastFrame.close();
      this.lastFrame = null;
    }
    this.lastFrameTimestamp = 0;
    this.setState('stopped');
  }

  private startStatusPolling() {
    const pollStatus = async () => {
      if (!this.isRunning) return;
      try {
        const res = `http://${this.host}/status`;
        const response = await fetch(res, { signal: this.abortController?.signal });
        if (response.ok) {
          const data = await response.json();
          if (data && data.device === 'sightcam') {
            this.battery = typeof data.battery === 'number' ? data.battery : null;
            this.rssi = typeof data.rssi === 'number' ? data.rssi : null;
          }
        }
      } catch {
        // ignore status check errors
      }
      if (this.isRunning) {
        this.statusTimer = setTimeout(pollStatus, 5000);
      }
    };
    pollStatus();
  }

  private startHealthMonitor() {
    this.healthTimer = setInterval(() => {
      if (!this.isRunning) return;
      const age = this.lastFrameTimestamp
        ? Date.now() - this.lastFrameTimestamp
        : Date.now() - this.connectionStartedAt;
      if (age > 3000) {
        this.setState('lost');
      } else if (age > 1500) {
        this.setState('stale');
      } else if (
        this.lastFrameTimestamp > 0 &&
        (this.currentState === 'stale' || this.currentState === 'lost' || this.currentState === 'connecting')
      ) {
        this.setState('connected');
      }
    }, 500);

    // FPS counter
    let lastCount = 0;
    this.fpsTimer = setInterval(() => {
      this.fps = this.frameCount - lastCount;
      lastCount = this.frameCount;
    }, 1000);
  }

  private async startPollLoop() {
    let backoff = 100;
    while (this.isRunning) {
      const startTime = performance.now();
      try {
        const url = `http://${this.host}/capture?t=${Date.now()}`;
        const response = await fetch(url, { signal: this.abortController?.signal });
        if (!response.ok) throw new Error(`HTTP error ${response.status}`);
        
        const blob = await response.blob();
        const bitmap = await createImageBitmap(blob);
        this.resolution = `${bitmap.width}x${bitmap.height}`;

        // Always keep only the NEWEST frame, drop stale / backlog
        if (this.lastFrame) {
          this.lastFrame.close();
        }
        this.lastFrame = bitmap;
        this.lastFrameTimestamp = Date.now();
        this.frameCount++;
        backoff = 100; // reset backoff on success

        if (this.currentState !== 'connected') {
          this.setState('connected');
        }
      } catch (e: any) {
        if (e.name === 'AbortError') break;
        console.warn('ESP32 poll capture warning:', e);
        backoff = Math.min(backoff * 1.5, 3000);
      }

      // Target ~8-10 fps (~100-125ms per frame loop)
      const elapsed = performance.now() - startTime;
      const delay = Math.max(10, 110 - elapsed);
      if (this.isRunning && delay > 0) {
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  }

  private async startStreamLoop() {
    let backoff = 500;
    while (this.isRunning) {
      try {
        const url = `http://${this.host}:81/stream`;
        const response = await fetch(url, { signal: this.abortController?.signal });
        if (!response.ok) throw new Error(`Stream HTTP error ${response.status}`);
        
        const reader = response.body?.getReader();
        if (!reader) throw new Error('No reader from stream');

        const decoder = new TextDecoder();
        let buffer = new Uint8Array(0);

        this.setState('connected');
        backoff = 500;

        while (this.isRunning) {
          const { value, done } = await reader.read();
          if (done) break;
          if (!value) continue;

          // Append to buffer and search for JPEG start/end (SOI: 0xFFD8, EOI: 0xFFD9)
          const newBuffer = new Uint8Array(buffer.length + value.length);
          newBuffer.set(buffer);
          newBuffer.set(value, buffer.length);
          buffer = newBuffer;

          let soi = -1;
          let eoi = -1;

          for (let i = 0; i < buffer.length - 1; i++) {
            if (buffer[i] === 0xff && buffer[i + 1] === 0xd8) {
              soi = i;
            }
            if (buffer[i] === 0xff && buffer[i + 1] === 0xd9 && soi !== -1) {
              eoi = i + 2;
              break;
            }
          }

          if (soi !== -1 && eoi !== -1) {
            const jpegData = buffer.slice(soi, eoi);
            buffer = buffer.slice(eoi); // Keep remainder, drop old backlog

            const blob = new Blob([jpegData], { type: 'image/jpeg' });
            const bitmap = await createImageBitmap(blob);
            this.resolution = `${bitmap.width}x${bitmap.height}`;

            if (this.lastFrame) {
              this.lastFrame.close();
            }
            this.lastFrame = bitmap;
            this.lastFrameTimestamp = Date.now();
            this.frameCount++;
          }
        }
      } catch (e: any) {
        if (e.name === 'AbortError') break;
        console.warn('ESP32 stream warning:', e);
        this.setState('stale');
        await new Promise((r) => setTimeout(r, backoff));
        backoff = Math.min(backoff * 1.5, 5000);
      }
    }
  }

  getFrame(): ImageBitmap | null {
    return this.lastFrame;
  }

  status(): CameraStatus {
    const age = this.lastFrameTimestamp ? Date.now() - this.lastFrameTimestamp : 9999;
    return {
      state: this.currentState,
      fps: this.fps,
      lastFrameAgeMs: age,
      resolution: this.resolution,
      battery: this.battery,
      rssi: this.rssi,
    };
  }
}
