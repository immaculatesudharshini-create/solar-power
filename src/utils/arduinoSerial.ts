/**
 * Web Serial API helper for communicating with an Arduino Uno R3 over USB.
 * Supported in Chromium-based desktop browsers (Google Chrome, Microsoft Edge).
 *
 * Protocol (9600 baud, newline-terminated ASCII):
 *   Website -> Arduino:
 *     WARN_1H\n   Turns the warning LED ON for 60 seconds (non-blocking millis())
 *     LED_OFF\n   Turns the warning LED OFF immediately
 *     PING\n      Health check
 *   Arduino -> Website:
 *     ACK:READY
 *     ACK:LED_ON
 *     ACK:LED_OFF
 *     ACK:PONG
 */

interface SerialPortLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
}

interface NavigatorWithSerial extends Navigator {
  serial?: {
    requestPort(): Promise<SerialPortLike>;
  };
}

export type ArduinoMessageHandler = (message: string) => void;

export function isWebSerialSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  return Boolean((navigator as NavigatorWithSerial).serial);
}

class ArduinoSerialController {
  private port: SerialPortLike | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private reading = false;
  private encoder = new TextEncoder();
  private decoder = new TextDecoder();
  private onMessage: ArduinoMessageHandler | null = null;
  private onDisconnect: (() => void) | null = null;

  public get connected(): boolean {
    return this.port !== null && this.writer !== null;
  }

  public async connect(
    onMessage: ArduinoMessageHandler,
    onDisconnect: () => void,
    baudRate = 9600,
  ): Promise<void> {
    if (!isWebSerialSupported()) {
      throw new Error(
        'Web Serial API is not supported in this browser. Please open SolarPulse AI in Google Chrome or Microsoft Edge.',
      );
    }

    if (this.connected) {
      return;
    }

    const serial = (navigator as NavigatorWithSerial).serial!;
    let selectedPort: SerialPortLike;
    try {
      selectedPort = await serial.requestPort();
    } catch (err) {
      if (err instanceof Error && err.name === 'NotFoundError') {
        throw new Error('No Arduino port selected. Connection cancelled.');
      }
      throw new Error(
        err instanceof Error
          ? `Serial permission denied or failed: ${err.message}`
          : 'Serial permission denied or cancelled.',
      );
    }

    try {
      await selectedPort.open({ baudRate });
    } catch (err) {
      throw new Error(
        err instanceof Error
          ? `Could not open serial port (${err.message}). Close Arduino IDE Serial Monitor and try again.`
          : 'Could not open serial port. Make sure no other app is using it.',
      );
    }

    this.port = selectedPort;
    this.onMessage = onMessage;
    this.onDisconnect = onDisconnect;

    if (selectedPort.writable) {
      this.writer = selectedPort.writable.getWriter();
    }

    if (selectedPort.readable) {
      this.reading = true;
      void this.startReadLoop(selectedPort.readable);
    }
  }

  private async startReadLoop(readable: ReadableStream<Uint8Array>): Promise<void> {
    let buffer = '';
    try {
      const reader = readable.getReader();
      this.reader = reader;

      while (this.reading) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          buffer += this.decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? '';
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (line && this.onMessage) {
              this.onMessage(line);
            }
          }
        }
      }
    } catch {
      // Port likely unplugged or closed unexpectedly
    } finally {
      if (this.reader) {
        try {
          this.reader.releaseLock();
        } catch {
          // ignore
        }
        this.reader = null;
      }
      if (this.reading) {
        // Unexpected disconnect
        await this.disconnect();
        this.onDisconnect?.();
      }
    }
  }

  public async sendCommand(command: 'WARN_1H' | 'LED_OFF' | 'PING'): Promise<boolean> {
    if (!this.writer) return false;
    try {
      await this.writer.write(this.encoder.encode(`${command}\n`));
      return true;
    } catch {
      return false;
    }
  }

  public async disconnect(): Promise<void> {
    this.reading = false;

    if (this.reader) {
      try {
        await this.reader.cancel();
      } catch {
        // ignore
      }
      try {
        this.reader.releaseLock();
      } catch {
        // ignore
      }
      this.reader = null;
    }

    if (this.writer) {
      try {
        this.writer.releaseLock();
      } catch {
        // ignore
      }
      this.writer = null;
    }

    if (this.port) {
      try {
        await this.port.close();
      } catch {
        // ignore
      }
      this.port = null;
    }
  }
}

export const arduinoSerial = new ArduinoSerialController();
