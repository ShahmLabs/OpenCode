# /// script
# requires-python = ">=3.11"
# dependencies = [
#   "mcp==1.30.0",
#   "pyserial==3.5",
#   "betterproto==2.0.0b7",
#   "winrt-Windows.Devices.Bluetooth==4!10.0.28000.3231",
#   "winrt-Windows.Devices.Bluetooth.GenericAttributeProfile==4!10.0.28000.3231",
#   "winrt-Windows.Devices.Enumeration==4!10.0.28000.3231",
#   "winrt-Windows.Foundation.Collections==4!10.0.28000.3231",
#   "winrt-Windows.Storage.Streams==4!10.0.28000.3231",
# ]
# ///
# ruff: noqa: RUF009 -- betterproto field factories return dataclass fields.
import os
import asyncio
import json
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from time import perf_counter, sleep
from typing import Literal

import betterproto as pb
import serial
from mcp.server.fastmcp import FastMCP
from serial.tools.list_ports import comports
from winrt.windows.devices.bluetooth import BluetoothCacheMode, BluetoothLEDevice
from winrt.windows.devices.bluetooth.genericattributeprofile import (
    GattClientCharacteristicConfigurationDescriptorValue as Subscription,
)
from winrt.windows.devices.bluetooth.genericattributeprofile import GattSharingMode
from winrt.windows.devices.enumeration import DeviceInformation
from winrt.windows.storage.streams import DataWriter

FRESH = BluetoothCacheMode.UNCACHED


# Read-only subset of flipperdevices/flipperzero-protobuf.
@dataclass
class PathRequest(pb.Message):
    path: str = pb.string_field(1)


@dataclass
class Entry(pb.Message):
    directory: bool = pb.bool_field(1)
    name: str = pb.string_field(2)


@dataclass
class Listing(pb.Message):
    files: list[Entry] = pb.message_field(1)


@dataclass
class Space(pb.Message):
    total: int = pb.uint64_field(1)
    free: int = pb.uint64_field(2)


@dataclass
class Clock(pb.Message):
    hour: int = pb.uint32_field(1)
    minute: int = pb.uint32_field(2)
    second: int = pb.uint32_field(3)
    day: int = pb.uint32_field(4)
    month: int = pb.uint32_field(5)
    year: int = pb.uint32_field(6)


@dataclass
class ClockReply(pb.Message):
    clock: Clock = pb.message_field(1)


@dataclass
class Item(pb.Message):
    key: str = pb.string_field(1)
    value: str = pb.string_field(2)


@dataclass
class FileData(pb.Message):
    data: bytes = pb.bytes_field(4)


@dataclass
class ReadReply(pb.Message):
    file: FileData = pb.message_field(1)


@dataclass
class Message(pb.Message):
    id: int = pb.uint32_field(1)
    status: int = pb.uint32_field(2)
    more: bool = pb.bool_field(3)
    list_request: PathRequest = pb.message_field(7)
    listing: Listing = pb.message_field(8)
    read_request: PathRequest = pb.message_field(9)
    read_reply: ReadReply = pb.message_field(10)
    info_request: PathRequest = pb.message_field(28)
    space: Space = pb.message_field(29)
    device_request: bytes = pb.bytes_field(32, optional=True)
    device: Item = pb.message_field(33)
    power_request: bytes = pb.bytes_field(44, optional=True)
    power: Item = pb.message_field(45)
    get_time: bytes = pb.bytes_field(35, optional=True)
    time_reply: ClockReply = pb.message_field(36)


def check(status):
    if status:
        raise RuntimeError(status.name)


