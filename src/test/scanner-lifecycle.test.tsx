import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScanCamera, CameraScannerDialog } from "@/components/pos/CameraScanner";
import { MobileScannerDialog } from "@/components/pos/MobileScanner";
import { usePeerScanner } from "@/hooks/use-peer-scanner";

const mocks = vi.hoisted(() => ({
  peers: [] as FakePeer[],
  decode: vi.fn(),
  recognize: vi.fn(),
  terminate: vi.fn(),
  beep: vi.fn(),
}));

class Events {
  handlers = new Map<string, ((...args: unknown[]) => void)[]>();
  on(event: string, handler: (...args: unknown[]) => void) {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]);
  }
  emit(event: string, ...args: unknown[]) {
    this.handlers.get(event)?.forEach((handler) => handler(...args));
  }
}
class FakeConnection extends Events {
  open = false;
  send = vi.fn();
  close = vi.fn(() => {
    this.open = false;
    this.emit("close");
  });
  start() {
    this.open = true;
    this.emit("open");
  }
}
class FakePeer extends Events {
  destroyed = false;
  disconnected = false;
  connections: FakeConnection[] = [];
  reconnect = vi.fn(() => {
    this.disconnected = false;
    this.emit("open");
  });
  destroy = vi.fn(() => {
    this.destroyed = true;
  });
  constructor() {
    super();
    mocks.peers.push(this);
  }
  connect() {
    const connection = new FakeConnection();
    this.connections.push(connection);
    return connection;
  }
}

vi.mock("peerjs", () => ({ Peer: FakePeer }));
vi.mock("@/lib/pos/sound", () => ({ playScannerBeep: mocks.beep }));
vi.mock("@zxing/browser", () => ({
  BrowserMultiFormatReader: class {
    decodeFromCanvas = mocks.decode;
  },
}));
vi.mock("tesseract.js", () => ({
  PSM: { SINGLE_LINE: "7" },
  createWorker: vi.fn(async () => ({
    setParameters: vi.fn(),
    recognize: mocks.recognize,
    terminate: mocks.terminate,
  })),
}));

async function flush() {
  await act(async () => {
    await vi.dynamicImportSettled();
  });
}
function latestPeer() {
  const peer = mocks.peers.at(-1);
  if (!peer) throw new Error("Peer not created");
  return peer;
}

/** A working camera whose every frame decodes to the same barcode. */
function mockCameraStream() {
  const stop = vi.fn();
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: async () => ({ getTracks: () => [{ stop }] }) },
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  for (const [property, value] of Object.entries({
    readyState: 2,
    videoWidth: 1280,
    videoHeight: 720,
    clientWidth: 640,
    clientHeight: 360,
  })) {
    vi.spyOn(HTMLVideoElement.prototype, property as "videoWidth", "get").mockReturnValue(value);
  }
  return stop;
}

