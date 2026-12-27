"""
Summary: Expose desktop controls with an activity indicator.
Description: OpenCode MCP startup uses local mcp requests to produce desktop actions and activity display.
Name: WindowsMcpActivity.py
Component: OpenCode
Maintainer: HomeLab
Execution: Windows host
Trigger: OpenCode MCP startup
Parameters: No required CLI parameters
Dependencies: Python and Windows MCP
Permissions: Current user with access to the managed profile
Inputs: Local MCP requests
Outputs: Desktop actions and activity display
Logging: Caller diagnostics and errors
ExitCodes: Check host or child process status on failure
SideEffects: Desktop actions and activity display
Recovery: Stop the session and inspect the client log.
Example: Inspect WindowsMcpActivity.py before invoking through OpenCode MCP startup
"""

import asyncio
from base64 import b64encode
import ctypes
from ctypes import wintypes
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import secrets
import sys
import threading
from time import monotonic, sleep
from urllib.request import ProxyHandler, Request, build_opener

from fastmcp.server.middleware import Middleware
from fastmcp.tools import ToolResult
from fastmcp.utilities.types import Image as ToolImage
from PIL import Image, ImageDraw, ImageFont
from psutil import Error as ProcessError, Process
import win32gui
import win32process
import win32con
import win32api
import win32ui
from windows_mcp import __main__ as windows_cli, uia
from windows_mcp.desktop import control_overlay
from windows_mcp.desktop.overlay_bitmap import premultiplied_bgra
from windows_mcp.desktop.utils import resolve_known_folder_guid_path
from windows_mcp.infrastructure import run_uia_affine
from windows_mcp.infrastructure.thread_affinity import UIAWorkerBusyError, uia_worker_status
from windows_mcp.tree.service import _excluded_process_names




STOPPED = {'status': 'cancelled', 'reason': 'user_stopped_control',
           'message': 'The user stopped Windows MCP computer control.'}
stopped = threading.Event()


def check_stop():
    if stopped.is_set():
        raise InterruptedError(STOPPED['message'])