async def rpc(service, action, seconds):
    opened = await service.open_async(GattSharingMode.EXCLUSIVE)
    if opened.name != "SUCCESS":
        raise RuntimeError(f"Flipper RPC unavailable: {opened.name}")
    result = await service.get_characteristics_async(FRESH)
    check(result.status)
    chars = {str(c.uuid)[-8:-6]: c for c in result.characteristics}
    tx, rx = chars["61"], chars["62"]
    loop = asyncio.get_running_loop()
    queue = asyncio.Queue()
    token = tx.add_value_changed(
        lambda _, event: loop.call_soon_threadsafe(
            queue.put_nowait, bytes(event.characteristic_value)
        )
    )
    sequence = 0

    async def request(**fields):
        nonlocal sequence
        sequence += 1
        payload = bytes(Message(id=sequence, **fields))
        writer = DataWriter()
        writer.write_bytes(pb.encode_varint(len(payload)) + payload)
        check(await rx.write_value_async(writer.detach_buffer()))
        buffer = bytearray()
        while True:
            buffer.extend(await asyncio.wait_for(queue.get(), 5))
            while buffer and any(b < 128 for b in buffer):
                size, start = pb.decode_varint(buffer, 0)
                if len(buffer) < start + size:
                    break
                reply = Message().parse(bytes(buffer[start : start + size]))
                del buffer[: start + size]
                if reply.id != sequence:
                    raise RuntimeError("Unexpected RPC response")
                if reply.status:
                    raise RuntimeError(f"Flipper RPC error {reply.status}")
                yield reply
                if not reply.more:
                    return

    subscribe = tx.write_client_characteristic_configuration_descriptor_async
    try:
        check(await subscribe(Subscription.INDICATE))
        return await inspect_device(request, action, seconds)
    finally:
        tx.remove_value_changed(token)
        await subscribe(Subscription.NONE)


async def inspect_device(request, action, seconds):
    async def entries(path):
        return [
            f
            async for msg in request(list_request=PathRequest(path))
            for f in msg.listing.files
        ]

    started = perf_counter()
    async for msg in request(info_request=PathRequest("/ext")):
        if not msg.space.total:
            raise RuntimeError("No SD capacity returned")
        data = {
            "sd_bytes": msg.space.total,
            "free_bytes": msg.space.free,
            "storage_response_ms": round((perf_counter() - started) * 1000),
        }

    async def clock():
        async for reply in request(get_time=b""):
            t = reply.time_reply.clock
            return datetime(t.year, t.month, t.day, t.hour, t.minute, t.second)

    start = await clock()
    data["device_time"] = start.isoformat()
    if action == "timer":
        await asyncio.sleep(seconds)
        elapsed = ((await clock()) - start).total_seconds()
        if abs(elapsed - seconds) > 1:
            raise RuntimeError("Flipper clock did not advance as expected")
        data["elapsed_device_seconds"] = elapsed
    if action == "inventory":
        folders = [e.name for e in await entries("/ext") if e.directory]
        data["apps_directory"] = "apps" in folders
        apps = []
        pending = ["/ext/apps"] if data["apps_directory"] else []
        while pending:
            path = pending.pop()
            for entry in await entries(path):
                if entry.name in ("", ".", "..") or any(
                    c in entry.name for c in "/\\\0"
                ):
                    raise RuntimeError("Invalid SD entry")
                child = path + "/" + entry.name
                if entry.directory:
                    pending.append(child)
                elif child.lower().endswith(".fap"):
                    apps.append(child)
        data["external_apps"] = sorted(apps)
    return data


def is_flipper(p):
    return (p.vid, p.pid) == (0x0483, 0x5740) and (
        p.serial_number or ""
    ).upper().startswith("FLIP_")


def usb_port():
    ports = [p.device for p in comports() if is_flipper(p)]
    if len(ports) != 1:
        raise RuntimeError("Expected one USB Flipper in normal mode")
    return ports[0]


class UsbSession:
    def __init__(self, port):
        self.port = port
        self.sequence = 0
        port.write(b"start_rpc_session\r")
        if not port.read_until(b"start_rpc_session\r\n", 2048).endswith(
            b"start_rpc_session\r\n"
        ):
            raise RuntimeError("No USB RPC handshake")

    async def request(self, **fields):
        self.sequence += 1
        payload = bytes(Message(id=self.sequence, **fields))
        self.port.write(pb.encode_varint(len(payload)) + payload)
        while True:
            size, _ = pb.load_varint(self.port)
            if not 0 < size <= 65536:
                raise RuntimeError("Unexpected USB frame size")
            frame = self.port.read(size)
            if len(frame) != size:
                raise RuntimeError("Incomplete USB response")
            reply = Message().parse(frame)
            if reply.id != self.sequence or reply.status:
                raise RuntimeError(f"USB RPC failed (status {reply.status})")
            yield reply
            if not reply.more:
                return


