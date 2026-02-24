import { useState, useRef, useCallback } from "react";
import { Geist_Mono } from "next/font/google";

const geistMono = Geist_Mono({ subsets: ["latin"] });

type ScanStatus = "idle" | "scanning" | "success" | "error" | "unsupported";

interface NFCRecord {
  recordType: string;
  mediaType?: string;
  data: string;
}

interface NFCScan {
  serialNumber: string;
  records: NFCRecord[];
  timestamp: string;
}

function decodeNDEFRecord(record: {
  recordType: string;
  mediaType?: string;
  data?: DataView;
  encoding?: string;
  lang?: string;
}): NFCRecord {
  let data = "(empty)";

  if (record.data && record.data.byteLength > 0) {
    try {
      if (record.recordType === "text") {
        // First byte: bit7=encoding (0=UTF-8, 1=UTF-16), bits0-5=lang length
        const statusByte = record.data.getUint8(0);
        const langLength = statusByte & 0x3f;
        const isUtf16 = (statusByte & 0x80) !== 0;
        const encoding = isUtf16 ? "utf-16" : "utf-8";
        const textBytes = record.data.buffer.slice(
          record.data.byteOffset + 1 + langLength,
          record.data.byteOffset + record.data.byteLength,
        );
        data = new TextDecoder(encoding).decode(textBytes);
      } else if (
        record.recordType === "url" ||
        record.recordType === "absolute-url"
      ) {
        const raw = new TextDecoder().decode(
          new Uint8Array(
            record.data.buffer,
            record.data.byteOffset,
            record.data.byteLength,
          ),
        );
        // url type prefixes the URL with a prefix code byte
        if (record.recordType === "url") {
          const prefixes: Record<number, string> = {
            0x00: "",
            0x01: "http://www.",
            0x02: "https://www.",
            0x03: "http://",
            0x04: "https://",
            0x05: "tel:",
            0x06: "mailto:",
          };
          const prefixByte = record.data.getUint8(0);
          const prefix = prefixes[prefixByte] ?? "";
          const rest = new TextDecoder().decode(
            new Uint8Array(
              record.data.buffer,
              record.data.byteOffset + 1,
              record.data.byteLength - 1,
            ),
          );
          data = prefix + rest;
        } else {
          data = raw;
        }
      } else if (record.recordType === "mime") {
        if (record.mediaType?.startsWith("text/")) {
          data = new TextDecoder().decode(
            new Uint8Array(
              record.data.buffer,
              record.data.byteOffset,
              record.data.byteLength,
            ),
          );
        } else {
          data = `(binary, ${record.data.byteLength} bytes)`;
        }
      } else {
        // Attempt UTF-8 decode for unknown types
        try {
          data = new TextDecoder("utf-8", { fatal: true }).decode(
            new Uint8Array(
              record.data.buffer,
              record.data.byteOffset,
              record.data.byteLength,
            ),
          );
        } catch {
          data = `(binary, ${record.data.byteLength} bytes)`;
        }
      }
    } catch {
      data = `(decode error, ${record.data.byteLength} bytes)`;
    }
  }

  return {
    recordType: record.recordType,
    mediaType: record.mediaType,
    data,
  };
}

export default function Home() {
  const [status, setStatus] = useState<ScanStatus>("idle");
  const [scan, setScan] = useState<NFCScan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const startScan = useCallback(async () => {
    if (!("NDEFReader" in window)) {
      setStatus("unsupported");
      return;
    }

    setStatus("scanning");
    setScan(null);
    setError(null);

    const abort = new AbortController();
    abortRef.current = abort;

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ndef = new (window as any).NDEFReader();
      await ndef.scan({ signal: abort.signal });

      ndef.addEventListener(
        "reading",
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (event: any) => {
          const records: NFCRecord[] = event.message.records.map(
            decodeNDEFRecord,
          );
          setScan({
            serialNumber: event.serialNumber,
            records,
            timestamp: new Date().toLocaleTimeString(),
          });
          setStatus("success");
          abort.abort();
        },
        { once: true },
      );

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ndef.addEventListener("readingerror", (event: any) => {
        setError(`Read error: ${event.message ?? "unknown"}`);
        setStatus("error");
        abort.abort();
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") return;
      setError(err instanceof Error ? err.message : String(err));
      setStatus("error");
    }
  }, []);

  const stopScan = useCallback(() => {
    abortRef.current?.abort();
    setStatus("idle");
  }, []);

  return (
    <div
      className={`${geistMono.className} min-h-screen bg-black text-white flex flex-col items-center justify-center p-6`}
    >
      <div className="w-full max-w-sm flex flex-col gap-8">
        <div className="text-center">
          <h1 className="text-2xl font-bold tracking-tight">NFC Reader</h1>
          <p className="text-zinc-400 text-sm mt-1">Web NFC API · Chrome on Android</p>
        </div>

        {/* Scan button / stop button */}
        <div className="flex justify-center">
          {status === "scanning" ? (
            <button
              onClick={stopScan}
              className="w-40 h-40 rounded-full border-2 border-zinc-600 bg-zinc-900 text-zinc-300 flex flex-col items-center justify-center gap-2 active:scale-95 transition-transform"
            >
              <span className="text-3xl animate-pulse">📡</span>
              <span className="text-sm">Scanning…</span>
              <span className="text-xs text-zinc-500">tap to cancel</span>
            </button>
          ) : (
            <button
              onClick={startScan}
              className="w-40 h-40 rounded-full border-2 border-white bg-white text-black flex flex-col items-center justify-center gap-2 active:scale-95 transition-transform"
            >
              <span className="text-3xl">📲</span>
              <span className="text-sm font-semibold">Scan NFC</span>
            </button>
          )}
        </div>

        {/* Error */}
        {status === "unsupported" && (
          <div className="rounded-xl border border-yellow-600 bg-yellow-950 p-4 text-yellow-300 text-sm">
            <p className="font-semibold mb-1">Not supported</p>
            <p>Web NFC requires Chrome on Android. This browser does not support <code>NDEFReader</code>.</p>
          </div>
        )}

        {status === "error" && error && (
          <div className="rounded-xl border border-red-700 bg-red-950 p-4 text-red-300 text-sm">
            <p className="font-semibold mb-1">Error</p>
            <p>{error}</p>
          </div>
        )}

        {/* Result */}
        {scan && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between text-xs text-zinc-500">
              <span>Last scan at {scan.timestamp}</span>
              <span className="text-green-400 font-semibold">✓ Read</span>
            </div>

            <div className="rounded-xl border border-zinc-700 bg-zinc-900 p-4 flex flex-col gap-1">
              <span className="text-xs text-zinc-500 uppercase tracking-widest">Serial</span>
              <span className="text-sm break-all">{scan.serialNumber || "(none)"}</span>
            </div>

            {scan.records.length === 0 ? (
              <div className="rounded-xl border border-zinc-700 bg-zinc-900 p-4 text-sm text-zinc-400">
                No NDEF records found.
              </div>
            ) : (
              scan.records.map((rec, i) => (
                <div key={i} className="rounded-xl border border-zinc-700 bg-zinc-900 p-4 flex flex-col gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs bg-zinc-700 text-zinc-200 px-2 py-0.5 rounded-full">
                      {rec.recordType}
                    </span>
                    {rec.mediaType && (
                      <span className="text-xs bg-zinc-800 text-zinc-400 px-2 py-0.5 rounded-full">
                        {rec.mediaType}
                      </span>
                    )}
                  </div>
                  <p className="text-sm break-all whitespace-pre-wrap">{rec.data}</p>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}