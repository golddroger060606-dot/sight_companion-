import { speechArbiter } from '../audioService';

const STORAGE_KEY = 'sight_camera_last_host';

export class CameraDiscovery {
  public static getLastKnownHost(): string | null {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  }

  public static saveHost(host: string) {
    try {
      localStorage.setItem(STORAGE_KEY, host);
    } catch {}
  }

  /**
   * Tests if an IP host is a valid SightCam by fetching /status
   */
  private static async testHost(host: string, timeoutMs = 800): Promise<boolean> {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const res = await fetch(`http://${host}/status`, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        if (data && data.device === 'sightcam') {
          return true;
        }
      }
    } catch {}
    return false;
  }

  /**
   * Discovers camera without requiring typing by blind user:
   * a. Try last known host
   * b. Try 192.168.4.1 (camera Wi-Fi mode)
   * c. Try sightcam.local
   * d. Scan hotspot subnet (/24)
   * e. If fail, speak prompt and return null (for manual helper entry)
   */
  public static async discoverCamera(onProgress?: (msg: string) => void): Promise<string | null> {
    const candidates: string[] = [];

    // a. Last known host
    const lastHost = this.getLastKnownHost();
    if (lastHost) candidates.push(lastHost);

    // b. Camera Wi-Fi mode IP
    candidates.push('192.168.4.1');

    // c. mDNS local name
    candidates.push('sightcam.local');

    if (onProgress) onProgress('Searching for camera...');

    for (const host of candidates) {
      if (await this.testHost(host, 1000)) {
        this.saveHost(host);
        return host;
      }
    }

    // d. Scan subnet (/24) derived from gateway or common hotspot range (e.g. 192.168.137.x or 192.168.43.x)
    const baseSubnets = ['192.168.43', '192.168.137', '192.168.1', '10.0.0'];
    for (const subnet of baseSubnets) {
      if (onProgress) onProgress(`Scanning network ${subnet}.x...`);
      // Parallel batch scanning of 1 to 254
      const batchSize = 32;
      for (let i = 1; i < 255; i += batchSize) {
        const promises: Promise<string | null>[] = [];
        for (let j = i; j < Math.min(255, i + batchSize); j++) {
          const ip = `${subnet}.${j}`;
          promises.push(
            this.testHost(ip, 400).then((valid) => (valid ? ip : null))
          );
        }
        const results = await Promise.all(promises);
        const found = results.find((ip) => ip !== null);
        if (found) {
          this.saveHost(found);
          return found;
        }
      }
    }

    // e. All failed -> Speak message
    speechArbiter.speak('Camera not found. Check that the camera is on and connected to your phone\'s hotspot.', {
      priority: 'critical',
      bypassCooldown: true,
    });

    return null;
  }
}
