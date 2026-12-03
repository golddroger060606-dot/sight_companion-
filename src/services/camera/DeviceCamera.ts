import { CameraSource, CameraStatus, CameraState } from './types';
import { speechArbiter } from '../audioService';

export class DeviceCamera implements CameraSource {
  private videoEl: HTMLVideoElement | null = null;
  private canvasEl: HTMLCanvasElement | null = null;
  private stream: MediaStream | null = null;
  private currentState: CameraState = 'stopped';
  private lastFrame: ImageBitmap | null = null;
  private lastFrameTimestamp = 0;
  private frameCount = 0;
  private fps = 0;
  private fpsTimer: any = null;
  public onStateChange?: (state: CameraState) => void;

  private setState(state: CameraState) {
    if (this.currentState !== state) {
      this.currentState = state;
      if (this.onStateChange) {
        this.onStateChange(state);
      }
    }
  }

  public getHost(): string {
    return 'phone-local';
  }

  async start(): Promise<void> {
    if (this.currentState === 'connected' || this.currentState === 'connecting') return;
    this.setState('connecting');

    try {
      // Enumerate devices to check if external camera is preferred
      if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoDevices = devices.filter((d) => d.kind === 'videoinput');
        
        let selectedFacing: MediaTrackConstraints = { facingMode: 'environment' };
        let hasExternal = videoDevices.some(
          (d) => !d.label.toLowerCase().includes('facetime') && !d.label.toLowerCase().includes('built-in') && !d.label.toLowerCase().includes('integrated')
        );

        if (!hasExternal && videoDevices.length <= 1) {
          // Speak "Testing camera only" if only built-in camera found
          speechArbiter.speak('Testing camera only', { priority: 'ambient' });
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          video: { ...selectedFacing, width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });

        this.stream = stream;
        this.videoEl = document.createElement('video');
        this.videoEl.srcObject = stream;
        this.videoEl.playsInline = true;
        this.videoEl.muted = true;
        await this.videoEl.play();

        this.canvasEl = document.createElement('canvas');
        this.canvasEl.width = 640;
        this.canvasEl.height = 480;

        this.setState('connected');
        this.startCaptureLoop();
      } else {
        throw new Error('MediaDevices not supported');
      }
    } catch (e) {
      console.error('DeviceCamera start error:', e);
      this.setState('error');
    }
  }

  async stop(): Promise<void> {
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
      this.videoEl = null;
    }
    if (this.fpsTimer) {
      clearInterval(this.fpsTimer);
      this.fpsTimer = null;
    }
    if (this.lastFrame) {
      this.lastFrame.close();
      this.lastFrame = null;
    }
    this.lastFrameTimestamp = 0;
    this.setState('stopped');
  }

  private startCaptureLoop() {
    let lastFpsCalc = Date.now();
    let framesCounted = 0;

    const capture = async () => {
      if (this.currentState !== 'connected' || !this.videoEl || !this.canvasEl) return;

      try {
        if (this.videoEl.readyState >= 2 && this.videoEl.videoWidth > 0) {
          this.canvasEl.width = this.videoEl.videoWidth;
          this.canvasEl.height = this.videoEl.videoHeight;
          const ctx = this.canvasEl.getContext('2d');
          if (ctx) {
            ctx.drawImage(this.videoEl, 0, 0);
            const nextBitmap = await createImageBitmap(this.canvasEl);
            if (this.lastFrame) {
              this.lastFrame.close();
            }
            this.lastFrame = nextBitmap;
            this.lastFrameTimestamp = Date.now();
            framesCounted++;
          }
        }
      } catch (e) {
        // ignore frame capture glitch
      }

      const now = Date.now();
      if (now - lastFpsCalc >= 1000) {
        this.fps = framesCounted;
        framesCounted = 0;
        lastFpsCalc = now;
      }

      if (this.currentState === 'connected') {
        requestAnimationFrame(capture);
      }
    };

    requestAnimationFrame(capture);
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
      resolution: this.videoEl ? `${this.videoEl.videoWidth}x${this.videoEl.videoHeight}` : '0x0',
    };
  }
}
