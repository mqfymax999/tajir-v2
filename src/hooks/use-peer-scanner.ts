import { useEffect, useRef, useState } from "react";
import type { DataConnection, Peer } from "peerjs";
import type { ScanResult } from "@/components/pos/CameraScanner";
import { playScannerBeep } from "@/lib/pos/sound";

type Packet = Record<string, unknown>;
const RETRY_MS = 3000;
const HEARTBEAT_MS = 5000;
const STALE_MS = 15000;
const HANDSHAKE_MS = 60000;

/** The caller owns the lifetime, never the pairing dialog. No POS data travels to the phone. */
export function usePeerScanner(
  role: "host" | "phone",
  enabled: boolean,
  remoteId = "",
  onCode?: (code: string) => ScanResult,
) {
  const [peerId, setPeerId] = useState("");
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState("لم يتم ربط موبايل");
  const [feedback, setFeedback] = useState("");
  const callback = useRef(onCode);
  callback.current = onCode;
  const connectionRef = useRef<DataConnection | null>(null);
  const pending = useRef(new Map<string, { type: "scan"; id: string; code: string }>());

  useEffect(() => {
    if (!enabled) return;
    if (role === "phone" && !/^pos-[a-z0-9-]{20,80}$/i.test(remoteId)) {
      setStatus("رابط الربط غير صالح. اطلب رمزاً جديداً من الكمبيوتر.");
      return;
    }
    let disposed = false;
    let peer: Peer | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let creating = false;
    let lastSeen = Date.now();
    const id = role === "host" ? `pos-${crypto.randomUUID()}` : `phone-${crypto.randomUUID()}`;
    const results = new Map<string, ScanResult>();
    setPeerId(role === "host" ? id : remoteId);
    setStatus(role === "host" ? "جارٍ تجهيز الربط…" : "جارٍ الاتصال بالكمبيوتر…");

    function schedule() {
      if (disposed || retry) return;
      retry = setTimeout(() => {
        retry = undefined;
        recover();
      }, RETRY_MS);
    }

    function bind(connection: DataConnection) {
      const previous = connectionRef.current;
      connectionRef.current = connection;
      previous?.close();
      lastSeen = Date.now();
      connection.on("open", () => {
        if (disposed || connectionRef.current !== connection) return;
        lastSeen = Date.now();
        setConnected(true);
        setStatus(role === "host" ? "الموبايل متصل" : "مربوط بالنظام");
        for (const packet of pending.current.values()) connection.send(packet);
      });
      connection.on("data", (data) => {
        if (
          disposed ||
          connectionRef.current !== connection ||
          typeof data !== "object" ||
          data === null
        )
          return;
        lastSeen = Date.now();
        const row = data as Packet;
        if (row["type"] === "ping") {
          connection.send({ type: "pong" });
        } else if (
          role === "host" &&
          row["type"] === "scan" &&
          typeof row["id"] === "string" &&
          typeof row["code"] === "string" &&
          /^\d{4,14}$/.test(row["code"])
        ) {
          const scanId = row["id"];
          let result = results.get(scanId);
          if (!result) {
            result = callback.current?.(row["code"]) ?? { ok: false, message: "شاشة البيع غير جاهزة" };
            results.set(scanId, result);
            if (results.size > 2000) {
              const oldest = results.keys().next().value;
              if (oldest) results.delete(oldest);
            }
            // The worker hears the capture even when the code is not in stock.
            playScannerBeep();
          }
          connection.send({ type: "result", id: scanId, ...result });
        } else if (
          role === "phone" &&
          row["type"] === "result" &&
          typeof row["id"] === "string" &&
          typeof row["message"] === "string"
        ) {
          if (pending.current.delete(row["id"])) {
            setFeedback(row["ok"] === true ? `تم الإرسال — ${row["message"]}` : row["message"]);
            playScannerBeep();
          }
        }
      });
      const lost = () => {
        if (disposed || connectionRef.current !== connection) return;
        connectionRef.current = null;
        setConnected(false);
        setStatus("انقطع الاتصال؛ جارٍ إعادة الربط تلقائياً…");
        schedule();
      };
      connection.on("close", lost);
      connection.on("error", () => {
        lost();
        connection.close();
      });
    }

    async function createPeer() {
      if (creating || disposed) return;
      creating = true;
      try {
        const { Peer: PeerConstructor } = await import("peerjs");
        if (disposed) return;
        const instance = new PeerConstructor(id);
        peer = instance;
        instance.on("open", () => {
          if (disposed || peer !== instance) return;
          if (role === "phone" && !connectionRef.current?.open)
            bind(instance.connect(remoteId, { reliable: true }));
          else if (!connectionRef.current?.open) setStatus("جاهز للربط؛ بانتظار الموبايل");
        });
        instance.on("connection", (connection) => {
          if (disposed || role !== "host") {
            connection.close();
            return;
          }
          bind(connection);
        });
        instance.on("disconnected", schedule);
        instance.on("close", schedule);
        instance.on("error", (error) => {
          if (disposed) return;
          if (!connectionRef.current?.open) {
            setConnected(false);
            setStatus("تعذر الاتصال؛ جارٍ إعادة المحاولة تلقائياً…");
          }
          if (
            ["socket-error", "server-error", "socket-closed", "unavailable-id"].includes(error.type)
          )
            instance.destroy();
          schedule();
        });
      } catch {
        if (!disposed) {
          setStatus("تعذر تجهيز الاتصال؛ جارٍ إعادة المحاولة…");
          schedule();
        }
      } finally {
        creating = false;
      }
    }

    function recover() {
      if (disposed) return;
      if (!navigator.onLine) {
        schedule();
        return;
      }
      if (!peer || peer.destroyed) {
        void createPeer();
        return;
      }
      if (peer.disconnected) {
        try {
          peer.reconnect();
        } catch {
          peer.destroy();
        }
        schedule();
      } else if (role === "phone" && !connectionRef.current?.open) {
        // Give a slow ICE handshake time to finish instead of replacing it every retry.
        if (connectionRef.current && Date.now() - lastSeen <= HANDSHAKE_MS) {
          schedule();
          return;
        }
        bind(peer.connect(remoteId, { reliable: true }));
        schedule();
      }
    }

    void createPeer();
    const heartbeat = setInterval(() => {
      const connection = connectionRef.current;
      if (connection && Date.now() - lastSeen > (connection.open ? STALE_MS : HANDSHAKE_MS)) {
        connection.close();
        if (connectionRef.current === connection) connectionRef.current = null;
        setConnected(false);
        setStatus("انقطع الاتصال؛ جارٍ إعادة الربط تلقائياً…");
        schedule();
      } else if (connection?.open) {
        try {
          connection.send({ type: "ping" });
        } catch {
          connection.close();
          schedule();
        }
      } else recover();
    }, HEARTBEAT_MS);
    window.addEventListener("online", recover);
    const wake = () => {
      if (document.visibilityState === "visible") recover();
    };
    document.addEventListener("visibilitychange", wake);
    return () => {
      disposed = true;
      if (retry) clearTimeout(retry);
      clearInterval(heartbeat);
      window.removeEventListener("online", recover);
      document.removeEventListener("visibilitychange", wake);
      connectionRef.current?.close();
      connectionRef.current = null;
      peer?.destroy();
      pending.current.clear();
      setConnected(false);
      setPeerId("");
    };
  }, [role, enabled, remoteId]);

  function sendCode(code: string) {
    const connection = connectionRef.current;
    if (!connection?.open) {
      setFeedback("لم يتم الإرسال؛ انتظر إعادة الاتصال ثم امسح مجدداً");
      return;
    }
    const packet = { type: "scan" as const, id: crypto.randomUUID(), code };
    pending.current.set(packet.id, packet);
    setFeedback("جارٍ الإرسال إلى الكمبيوتر…");
    try {
      connection.send(packet);
    } catch {
      setFeedback("جارٍ إعادة الاتصال لإرسال الرقم…");
    }
  }

  return { peerId, connected, status, feedback, sendCode };
}