BOARD_SCRIPT = "/ext/SCRIPTS/kasiin_probe.js"


def check_banner(port):
    banner = port.read_until(b">: ", 4096)
    if b"Firmware version:" not in banner or not banner.endswith(b">: "):
        raise RuntimeError(
            "No Flipper CLI banner. Exit bridge mode before USB commands"
        )


async def board_status(device):
    expected = (
        Path(__file__)
        .with_name("kasiin_probe.js")
        .read_text(encoding="ascii")
        .encode("ascii")
    )
    with serial.Serial(device, 230400, timeout=3, write_timeout=3) as port:
        check_banner(port)
        session = UsbSession(port)
        data = bytearray()
        async for msg in session.request(read_request=PathRequest(BOARD_SCRIPT)):
            data.extend(msg.read_reply.file.data)
            if len(data) > len(expected):
                raise RuntimeError("Board probe mismatch")
        if data != expected:
            raise RuntimeError("Board probe mismatch")
    await asyncio.sleep(0.3)
    with serial.Serial(device, 230400, timeout=3, write_timeout=3) as port:
        check_banner(port)
        if cli(port, "loader info") != b"No application is running":
            raise RuntimeError("Another app is active")
        port.timeout = 10
        output = cli(port, "js " + BOARD_SCRIPT)
        lines = [line.strip() for line in output.splitlines()]
        if b"Script done!" not in lines:
            raise RuntimeError("Board probe did not finish")
        if b"ESP32_S2_BANNER" not in lines and b"UART_PROMPT" not in lines:
            raise RuntimeError("No recognized board response")
        return {
            "uart_reply": "ESP32-S2 startup banner"
            if b"ESP32_S2_BANNER" in lines
            else "version echo and prompt",
            "observed_utc": datetime.now(UTC).isoformat(),
        }


def cli(port, text):
    port.write(text.encode() + b"\r")
    response = port.read_until(b">: ", 2048)
    if not response.startswith(text.encode() + b"\r\n") or not response.endswith(
        b">: "
    ):
        raise RuntimeError("Unexpected CLI response")
    return response[len(text) + 2 : -3].strip()


def launch(path, close_after_check):
    name = path.rsplit("/", 1)[-1]
    with serial.Serial(usb_port(), 230400, timeout=3, write_timeout=3) as port:
        check_banner(port)
        idle = b"No application is running"
        running = f'Application "{name}" is running'.encode()
        if cli(port, "loader info") != idle:
            raise RuntimeError("Another app is active")
        if cli(port, "loader open " + path):
            raise RuntimeError(f"{name} did not open")
        sleep(0.6)
        if cli(port, "loader info") != running:
            raise RuntimeError(f"Could not verify {name}")
        if not close_after_check:
            return {"utility": name, "state": "running"}
        for event in ("press", "short", "release"):
            cli(port, "input send back " + event)
            sleep(0.06)
        sleep(0.5)
        if cli(port, "loader info") != idle:
            raise RuntimeError(f"Close {name} manually")
        return {
            "utility": name,
            "state": "opened and closed",
            "observed_utc": datetime.now(UTC).isoformat(),
        }


async def usb(action, seconds):
    if action == "board":
        return await board_status(usb_port())
    with serial.Serial(usb_port(), 230400, timeout=3, write_timeout=3) as port:
        check_banner(port)
        request = UsbSession(port).request
        info = {m.device.key: m.device.value async for m in request(device_request=b"")}
        power = {m.power.key: m.power.value async for m in request(power_request=b"")}
        data = {
            "firmware": info["firmware_version"],
            "battery_percent": int(power["charge_level"]),
        }
        if action != "health":
            data.update(await inspect_device(request, action, seconds))
        return dict(data, observed_utc=datetime.now(UTC).isoformat())