class StopButton(control_overlay._Layer):
    """Only the X receives input. The notice and cursor remain click-through."""
    def __init__(self, notice, cancel):
        size = notice.height
        self.cancel = cancel
        self.hover = False
        self.images = []
        for color in ('#0b264a', '#27558a'):
            image = Image.new('RGBA', (size, size))
            pen = ImageDraw.Draw(image)
            pen.rounded_rectangle((0, 0, size-1, size-1), size//2, fill=color)
            a, b = size//3, size - size//3 - 1
            pen.line((a, a, b, b), 'white', 2)
            pen.line((b, a, a, b), 'white', 2)
            self.images.append(premultiplied_bgra(image, 1.0))
        super().__init__(notice.x + notice.width + 6, notice.y, size, size,
                         self.images[0], 'stop', breathes=False)
        style = win32gui.GetWindowLong(self.hwnd, win32con.GWL_EXSTYLE)
        win32gui.SetWindowLong(self.hwnd, win32con.GWL_EXSTYLE, style & ~win32con.WS_EX_TRANSPARENT)
        self.original = win32gui.SetWindowLong(self.hwnd, win32con.GWL_WNDPROC, self.message)
        # A native tooltip tracks this HWND without a second input surface.
        class ToolInfo(ctypes.Structure):
            _fields_ = [('size', wintypes.UINT), ('flags', wintypes.UINT), ('owner', wintypes.HWND),
                        ('target', ctypes.c_size_t), ('rect', wintypes.RECT), ('instance', wintypes.HINSTANCE),
                        ('text', wintypes.LPWSTR), ('data', wintypes.LPARAM), ('reserved', ctypes.c_void_p)]
        self.info = ToolInfo(ctypes.sizeof(ToolInfo), 0x11, self.hwnd, self.hwnd,
                             text='Stop computer control')
        self.tip = win32gui.CreateWindowEx(win32con.WS_EX_TOPMOST, 'tooltips_class32', '',
                                           win32con.WS_POPUP | 3, 0, 0, 0, 0, self.hwnd, 0, 0, None)
        win32gui.SendMessage(self.tip, win32con.WM_USER + 50, 0, ctypes.addressof(self.info))

    def message(self, hwnd, msg, wparam, lparam):
        if msg == win32con.WM_LBUTTONDOWN:
            self.cancel()
            return 0
        if msg in (win32con.WM_MOUSEMOVE, 0x02A3):
            hover = msg == win32con.WM_MOUSEMOVE
            if hover != self.hover:
                self.hover = hover
                self.draw(self.images[hover], self.x, self.y)
                if hover:
                    class Tracking(ctypes.Structure):
                        _fields_ = [('size', wintypes.DWORD), ('flags', wintypes.DWORD),
                                    ('window', wintypes.HWND), ('timeout', wintypes.DWORD)]
                    ctypes.windll.user32.TrackMouseEvent(ctypes.byref(Tracking(ctypes.sizeof(Tracking), 2, hwnd, 0)))
        return win32gui.CallWindowProc(self.original, hwnd, msg, wparam, lparam)

    def close(self):
        if getattr(self, 'tip', None) and win32gui.IsWindow(self.tip):
            win32gui.DestroyWindow(self.tip)
        super().close()


def install_indicator(activity):
    build = control_overlay._build_layers
    def with_stop(*args, **kwargs):
        layers, ring = build(*args, **kwargs)
        try:
            for layer in list(layers):
                if '_notice_' in layer.class_name and '_glow_' not in layer.class_name:
                    layers.append(StopButton(layer, activity.cancel))
            return layers, ring
        except BaseException:
            for layer in reversed(layers):
                layer.close()
            ring.close()
            raise
    control_overlay._Layer = PointerLayer
    control_overlay._notice_bitmap = notice_bitmap
    control_overlay._build_layers = with_stop


class PointerLayer(control_overlay._Layer):
    """Keep the overlay's cursor independent of Windows' physical pointer."""
    position = None

    def __init__(self, x, y, width, height, bgra, name, **kwargs):
        self.is_pointer = name == 'cursor'
        if self.is_pointer:
            arrow = Image.new('RGBA', (width, height))
            ImageDraw.Draw(arrow).polygon(
                [(1, 1), (1, 25), (7, 20), (12, 30), (17, 27), (12, 17), (21, 17)],
                fill='#2585ed', outline='white', width=2)
            bgra = premultiplied_bgra(arrow, 1.0)
            x, y = self.position or (-width, -height)
        super().__init__(x, y, width, height, bgra, name, **kwargs)

    def move(self, x, y):
        if self.is_pointer:
            x, y = self.position or (-self.width, -self.height)
        super().move(x, y)


def point_at(element):
    check_stop()
    rect = element.BoundingRectangle
    PointerLayer.position = ((rect.left + rect.right) // 2, (rect.top + rect.bottom) // 2)
    control_overlay.ripple(*PointerLayer.position)
    check_stop()


def client_image(handle):
    if win32gui.IsIconic(handle):
        raise ValueError('Restore the target window before visual inspection.')
    _, _, width, height = win32gui.GetClientRect(handle)
    if not width or not height or width * height > 24000000:
        raise ValueError('The target window has an unsupported client size.')
    source = win32gui.GetDC(handle)
    dc = win32ui.CreateDCFromHandle(source)
    memory = dc.CreateCompatibleDC()
    bitmap = win32ui.CreateBitmap()
    try:
        bitmap.CreateCompatibleBitmap(dc, width, height)
        memory.SelectObject(bitmap)
        if not ctypes.windll.user32.PrintWindow(wintypes.HWND(handle), wintypes.HDC(memory.GetSafeHdc()), 3):
            raise ValueError('The selected app could not render its window.')
        return Image.frombytes('RGB', (width, height), bitmap.GetBitmapBits(True), 'raw', 'BGRX')
    finally:
        memory.DeleteDC()
        win32gui.ReleaseDC(handle, source)
        win32gui.DeleteObject(bitmap.GetHandle())


class PointerInfo(ctypes.Structure):
    _fields_ = [
        ('kind', wintypes.UINT), ('id', wintypes.UINT), ('frame', wintypes.UINT), ('flags', wintypes.UINT),
        ('device', wintypes.HANDLE), ('target', wintypes.HWND), ('point', wintypes.POINT),
        ('other_locations', wintypes.POINT * 3), ('time', wintypes.DWORD), ('history', wintypes.UINT),
        ('input', wintypes.INT), ('keys', wintypes.DWORD), ('counter', ctypes.c_uint64), ('button', wintypes.UINT),
    ]


class PenPacket(ctypes.Structure):
    # POINTER_TYPE_INFO contains a union sized for the larger touch payload.
    _fields_ = [('kind', wintypes.UINT), ('pointer', PointerInfo), ('payload', wintypes.UINT * 12)]


def curve_points(points):
    """Sample a Catmull-Rom stroke through the supplied native pixels."""
    closed = points[0] == points[-1]
    padded = [points[-2] if closed else points[0], *points, points[1] if closed else points[-1]]
    for a, b, c, d in zip(padded, padded[1:], padded[2:], padded[3:]):
        steps = min(80, max(4, max(abs(x-y) for x, y in zip(b, c)) // 4))
        for step in range(1, steps + 1):
            t = step / steps
            yield tuple(round(q + 0.5 * t * ((r-p) + t * ((2*p-5*q+4*r-s) + t * (3*q-3*r+s-p))))
                        for p, q, r, s in zip(a, b, c, d))


def send_pen(handle, start, path):
    """Send a foreground WinUI gesture without repositioning the system mouse."""
    user = ctypes.WinDLL('user32', use_last_error=True)
    user.CreateSyntheticPointerDevice.restype = wintypes.HANDLE
    pen_type = 3
    device = wintypes.HANDLE(user.CreateSyntheticPointerDevice(pen_type, 1, 3))
    if not device:
        raise ctypes.WinError(ctypes.get_last_error())
    packet = PenPacket(kind=pen_type, pointer=PointerInfo(kind=pen_type))

    def inject(flags):
        packet.pointer.flags = flags
        if not user.InjectSyntheticPointerInput(device, ctypes.byref(packet), 1):
            raise ctypes.WinError(ctypes.get_last_error())

    def position(point):
        check_stop()
        target = win32gui.WindowFromPoint(point)
        if (win32gui.GetForegroundWindow() != handle or not target
                or win32gui.GetAncestor(target, win32con.GA_ROOT) != handle):
            raise ValueError('WinUI needs a visible foreground target. Check the window before retrying.')
        packet.pointer.point = wintypes.POINT(*point)
        PointerLayer.position = point

    try:
        position(start)
        control_overlay.ripple(*start)
        inject(0x10006)  # DOWN | INRANGE | INCONTACT
        try:
            for point in path:
                sleep(0.01)
                position(point)
                inject(0x20006)  # UPDATE | INRANGE | INCONTACT
        finally:
            sleep(0.01)
            inject(0x40000)  # UP at the last confirmed point
    finally:
        user.DestroySyntheticPointerDevice(device)


def send_pointer(handle, x, y, click, end=None, curve=None):
    check_stop()
    screen = win32gui.ClientToScreen(handle, (x, y))
    target = handle
    while True:
        local = win32gui.ScreenToClient(target, screen)
        child = win32gui.ChildWindowFromPointEx(target, local, 7)
        if not child or child == target:
            break
        if win32process.GetWindowThreadProcessId(child)[1] != win32process.GetWindowThreadProcessId(handle)[1]:
            raise ValueError('The target belongs to another process.')
        target = child
    pen = click and win32gui.GetClassName(target) == 'Microsoft.UI.Content.DesktopChildSiteBridge'
    path = curve or []
    if end is not None:
        dx, dy = end[0] - x, end[1] - y
        steps = 40 if pen else min(100, max(2, max(abs(dx), abs(dy)) // 5))
        path = [(x + round(dx * i / steps), y + round(dy * i / steps)) for i in range(1, steps + 1)]
    if pen:
        send_pen(handle, screen, [win32gui.ClientToScreen(handle, point) for point in path])
        return
    PointerLayer.position = screen
    packed = win32api.MAKELONG(*local)
    check_stop()
    win32gui.PostMessage(target, win32con.WM_MOUSEMOVE, 0, packed)
    if click:
        control_overlay.ripple(*screen)
        check_stop()
        win32gui.PostMessage(target, win32con.WM_LBUTTONDOWN, win32con.MK_LBUTTON, packed)
        try:
            for px, py in path:
                check_stop()
                packed = win32api.MAKELONG(local[0] + px - x, local[1] + py - y)
                PointerLayer.position = screen[0] + px - x, screen[1] + py - y
                win32gui.PostMessage(target, win32con.WM_MOUSEMOVE, win32con.MK_LBUTTON, packed)
                sleep(0.005)
        finally:
            win32gui.PostMessage(target, win32con.WM_LBUTTONUP, 0, packed)



def notice_bitmap(screen_width):
    text = 'OpenCode is using your system'
    font = ImageFont.truetype(str(Path(os.environ.get('SystemRoot', r'C:\Windows')) / 'Fonts' / 'seguisb.ttf'), 15)
    left, top, right, bottom = font.getbbox(text)
    width, height = right - left + 28, bottom - top + 16
    if width + 2 * (height + 6) > screen_width:
        return None
    notice = Image.new('RGBA', (width, height))
    draw = ImageDraw.Draw(notice)
    draw.rounded_rectangle((0, 0, width - 1, height - 1), 14, fill=(11, 38, 74, 244))
    draw.text((14 - left, 8 - top), text, font=font, fill=(255, 255, 255, 255))
    return width, height, premultiplied_bgra(notice, 1.0)


def active_sessions():
    service = Path('D:/AI/OpenCode/Runtime') / 'config/opencode/service.json'
    try:
        password = json.loads(service.read_text(encoding='utf-8-sig'))['password']
        auth = b64encode(f'opencode:{password}'.encode()).decode()
        request = Request('http://127.0.0.1:28894/api/session/active',
                          headers={'Authorization': f'Basic {auth}'})
        with build_opener(ProxyHandler({})).open(request, timeout=0.6) as response:
            return set(json.load(response)['data'])
    except (OSError, KeyError, TypeError, ValueError):
        return set()


class ActivityIndicator(Middleware):
    def __init__(self):
        self.lock = asyncio.Lock()
        self.monitor = None
        self.session = None
        self.last_view = None
        self.epoch = 0
        self.running = False
        self.pending_stop = False

    def cancel(self):
        stopped.set()
        self.epoch += 1
        self.pending_stop = not self.running
        PointerLayer.position = None
        threading.Thread(target=control_overlay.set_active, args=(False,), daemon=True).start()

    async def clear_when_idle(self, session):
        try:
            while session:
                await asyncio.sleep(0.5)
                if session not in await asyncio.to_thread(active_sessions):
                    break
            if not session:
                await asyncio.sleep(1)
        finally:
            async with self.lock:
                if self.monitor is asyncio.current_task():
                    self.last_view = None
                    PointerLayer.position = None
                    control_overlay.set_active(False)
                    self.monitor = None

    async def on_call_tool(self, context, call_next):
        if context.message.name == 'ControlStatus':
            return await call_next(context)
        epoch = self.epoch
        def cancelled():
            return ToolResult(content=json.dumps(STOPPED), structured_content=STOPPED, is_error=True)
        async with self.lock:
            if epoch != self.epoch or self.pending_stop:
                self.pending_stop = False
                return cancelled()
            stopped.clear()
            if context.message.name == 'InvokeControl' and not (context.message.arguments or {}).get('window_id'):
                foreground_window((context.message.arguments or {}).get('window_title'))
            if self.monitor is None:
                control_overlay.start()
                if not control_overlay.set_active(True):
                    raise RuntimeError('Could not show the desktop control indicator.')
            else:
                self.monitor.cancel()
            session = None
            self.running = True
            try:
                sessions = await asyncio.to_thread(active_sessions)
                session = next(iter(sessions)) if len(sessions) == 1 else None
                if not session or session != self.session:
                    self.last_view = None
                self.session = session
                check_stop()
                result = await call_next(context)
                return cancelled() if stopped.is_set() else result
            except Exception:
                if stopped.is_set():
                    return cancelled()
                raise
            finally:
                self.running = False
                if stopped.is_set():
                    self.last_view = None
                    PointerLayer.position = None
                    control_overlay.set_active(False)
                    self.monitor = None
                else:
                    self.monitor = asyncio.create_task(self.clear_when_idle(session))


def foreground_window(title):
    window = uia.GetForegroundControl()
    if not title or window is None or window.Name != title:
        raise ValueError('The exact named window must be in the foreground. Use ListWindows to obtain a window ID.')
    return window


def register_semantic_tools(server, activity):
    frames = {}

    # The bundled status tool describes exclusive input ownership, which this profile never requests.
    server._local_provider.remove_tool('ControlStatus')

    @server.tool(name='ControlStatus')
    def control_status(release: bool = False) -> dict:
        """Report window-scoped desktop tools or stop current input."""
        if release:
            activity.cancel()
            return STOPPED
        return {
            'mode': 'window-scoped',
            'available': ['accessibility', 'window capture', 'virtual pointer', 'app launch'],
            'physical_input_owner': 'user',
            'ui_busy': uia_worker_status()['busy'],
            'next': 'Proceed with ListWindows or OpenApp. Use InspectWindow or ViewWindow on the target.',
        }

    def window_handle(window_id):
        try:
            process_id, handle = map(int, window_id.split(':'))
        except ValueError as error:
            raise ValueError('Use a window ID returned by ListWindows.') from error
        if (handle <= 0 or not win32gui.IsWindowVisible(handle)
                or win32process.GetWindowThreadProcessId(handle)[1] != process_id):
            raise ValueError('The selected window is no longer available. List open windows again.')
        return handle

    def window_for(window_id):
        return uia.ControlFromHandle(window_handle(window_id))

    def element_key(element):
        return '.'.join(map(str, element.GetRuntimeId() or []))

    def observed_elements(window):
        deadline = monotonic() + 4
        for element, _ in uia.WalkControl(window, maxDepth=45):
            if monotonic() >= deadline:
                raise TimeoutError('Control scan exceeded four seconds. Use ViewWindow instead of retrying.')
            if not element.IsOffscreen and not element.IsPassword and (key := element_key(element)):
                yield key, element

    def selected_element(window, element_id):
        for key, element in observed_elements(window):
            if key == element_id and element.IsEnabled:
                return element
        raise ValueError('The selected element is no longer actionable. Inspect the window again.')

    @server.tool(name='ListWindows')
    async def list_windows(title_contains: str = '', process_name: str = '') -> list[dict]:
        """Find a target window by title text or exact executable name. Use its returned window_id with the other tools."""
        def read():
            foreground = win32gui.GetForegroundWindow()
            excluded = _excluded_process_names()
            result = []
            for handle in windows_cli._get_desktop().get_controls_handles():
                try:
                    title = win32gui.GetWindowText(handle)
                    pid = win32process.GetWindowThreadProcessId(handle)[1]
                except win32gui.error:
                    continue  # Window closed during enumeration.
                if not title or 'Overlay' in title or title_contains.casefold() not in title.casefold():
                    continue
                try:
                    app = Process(pid).name()
                except ProcessError:
                    app = None
                name = (app or '').casefold()
                if name in excluded or (process_name and name != process_name.casefold()):
                    continue
                result.append({'window_id': f'{pid}:{handle}', 'title': title,
                               'process': app, 'foreground': handle == foreground})
                if len(result) == 40:
                    break
            return result

        return await asyncio.to_thread(read)

    @server.tool(name='FocusWindow')
    async def focus_window(window_id: str) -> str:
        """Bring the selected window into view if needed. InspectWindow and accessibility actions usually work without this."""
        def focus():
            handle = window_handle(window_id)
            desktop = windows_cli._get_desktop()
            if win32gui.GetForegroundWindow() != handle:
                check_stop()
                desktop.bring_window_to_top(handle)
                deadline = monotonic() + 1
                while win32gui.GetForegroundWindow() != handle:
                    check_stop()
                    if monotonic() >= deadline:
                        raise ValueError('Windows did not move focus to the named window.')
                    sleep(0.05)
            return f'Focused {win32gui.GetWindowText(handle)}.'

        return await asyncio.to_thread(focus)

    @server.tool(name='InspectWindow')
    async def inspect_window(window_id: str, name_contains: str = '') -> dict:
        """Read controls without screenshots. Filter by name_contains to find a named target. Use InvokeControl for invoke/select actions."""
        def read():
            window = window_for(window_id)
            elements = []
            for key, element in observed_elements(window):
                name = element.Name
                role = element.ControlTypeName.removesuffix('Control')
                if (name or role == 'Edit') and name_contains.casefold() in name.casefold():
                    item = {'element_id': key, 'name': name[:300], 'role': role, 'enabled': element.IsEnabled}
                    selection = element.GetPattern(uia.PatternId.SelectionItemPattern)
                    if selection is not None:
                        item.update(action='select', selected=selection.IsSelected)
                    elif element.GetPattern(uia.PatternId.InvokePattern) is not None:
                        item['action'] = 'invoke'
                    elements.append(item)
                    if len(elements) > 60:
                        break
            return {'window': window.Name, 'elements': elements[:60], 'truncated': len(elements) > 60}

        try:
            return await asyncio.wait_for(run_uia_affine(read), timeout=5)
        except (TimeoutError, UIAWorkerBusyError):
            return {'elements': [], 'truncated': True,
                    'next': 'Accessibility scan unavailable. Use ViewWindow with the same window_id. Do not repeat the scan.'}

    def visual_targets(window_id, name_contains):
        window = window_for(window_id)
        handle = window.NativeWindowHandle
        left, top = win32gui.ClientToScreen(handle, (0, 0))
        _, _, width, height = win32gui.GetClientRect(handle)
        targets = []
        for _, element in observed_elements(window):
            role = element.ControlTypeName.removesuffix('Control')
            if role not in ('Button', 'TabItem', 'Edit', 'Hyperlink', 'CheckBox', 'RadioButton', 'ListItem') or not element.IsEnabled:
                continue
            if name_contains and name_contains.casefold() not in element.Name.casefold():
                continue
            rect = element.BoundingRectangle
            x = (rect.left + rect.right) // 2 - left
            y = (rect.top + rect.bottom) // 2 - top
            if 0 <= x < width and 0 <= y < height:
                targets.append((element.Name[:60], x, y))
            if len(targets) > 40:
                break
        return targets

    @server.tool(name='ViewWindow')
    async def view_window(window_id: str, full_size: bool = False, name_contains: str = '') -> list:
        """Get a visual frame. Filter control centers by name_contains to locate tools or colors. Use full_size for fine detail."""
        try:
            targets = await asyncio.wait_for(run_uia_affine(visual_targets, window_id, name_contains), timeout=5)
        except (TimeoutError, UIAWorkerBusyError):
            targets = None
        handle = window_handle(window_id)
        image = await asyncio.to_thread(client_image, handle)
        native_size = image.size
        signature = (window_id, native_size, sha256(image.tobytes()).digest(), full_size)
        if not full_size:
            image.thumbnail((704, 528), Image.Resampling.LANCZOS)
        frame_id = secrets.token_hex(6)
        if len(frames) >= 8:
            frames.pop(next(iter(frames)))
        frames[frame_id] = (window_id, native_size, monotonic(), image.size)
        header = f'Frame {frame_id}, {image.width}x{image.height}.'
        if targets is None:
            header += ' Control centers unavailable. Use the image.'
            targets = []
        elif len(targets) > 40:
            header += ' First 40 centers only. Filter by name_contains for more.'
        unchanged = not full_size and signature == activity.last_view
        if unchanged and not name_contains:
            return [header + ' Unchanged. Reuse previous coordinates. If the action failed, change approach or stop.']
        centers = [[name, round(x * image.width / native_size[0]), round(y * image.height / native_size[1])]
                   for name, x, y in targets[:40]]
        header += ' Centers [name,x,y]: ' + json.dumps(centers, ensure_ascii=False, separators=(',', ':'))
        if unchanged:
            return [header + ' Image unchanged.']
        buffer = BytesIO()
        image.save(buffer, format='PNG')
        activity.last_view = signature
        return [header, ToolImage(data=buffer.getvalue(), format='png')]

    async def pointer_action(window_id, frame_id, x, y, action, end=None, curve=None):
        frame = frames.get(frame_id)
        if not frame or frame[0] != window_id or monotonic() - frame[2] > 90:
            raise ValueError('Obtain a fresh ViewWindow frame for this window.')
        handle = window_handle(window_id)
        width, height = frame[3]
        if win32gui.IsIconic(handle) or win32gui.GetClientRect(handle)[2:] != frame[1]:
            raise ValueError('Window geometry changed. Refresh ViewWindow.')
        def native(px, py):
            if not (0 <= px < width and 0 <= py < height):
                raise ValueError('The point is outside the selected window.')
            return round(px * frame[1][0] / width), round(py * frame[1][1] / height)

        start = native(x, y)
        destination = native(*end) if end else None
        path = None
        if curve is not None:
            path = list(curve_points([start, *(native(*point) for point in curve)]))
            if any(not (0 <= px < frame[1][0] and 0 <= py < frame[1][1]) for px, py in path):
                raise ValueError('The curve extends outside the selected window.')
        if action == 'click':
            for key in [key for key, value in frames.items() if value[0] == window_id]:
                del frames[key]
        await asyncio.to_thread(send_pointer, handle, *start, action == 'click', destination, path)
        return 'Drag sent.' if end or curve else f'Virtual {action} sent at ({x}, {y}).'

    @server.tool(name='MovePointer')
    async def move_pointer(window_id: str, frame_id: str, x: int, y: int) -> str:
        """Move the blue virtual pointer to a pixel from ViewWindow without clicking."""
        return await pointer_action(window_id, frame_id, x, y, 'move')

    @server.tool(name='VirtualMouse')
    async def virtual_mouse(window_id: str, frame_id: str, x: int, y: int,
                            end_x: int | None = None, end_y: int | None = None,
                            return_frame: bool | None = None,
                            curve: list[list[int]] | None = None) -> list:
        """Click at x,y. For a straight drag add end_x,end_y. For a freehand curve instead pass 2-32 subsequent [x,y] points, ending at the start to close. Drags return a fresh frame by default. Never reuse the old ID."""
        if (end_x is None) != (end_y is None):
            raise ValueError('A drag requires both end_x and end_y.')
        end = (end_x, end_y) if end_x is not None else None
        if curve is not None and (end or not 2 <= len(curve) <= 32 or any(len(point) != 2 for point in curve)):
            raise ValueError('Use 2-32 [x,y] curve points without a straight drag endpoint.')
        result = await pointer_action(window_id, frame_id, x, y, 'click', end, curve)
        if return_frame is None:
            return_frame = end is not None or curve is not None
        if not return_frame:
            return [result]
        # Posted mouse events are asynchronous. Let the window paint before sampling it.
        await asyncio.sleep(0.15)
        check_stop()
        try:
            view = await view_window(window_id)
        except Exception:
            return [result + ' No follow-up frame available. Check the window before acting again.']
        return [result, *view]

    @server.tool(name='SelectTab')
    async def select_tab(window_id: str, element_id: str) -> str:
        """Select a tab from InspectWindow without clicking an arbitrary button."""
        def select():
            element = selected_element(window_for(window_id), element_id)
            if element.ControlType != uia.ControlType.TabItemControl:
                raise ValueError('SelectTab requires a tab item.')
            pattern = element.GetPattern(uia.PatternId.SelectionItemPattern)
            if pattern is None:
                raise ValueError('This tab does not support selection.')
            point_at(element)
            if not pattern.Select() or not pattern.IsSelected:
                raise RuntimeError('Could not verify tab selection.')
            return 'Tab selected.'

        return await run_uia_affine(select)

    @server.tool(name='OpenApp')
    def open_app(start_menu_name: str) -> dict:
        """Open an installed application by its exact Start Menu name."""
        name = start_menu_name.strip().lower()
        desktop = windows_cli._get_desktop()
        app_id = desktop.get_apps_from_start_menu().get(name)
        if not app_id:
            raise ValueError('No installed app matches the exact Start Menu name.')
        target = (resolve_known_folder_guid_path(app_id) if '\\' in app_id or os.path.exists(app_id)
                  else f'shell:AppsFolder\\{app_id}')
        check_stop()
        os.startfile(target)
        return {'requested': start_menu_name}

    @server.tool(name='InvokeControl')
    async def invoke_control(window_id: str = '', element_id: str = '',
                             window_title: str = '', control_name: str = '') -> str:
        """Invoke or select an actionable element from InspectWindow, including a folder tree item. Inspect again to verify."""
        def invoke():
            if window_id:
                window = window_for(window_id)
                element = selected_element(window, element_id)
            else:
                window = foreground_window(window_title)
                buttons = [item for _, item in observed_elements(window)
                           if item.ControlType == uia.ControlType.ButtonControl
                           and item.Name == control_name and item.IsEnabled]
                if len(buttons) != 1 or not uia.ControlsAreSame(window, uia.GetForegroundControl()):
                    raise ValueError('Expected exactly one visible, enabled button in the named foreground window.')
                element = buttons[0]
            selection = element.GetPattern(uia.PatternId.SelectionItemPattern)
            if selection is not None:
                if not selection.IsSelected:
                    point_at(element)
                    if not selection.Select() or not selection.IsSelected:
                        raise RuntimeError('Could not verify selection. Inspect the window again.')
                return 'The requested item is selected.'
            action = element.GetPattern(uia.PatternId.InvokePattern)
            if action is None:
                raise ValueError('This item has no action. Inspect for an actionable child or use ViewWindow.')
            name, title = element.Name, window.Name
            point_at(element)
            if not action.Invoke():
                raise RuntimeError('Windows accessibility did not invoke the control.')
            return f'Invoked {name} in {title}.'

        return await run_uia_affine(invoke)

    @server.tool(name='SetControlValue')
    async def set_control_value(window_id: str, element_id: str, value: str) -> str:
        """Replace the value of one editable element from InspectWindow without typing into the active app."""
        def set_value():
            element = selected_element(window_for(window_id), element_id)
            pattern = element.GetPattern(uia.PatternId.ValuePattern)
            if pattern is None or pattern.IsReadOnly:
                raise ValueError('The selected element does not expose a writable accessibility value.')
            point_at(element)
            if not pattern.SetValue(value) or pattern.Value != value:
                raise RuntimeError('The accessibility value could not be verified. Inspect before retrying.')
            return 'The selected element contains the requested value.'

        return await run_uia_affine(set_value)


if __name__ == '__main__':
    windows_cli.instructions = (
        'Use window-scoped desktop tools directly. The user retains the physical mouse and keyboard. '
        'Start with ListWindows or OpenApp. Use InspectWindow for controls and ViewWindow for visual tasks. '
        'Verify each action in the target window. Respect tool permissions and user interruptions.'
    )
    server = windows_cli._build_mcp()
    activity = ActivityIndicator()
    install_indicator(activity)
    server.add_middleware(activity)
    register_semantic_tools(server, activity)
    try:
        windows_cli.main(args=[*sys.argv[1:], '--no-control'])
    finally:
        control_overlay.stop()
