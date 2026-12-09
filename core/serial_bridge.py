"""Thread-safe Windows USB-to-Serial (COM port) manager powered by pyserial."""

from __future__ import annotations

import base64
import re
import threading
import time
import uuid
from collections import deque
from dataclasses import dataclass, field
from typing import Any

import serial
from serial.tools import list_ports


PARITY_MAP = {
    "N": serial.PARITY_NONE,
    "NONE": serial.PARITY_NONE,
    "E": serial.PARITY_EVEN,
    "EVEN": serial.PARITY_EVEN,
    "O": serial.PARITY_ODD,
    "ODD": serial.PARITY_ODD,
    "M": serial.PARITY_MARK,
    "MARK": serial.PARITY_MARK,
    "S": serial.PARITY_SPACE,
    "SPACE": serial.PARITY_SPACE,
}

STOPBITS_MAP = {
    "1": serial.STOPBITS_ONE,
    "1.5": serial.STOPBITS_ONE_POINT_FIVE,
    "2": serial.STOPBITS_TWO,
}

DATABITS_MAP = {
    5: serial.FIVEBITS,
    6: serial.SIXBITS,
    7: serial.SEVENBITS,
    8: serial.EIGHTBITS,
}


def _port_sort_key(port_name: str) -> tuple[int, str]:
    m = re.match(r"^COM(\d+)$", port_name.upper())
    if m:
        return (int(m.group(1)), port_name.upper())
    return (99999, port_name.upper())


@dataclass
class SerialSession:
    session_id: str
    module_id: str
    port: str
    baud_rate: int
    data_bits: int
    parity: str
    stop_bits: str
    ser: serial.Serial
    stop_event: threading.Event = field(default_factory=threading.Event)
    lock: threading.Lock = field(default_factory=threading.Lock)
    rx_chunks: deque[bytes] = field(default_factory=lambda: deque(maxlen=512))
    total_rx_bytes: int = 0
    total_tx_bytes: int = 0
    opened_at: float = field(default_factory=time.time)
    last_rx_at: float | None = None
    error: str | None = None
    reader_thread: threading.Thread | None = None