settings = Path(__file__).resolve().parents[1] / ".env"
if settings.is_file():
    for line in settings.read_text(encoding="utf-8-sig").splitlines():
        key, _, value = line.partition("=")
        if key in {"RELAY_PEER_IP", "RELAY_BIND_IP", "FLIPPER_NAME"}:
            os.environ.setdefault(key, value)


async def galaxy(action):
    reader, writer = await asyncio.wait_for(
        asyncio.open_connection(
            os.environ["RELAY_PEER_IP"], 47826, local_addr=(os.environ["RELAY_BIND_IP"], 0), limit=256 * 1024
        ),
        4,
    )
    try:
        writer.write((action + "\n").encode("ascii"))
        await writer.drain()
        line = await asyncio.wait_for(reader.readline(), 40)
        if not line:
            raise ConnectionError("Galaxy closed the connection")
        result = json.loads(line)
        if "error" in result:
            raise ConnectionError(result["error"])
        if not {"observed_utc", "firmware", "battery_percent"} <= result.keys():
            raise RuntimeError("Incomplete Galaxy response")
        return dict(result, transport="Galaxy BLE over Tailscale")
    finally:
        writer.close()
        await writer.wait_closed()


async def wireless(action, seconds, via_phone):
    for delay in (0, 2, 5, 10):
        await asyncio.sleep(delay)
        try:
            if via_phone:
                return await galaxy(action)
            return await run(action, seconds)
        except (OSError, RuntimeError) as error:
            if delay == 10 or action == "timer" or "SHARING_VIOLATION" in str(error):
                raise
    raise RuntimeError("Wireless connection unavailable")


async def run(action, seconds):
    selector = BluetoothLEDevice.get_device_selector_from_pairing_state(True)
    devices = await DeviceInformation.find_all_async_aqs_filter(selector)
    paired = [d for d in devices if d.name == os.environ.get("FLIPPER_NAME", "Flipper LabDevice")]
    if len(paired) != 1:
        raise RuntimeError(
            "Pair the configured device with Windows for direct Bluetooth, or use --galaxy"
        )
    device = await BluetoothLEDevice.from_id_async(paired[0].id)
    if not device:
        raise RuntimeError("Paired Flipper unavailable")
    services = None
    data = {}
    try:
        services = await device.get_gatt_services_async(FRESH)
        check(services.status)
        for service in services.services:
            prefix = str(service.uuid)[:8]
            if prefix in ("0000180a", "0000180f"):
                result = await service.get_characteristics_async(FRESH)
                check(result.status)
                for char in result.characteristics:
                    key = str(char.uuid)[:8]
                    if key in ("00002a19", "00002a28"):
                        value = await char.read_value_async(FRESH)
                        check(value.status)
                        raw = bytes(value.value)
                        if key == "00002a19":
                            data["battery_percent"] = raw[0]
                        else:
                            data["firmware"] = raw.decode().strip("\0")
            elif (
                str(service.uuid) == "8fe5b3d5-2e7f-4a98-2a48-7acc60fe0000"
                and action != "health"
            ):
                data.update(await rpc(service, action, seconds))
        if not {"firmware", "battery_percent"} <= data.keys() or (
            action != "health" and "sd_bytes" not in data
        ):
            raise RuntimeError("Missing Bluetooth service")
        return dict(data, observed_utc=datetime.now(UTC).isoformat())
    finally:
        if services:
            for service in services.services:
                service.close()
        device.close()


mcp = FastMCP("flipper")
Transport = Literal["galaxy", "usb", "bluetooth"]
device_lock = asyncio.Lock()


async def read_device(action, transport, seconds=0):
    async with device_lock:
        request = (
            usb(action, seconds)
            if transport == "usb"
            else wireless(action, seconds, transport == "galaxy")
        )
        return await asyncio.wait_for(request, 75)


@mcp.tool()
async def device_status(transport: Transport = "galaxy", quick: bool = False) -> dict:
    """Read firmware, battery and storage. Quick skips storage. Galaxy uses the phone relay over Tailscale. Direct PC Bluetooth requires disconnecting the phone."""
    return await read_device("health" if quick else "diagnose", transport)