beforeEach(() => {
  vi.useFakeTimers();
  mocks.peers.length = 0;
  mocks.decode.mockReset().mockReturnValue({ getText: () => "123456" });
  mocks.recognize.mockReset().mockResolvedValue({ data: { text: "654321" } });
  mocks.terminate.mockReset().mockResolvedValue(undefined);
  mocks.beep.mockClear();
  vi.stubGlobal("crypto", {
    randomUUID: () =>
      `00000000-0000-4000-8000-${String(Math.random()).slice(2).padEnd(12, "0").slice(0, 12)}`,
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("cashier-owned pairing", () => {
  it("keeps the peer and connection alive when the QR dialog closes and uses the latest cashier callback", async () => {
    const oldCallback = vi.fn(() => ({ ok: true, message: "added" }));
    const newCallback = vi.fn(() => ({ ok: false, message: "الكود غير مسجل" }));
    const hook = renderHook(({ callback }) => usePeerScanner("host", true, "", callback), {
      initialProps: { callback: oldCallback },
    });
    await flush();
    const peer = latestPeer();
    const connection = new FakeConnection();
    act(() => {
      peer.emit("open");
      peer.emit("connection", connection);
      connection.start();
    });
    const ui = render(
      <MobileScannerDialog
        peerId={hook.result.current.peerId}
        connected={hook.result.current.connected}
        status={hook.result.current.status}
        onStart={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "ربط موبايل كسكانر" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(peer.destroy).not.toHaveBeenCalled();
    expect(connection.open).toBe(true);
    hook.rerender({ callback: newCallback });
    act(() => connection.emit("data", { type: "scan", id: "scan-1", code: "999999" }));
    expect(newCallback).toHaveBeenCalledWith("999999");
    expect(oldCallback).not.toHaveBeenCalled();
    expect(connection.send).toHaveBeenCalledWith({
      type: "result",
      id: "scan-1",
      ok: false,
      message: "الكود غير مسجل",
    });
    ui.unmount();
    hook.unmount();
    expect(peer.destroy).toHaveBeenCalledOnce();
  });

  it("acknowledges retries across replacement connections without adding a product twice", async () => {
    const callback = vi.fn(() => ({ ok: true, message: "added" }));
    renderHook(() => usePeerScanner("host", true, "", callback));
    await flush();
    const peer = latestPeer();
    const first = new FakeConnection();
    act(() => {
      peer.emit("connection", first);
      first.start();
      first.emit("data", { type: "scan", id: "same-id", code: "123456" });
      first.close();
    });
    const second = new FakeConnection();
    act(() => {
      peer.emit("connection", second);
      second.start();
      second.emit("data", { type: "scan", id: "same-id", code: "123456" });
    });
    expect(callback).toHaveBeenCalledOnce();
    expect(second.send).toHaveBeenCalledWith({
      type: "result",
      id: "same-id",
      ok: true,
      message: "added",
    });
  });

  it("beeps on the cashier when an unregistered code arrives from the phone", async () => {
    const callback = vi.fn(() => ({ ok: false, message: "الكود غير مسجل" }));
    renderHook(() => usePeerScanner("host", true, "", callback));
    await flush();
    const connection = new FakeConnection();
    act(() => {
      latestPeer().emit("connection", connection);
      connection.start();
      connection.emit("data", { type: "scan", id: "scan-9", code: "999999" });
    });
    expect(callback).toHaveBeenCalledWith("999999");
    expect(connection.send).toHaveBeenCalledWith({
      type: "result",
      id: "scan-9",
      ok: false,
      message: "الكود غير مسجل",
    });
    expect(mocks.beep).toHaveBeenCalledOnce();
  });

  it("beeps on the phone when the computer says the code is not registered", async () => {
    const hook = renderHook(() =>
      usePeerScanner("phone", true, "pos-00000000-0000-4000-8000-000000000000"),
    );
    await flush();
    const peer = latestPeer();
    act(() => peer.emit("open"));
    const connection = peer.connections[0];
    if (!connection) throw new Error("Missing phone connection");
    act(() => connection.start());
    act(() => hook.result.current.sendCode("999999"));
    const packet = connection.send.mock.calls[0]?.[0] as { id: string } | undefined;
    if (!packet) throw new Error("Missing scan packet");
    mocks.beep.mockClear();
    act(() =>
      connection.emit("data", {
        type: "result",
        id: packet.id,
        ok: false,
        message: "الكود غير مسجل",
      }),
    );
    expect(hook.result.current.feedback).toBe("الكود غير مسجل");
    expect(mocks.beep).toHaveBeenCalledOnce();
  });

  it("automatically reconnects the phone and resends an unacknowledged scan", async () => {
    const hook = renderHook(() =>
      usePeerScanner("phone", true, "pos-00000000-0000-4000-8000-000000000000"),
    );
    await flush();
    const peer = latestPeer();
    act(() => peer.emit("open"));
    const first = peer.connections[0];
    if (!first) throw new Error("Missing phone connection");
    act(() => first.start());
    act(() => hook.result.current.sendCode("123456"));
    const packet = first.send.mock.calls[0]?.[0] as { id: string } | undefined;
    if (!packet) throw new Error("Missing scan packet");
    act(() => first.close());
    await act(async () => vi.advanceTimersByTimeAsync(3000));
    const next = peer.connections.at(-1);
    if (!next || next === first) throw new Error("No reconnection");
    act(() => next.start());
    expect(hook.result.current.connected).toBe(true);
    expect(next.send).toHaveBeenCalledWith(packet);
    act(() =>
      next.emit("data", { type: "result", id: packet.id, ok: false, message: "الكود غير مسجل" }),
    );
    expect(hook.result.current.feedback).toBe("الكود غير مسجل");
  });

  it("preserves a slow handshake and detects a silently stalled data channel", async () => {
    const hook = renderHook(() =>
      usePeerScanner("phone", true, "pos-00000000-0000-4000-8000-000000000000"),
    );
    await flush();
    const peer = latestPeer();
    act(() => peer.emit("open"));
    const first = peer.connections[0];
    if (!first) throw new Error("Missing connection");
    await act(async () => vi.advanceTimersByTimeAsync(10000));
    expect(peer.connections).toHaveLength(1);
    act(() => first.start());
    await act(async () => vi.advanceTimersByTimeAsync(20000));
    expect(first.close).toHaveBeenCalled();
    expect(hook.result.current.connected).toBe(false);
    await act(async () => vi.advanceTimersByTimeAsync(3000));
    expect(peer.connections.length).toBeGreaterThan(1);
  });
});

describe("single camera stream", () => {
  it("keeps one stream across barcode/handwritten switches and continues repeated scans until explicitly closed", async () => {
    const stop = vi.fn();
    const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop }] }));
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia },
    });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    for (const [property, value] of Object.entries({
      readyState: 2,
      videoWidth: 1280,
      videoHeight: 720,
      clientWidth: 640,
      clientHeight: 360,
    })) {
      vi.spyOn(HTMLVideoElement.prototype, property as "videoWidth", "get").mockReturnValue(value);
    }
    const onScan = vi.fn();
    const ui = render(<ScanCamera mode="barcode" onScan={onScan} />);
    await flush();
    expect(onScan).toHaveBeenCalledWith("123456");
    await act(async () => vi.advanceTimersByTimeAsync(1499));
    expect(onScan).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(151));
    expect(onScan).toHaveBeenCalledTimes(2);
    const video = screen.getByLabelText("كاميرا مسح المنتجات");
    ui.rerender(<ScanCamera mode="handwritten" onScan={onScan} />);
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(onScan).toHaveBeenCalledWith("654321");
    ui.rerender(<ScanCamera mode="barcode" onScan={onScan} />);
    expect(screen.getByLabelText("كاميرا مسح المنتجات")).toBe(video);
    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(stop).not.toHaveBeenCalled();
    ui.unmount();
    expect(stop).toHaveBeenCalledOnce();
    expect(mocks.terminate).toHaveBeenCalledOnce();
  });

  it("beeps on a camera capture even when the code is not in stock", async () => {
    mockCameraStream();
    const onCode = vi.fn(() => ({ ok: false, message: "الكود غير مسجل" }));
    render(<CameraScannerDialog onCode={onCode} />);
    fireEvent.click(screen.getByRole("button", { name: "سكانر الكاميرا" }));
    await flush();
    expect(onCode).toHaveBeenCalledWith("123456");
    expect(mocks.beep).toHaveBeenCalled();
  });

  it("releases a camera permission request that finishes after the scanner is closed", async () => {
    const stop = vi.fn();
    let resolveStream: ((stream: { getTracks: () => { stop: typeof stop }[] }) => void) | undefined;
    const acquisition = new Promise<{ getTracks: () => { stop: typeof stop }[] }>((resolve) => {
      resolveStream = resolve;
    });
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: () => acquisition },
    });
    const ui = render(<ScanCamera mode="barcode" onScan={() => {}} />);
    ui.unmount();
    await act(async () => {
      resolveStream?.({ getTracks: () => [{ stop }] });
    });
    expect(stop).toHaveBeenCalledOnce();
  });
});