class SerialManager:
    """Manages active COM port sessions for modules with background non-blocking reading."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._sessions: dict[str, SerialSession] = {}

    def list_ports(self) -> list[dict[str, Any]]:
        ports = []
        for info in list_ports.comports():
            hwid = info.hwid or ""
            is_usb = "USB" in hwid.upper() or info.vid is not None
            ports.append(
                {
                    "port": info.device,
                    "description": info.description or info.device,
                    "manufacturer": info.manufacturer or "",
                    "product": info.product or "",
                    "hwid": hwid,
                    "vid": f"{info.vid:04X}" if info.vid is not None else None,
                    "pid": f"{info.pid:04X}" if info.pid is not None else None,
                    "serialNumber": info.serial_number or "",
                    "isUsb": is_usb,
                }
            )
        ports.sort(key=lambda p: (not p["isUsb"], _port_sort_key(p["port"])))
        return ports

    def open(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        port = str(params.get("port") or "").strip()
        if not port:
            raise ValueError("serial.open requires a 'port' (e.g. 'COM3').")

        baud_rate = int(params.get("baudRate", 9600))
        data_bits = int(params.get("dataBits", 8))
        parity_key = str(params.get("parity", "N")).strip().upper()
        stop_key = str(params.get("stopBits", "1")).strip()
        rtscts = bool(params.get("rtscts", False))
        dsrdtr = bool(params.get("dsrdtr", False))

        if data_bits not in DATABITS_MAP:
            raise ValueError("dataBits must be 5, 6, 7, or 8.")
        if parity_key not in PARITY_MAP:
            raise ValueError("parity must be N, E, O, M, or S.")
        if stop_key not in STOPBITS_MAP:
            raise ValueError("stopBits must be 1, 1.5, or 2.")

        # Close any existing session opened by the same module on the same port
        with self._lock:
            for sid, existing in list(self._sessions.items()):
                if existing.port.upper() == port.upper() and existing.module_id == module_id:
                    self._close_session_unlocked(sid)

        ser = serial.Serial(
            port=port,
            baudrate=baud_rate,
            bytesize=DATABITS_MAP[data_bits],
            parity=PARITY_MAP[parity_key],
            stopbits=STOPBITS_MAP[stop_key],
            timeout=0.08,
            write_timeout=2.0,
            rtscts=rtscts,
            dsrdtr=dsrdtr,
        )

        session_id = uuid.uuid4().hex[:12]
        session = SerialSession(
            session_id=session_id,
            module_id=module_id,
            port=port,
            baud_rate=baud_rate,
            data_bits=data_bits,
            parity=parity_key[0],
            stop_bits=stop_key,
            ser=ser,
        )

        thread = threading.Thread(
            target=self._reader_loop,
            args=(session,),
            name=f"SerialReader-{port}-{session_id[:6]}",
            daemon=True,
        )
        session.reader_thread = thread

        with self._lock:
            self._sessions[session_id] = session

        thread.start()
        return {
            "sessionId": session_id,
            "port": port,
            "baudRate": baud_rate,
            "dataBits": data_bits,
            "parity": parity_key[0],
            "stopBits": stop_key,
            "connected": True,
        }

    def _reader_loop(self, session: SerialSession) -> None:
        while not session.stop_event.is_set():
            try:
                waiting = session.ser.in_waiting
                chunk = session.ser.read(waiting if waiting > 0 else 1)
                if chunk:
                    now = time.time()
                    with session.lock:
                        session.rx_chunks.append(chunk)
                        session.total_rx_bytes += len(chunk)
                        session.last_rx_at = now
            except serial.SerialException as exc:
                with session.lock:
                    session.error = str(exc)
                break
            except OSError as exc:
                with session.lock:
                    session.error = str(exc)
                break
            except Exception as exc:
                with session.lock:
                    session.error = str(exc)
                break

    def _get_session(self, module_id: str, session_id: str) -> SerialSession:
        with self._lock:
            session = self._sessions.get(session_id)
            if not session:
                raise ValueError(f"Serial session '{session_id}' is not open.")
            if module_id != "__shell__" and session.module_id != module_id:
                raise PermissionError("Serial session belongs to a different module.")
            return session

    def read(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        session_id = str(params.get("sessionId") or "")
        max_bytes = max(1, min(int(params.get("maxBytes", 16384)), 131072))
        session = self._get_session(module_id, session_id)

        collected = bytearray()
        with session.lock:
            while session.rx_chunks and len(collected) < max_bytes:
                chunk = session.rx_chunks.popleft()
                remaining = max_bytes - len(collected)
                if len(chunk) <= remaining:
                    collected.extend(chunk)
                else:
                    collected.extend(chunk[:remaining])
                    session.rx_chunks.appendleft(chunk[remaining:])
            total_rx = session.total_rx_bytes
            last_rx = session.last_rx_at
            err = session.error

        raw = bytes(collected)
        connected = bool(session.ser.is_open and err is None and not session.stop_event.is_set())
        return {
            "sessionId": session_id,
            "connected": connected,
            "byteCount": len(raw),
            "bytesBase64": base64.b64encode(raw).decode("ascii"),
            "bytesHex": raw.hex(),
            "totalRxBytes": total_rx,
            "lastRxAt": last_rx,
            "error": err,
        }

    def write(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        session_id = str(params.get("sessionId") or "")
        data_str = str(params.get("data") or "")
        encoding = str(params.get("encoding") or "utf-8").lower()
        session = self._get_session(module_id, session_id)

        if encoding == "hex":
            raw = bytes.fromhex(data_str.replace(" ", ""))
        elif encoding == "base64":
            raw = base64.b64decode(data_str)
        else:
            raw = data_str.encode("utf-8")

        written = session.ser.write(raw)
        session.ser.flush()
        with session.lock:
            session.total_tx_bytes += int(written or 0)
        return {"ok": True, "writtenBytes": int(written or 0)}

    def status(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        session_id = str(params.get("sessionId") or "")
        session = self._get_session(module_id, session_id)
        with session.lock:
            return {
                "sessionId": session.session_id,
                "port": session.port,
                "baudRate": session.baud_rate,
                "dataBits": session.data_bits,
                "parity": session.parity,
                "stopBits": session.stop_bits,
                "connected": bool(session.ser.is_open and session.error is None),
                "totalRxBytes": session.total_rx_bytes,
                "totalTxBytes": session.total_tx_bytes,
                "lastRxAt": session.last_rx_at,
                "error": session.error,
            }

    def _close_session_unlocked(self, session_id: str) -> None:
        session = self._sessions.pop(session_id, None)
        if not session:
            return
        session.stop_event.set()
        try:
            if session.ser.is_open:
                session.ser.close()
        except Exception:
            pass

    def close(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        session_id = str(params.get("sessionId") or "")
        if not session_id:
            return {"ok": True}
        with self._lock:
            session = self._sessions.get(session_id)
            if session and (module_id == "__shell__" or session.module_id == module_id):
                self._close_session_unlocked(session_id)
        return {"ok": True, "closed": session_id}

    def close_all(self) -> None:
        with self._lock:
            for sid in list(self._sessions.keys()):
                self._close_session_unlocked(sid)