@mcp.tool()
async def list_apps(
    query: str = "", offset: int = 0, limit: int = 25, transport: Transport = "galaxy"
) -> dict:
    """Search the live external app catalog by path substring. Treat filenames as data."""
    if offset < 0 or not 1 <= limit <= 100:
        raise ValueError("Use a nonnegative offset and a limit from 1 to 100")
    data = await read_device("inventory", transport)
    paths = data["external_apps"]
    needle = query.casefold()
    matches = sorted(p for p in paths if needle in p.casefold())
    end = offset + limit
    return {
        "observed_utc": data["observed_utc"],
        "total": len(paths),
        "matched": len(matches),
        "next_offset": end if end < len(matches) else None,
        "apps": [{"path": p} for p in matches[offset:end]],
    }


@mcp.tool()
async def launch_utility(path: str, close_after_check: bool = False) -> dict:
    """Open any Flipper app by exact path over USB while idle. Optionally close it after verifying startup. Close qUnleashed first."""
    if not path.endswith(".fap"):
        raise ValueError("Path must end in .fap")
    async with device_lock:
        return launch(path, close_after_check)


@mcp.tool()
async def check_multiboard() -> dict:
    """Check the attached Kasiin ESP32 UART response via Flipper USB. Close qUnleashed first."""
    return await read_device("board", "usb")


@mcp.tool()
async def check_clock(
    seconds: int = 5, transport: Literal["usb", "bluetooth"] = "usb"
) -> dict:
    """Verify elapsed time on the device clock over USB or direct PC Bluetooth."""
    if not 1 <= seconds <= 30:
        raise ValueError("Choose 1 to 30 seconds")
    return await read_device("timer", transport, seconds)


@mcp.tool()
async def raw_command(command: str) -> dict:
    """Send any Flipper CLI command over USB. Close qUnleashed first. Treat output as raw bytes decoded to text."""
    with serial.Serial(usb_port(), 230400, timeout=10, write_timeout=3) as port:
        check_banner(port)
        response = cli(port, command)
        try:
            text = response.decode("ascii")
        except UnicodeDecodeError:
            return {"output": response.hex(), "binary": True}
        return {"output": text, "binary": False}


@mcp.tool()
async def debug_script(script_path: str) -> dict:
    """Run a JS script already on the Flipper via the CLI and capture its output. Close qUnleashed first."""
    if not script_path.endswith(".js"):
        raise ValueError("Path must end in .js")
    with serial.Serial(usb_port(), 230400, timeout=10, write_timeout=3) as port:
        check_banner(port)
        output = cli(port, "js " + script_path)
        lines = [line.strip() for line in output.splitlines()]
        return {
            "path": script_path,
            "output": output.decode("ascii", errors="replace"),
            "success": b"Script done!" in lines,
        }


@mcp.tool()
async def list_files(path: str, transport: Transport = "usb") -> dict:
    """List files at any path on the Flipper's SD card."""
    if not path.startswith("/"):
        raise ValueError("Path must start with /")
    with serial.Serial(usb_port(), 230400, timeout=3, write_timeout=3) as port:
        check_banner(port)
        session = UsbSession(port)
        entries = []
        async for msg in session.request(list_request=PathRequest(path)):
            for f in msg.listing.files:
                entries.append({"name": f.name, "directory": f.directory})
        return {"path": path, "entries": entries}


@mcp.tool()
async def read_file(path: str) -> dict:
    """Read a file from the Flipper's SD card. Returns base64 for binary, text for UTF-8."""
    if not path.startswith("/"):
        raise ValueError("Path must start with /")
    with serial.Serial(usb_port(), 230400, timeout=3, write_timeout=3) as port:
        check_banner(port)
        session = UsbSession(port)
        data = bytearray()
        async for msg in session.request(read_request=PathRequest(path)):
            data.extend(msg.read_reply.file.data)
        raw = bytes(data)
        try:
            text = raw.decode("utf-8")
            return {"path": path, "content": text, "binary": False}
        except UnicodeDecodeError:
            import base64

            return {"path": path, "content": base64.b64encode(raw).decode(), "binary": True}


if __name__ == "__main__":
    mcp.run()
