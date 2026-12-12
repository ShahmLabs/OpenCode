"""Expose semantic desktop control with an activity cue."""

import asyncio
from base64 import b64encode
import ctypes
from ctypes import wintypes
from io import BytesIO
import json
import os
from pathlib import Path
import subprocess
import secrets
import sys
from time import monotonic, sleep
from typing import Literal
from urllib.request import ProxyHandler, Request, build_opener
import winreg

from fastmcp.server.middleware import Middleware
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


NEW_OUTLOOK_APP_ID = 'Microsoft.OutlookForWindows_8wekyb3d8bbwe!Microsoft.OutlookforWindows'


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
    rect = element.BoundingRectangle
    PointerLayer.position = ((rect.left + rect.right) // 2, (rect.top + rect.bottom) // 2)
    control_overlay.ripple(*PointerLayer.position)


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


def send_pointer(handle, x, y, click):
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
    PointerLayer.position = screen
    packed = win32api.MAKELONG(*local)
    win32gui.PostMessage(target, win32con.WM_MOUSEMOVE, 0, packed)
    if click:
        control_overlay.ripple(*screen)
        win32gui.PostMessage(target, win32con.WM_LBUTTONDOWN, win32con.MK_LBUTTON, packed)
        win32gui.PostMessage(target, win32con.WM_LBUTTONUP, 0, packed)



def notice_bitmap(screen_width):
    text = 'OpenCode is using your system'
    font = ImageFont.truetype(str(Path(os.environ.get('SystemRoot', r'C:\Windows')) / 'Fonts' / 'seguisb.ttf'), 15)
    left, top, right, bottom = font.getbbox(text)
    width, height = right - left + 28, bottom - top + 16
    if width + 32 > screen_width:
        return None
    notice = Image.new('RGBA', (width, height))
    draw = ImageDraw.Draw(notice)
    draw.rounded_rectangle((0, 0, width - 1, height - 1), 14, fill=(11, 38, 74, 244))
    draw.text((14 - left, 8 - top), text, font=font, fill=(255, 255, 255, 255))
    return width, height, premultiplied_bgra(notice, 1.0)


def active_sessions():
    service = Path(os.environ['LOCALAPPDATA']) / 'OpenCode-Local27B/config/opencode/service.json'
    try:
        password = json.loads(service.read_text(encoding='utf-8-sig'))['password']
        auth = b64encode(f'opencode:{password}'.encode()).decode()
        request = Request('http://127.0.0.1:28894/api/session/active',
                          headers={'Authorization': f'Basic {auth}'})
        with build_opener(ProxyHandler({})).open(request, timeout=1) as response:
            return set(json.load(response)['data'])
    except (OSError, KeyError, TypeError, ValueError):
        return set()


class ActivityIndicator(Middleware):
    def __init__(self):
        self.lock = asyncio.Lock()
        self.monitor = None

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
                    PointerLayer.position = None
                    control_overlay.set_active(False)
                    self.monitor = None

    async def on_call_tool(self, context, call_next):
        if context.message.name == 'ControlStatus':
            return await call_next(context)
        async with self.lock:
            if context.message.name == 'InvokeControl' and not (context.message.arguments or {}).get('window_id'):
                foreground_window((context.message.arguments or {}).get('window_title'))
            if self.monitor is None:
                control_overlay.start()
                if not control_overlay.set_active(True):
                    raise RuntimeError('Could not show the desktop control indicator.')
            else:
                self.monitor.cancel()
            session = None
            try:
                sessions = await asyncio.to_thread(active_sessions)
                session = next(iter(sessions)) if len(sessions) == 1 else None
                return await call_next(context)
            finally:
                self.monitor = asyncio.create_task(self.clear_when_idle(session))


def foreground_window(title):
    window = uia.GetForegroundControl()
    if not title or window is None or window.Name != title:
        raise ValueError('The exact named window must be in the foreground. Use ListWindows to obtain a window ID.')
    return window


def new_outlook_windows():
    matches = []

    def collect(handle, _):
        if win32gui.IsWindowVisible(handle) and win32gui.GetWindowText(handle):
            pid = win32process.GetWindowThreadProcessId(handle)[1]
            try:
                if Process(pid).name().casefold() == 'olk.exe':
                    matches.append({'process': 'olk.exe', 'window_id': f'{pid}:{handle}',
                                    'foreground': handle == win32gui.GetForegroundWindow()})
            except ProcessError:
                pass
        return True

    win32gui.EnumWindows(collect, None)
    return matches


def launch_outlook(edition):
    if edition == 'new':
        matches = new_outlook_windows()
        if not matches:
            os.startfile(f'shell:AppsFolder\\{NEW_OUTLOOK_APP_ID}')
        deadline = monotonic() + 15
        while not matches and monotonic() < deadline:
            sleep(0.25)
            matches = new_outlook_windows()
        if not matches:
            raise RuntimeError('No New Outlook window appeared within 15 seconds.')
        if len(matches) > 1:
            return {'windows': matches, 'instruction': 'Use ListWindows with process_name="olk.exe" to identify the target.'}
        return {'opened': 'New Outlook', **matches[0]}

    key = r'SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\OUTLOOK.EXE'
    try:
        executable = Path(winreg.QueryValue(winreg.HKEY_LOCAL_MACHINE, key))
    except FileNotFoundError as error:
        raise ValueError('Classic Outlook is not registered on this PC.') from error
    if not executable.is_absolute() or executable.name.casefold() != 'outlook.exe' or not executable.is_file():
        raise ValueError('The registered Classic Outlook executable is unavailable.')
    process = subprocess.Popen([str(executable)], stdin=subprocess.DEVNULL,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return {'requested': 'Classic Outlook', 'executable': str(executable), 'pid': process.pid}


def register_semantic_tools(server):
    frames = {}
    def window_for(window_id):
        try:
            process_id, handle = map(int, window_id.split(':'))
        except ValueError as error:
            raise ValueError('Use a window ID returned by ListWindows.') from error
        if (handle <= 0 or not win32gui.IsWindowVisible(handle)
                or win32process.GetWindowThreadProcessId(handle)[1] != process_id):
            raise ValueError('The selected window is no longer available. List open windows again.')
        return uia.ControlFromHandle(handle)

    def element_key(element):
        return '.'.join(map(str, element.GetRuntimeId() or []))

    def observed_elements(window):
        for element, _ in uia.WalkControl(window, maxDepth=45):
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
            windows, _ = windows_cli._get_desktop().get_windows()
            result = []
            for window in windows:
                if not window.name or title_contains.casefold() not in window.name.casefold():
                    continue
                try:
                    app = Process(window.process_id).name()
                except ProcessError:
                    app = None
                if process_name and (app or '').casefold() != process_name.casefold():
                    continue
                result.append({'window_id': f'{window.process_id}:{window.handle}', 'title': window.name,
                               'process': app, 'foreground': window.handle == foreground})
                if len(result) == 40:
                    break
            return result

        return await run_uia_affine(read)

    @server.tool(name='FocusWindow')
    async def focus_window(window_id: str) -> str:
        """Bring the selected window into view if needed. InspectWindow and accessibility actions usually work without this."""
        def focus():
            window = window_for(window_id)
            desktop = windows_cli._get_desktop()
            handle = window.NativeWindowHandle
            if win32gui.GetForegroundWindow() != handle:
                desktop.bring_window_to_top(handle)
                deadline = monotonic() + 1
                while win32gui.GetForegroundWindow() != handle:
                    if monotonic() >= deadline:
                        raise ValueError('Windows did not move focus to the named window.')
                    sleep(0.05)
            return f'Focused {window.Name}.'

        return await run_uia_affine(focus)

    @server.tool(name='InspectWindow')
    async def inspect_window(window_id: str, name_contains: str = '') -> dict:
        """Read window controls. Filter by name_contains for nested folders. Use InvokeControl only on items with action invoke or select."""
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

        return await run_uia_affine(read)

    @server.tool(name='OpenOutlook')
    def open_outlook(edition: Literal['new', 'classic'] = 'new') -> dict:
        """Find or open New Outlook (olk.exe), including background windows. Choose classic only if explicitly requested."""
        return launch_outlook(edition)

    def visual_targets(window_id):
        window = window_for(window_id)
        handle = window.NativeWindowHandle
        left, top = win32gui.ClientToScreen(handle, (0, 0))
        _, _, width, height = win32gui.GetClientRect(handle)
        targets = []
        for key, element in observed_elements(window):
            role = element.ControlTypeName.removesuffix('Control')
            if role not in ('Button', 'TabItem', 'Edit', 'Hyperlink', 'CheckBox') or not element.IsEnabled:
                continue
            rect = element.BoundingRectangle
            x = (rect.left + rect.right) // 2 - left
            y = (rect.top + rect.bottom) // 2 - top
            if 0 <= x < width and 0 <= y < height:
                targets.append({'role': role, 'name': element.Name[:80], 'x': x, 'y': y, 'element_id': key})
            if len(targets) >= 40:
                break
        return handle, targets

    @server.tool(name='ViewWindow')
    async def view_window(window_id: str) -> list:
        """For visual tasks, render just the selected window and return a frame ID and pixel dimensions for VirtualMouse."""
        handle, targets = await run_uia_affine(visual_targets, window_id)
        image = await asyncio.to_thread(client_image, handle)
        buffer = BytesIO()
        image.save(buffer, format='PNG')
        frame_id = secrets.token_hex(6)
        if len(frames) >= 8:
            frames.pop(next(iter(frames)))
        frames[frame_id] = (window_id, image.size, monotonic())
        return [f'Frame {frame_id}, width {image.width}, height {image.height}, origin top left. '
                f'Use these measured centers for matching controls: {json.dumps(targets)}',
                ToolImage(data=buffer.getvalue(), format='png')]

    async def pointer_action(window_id, frame_id, x, y, action):
        frame = frames.get(frame_id)
        if not frame or frame[0] != window_id or monotonic() - frame[2] > 90:
            raise ValueError('Obtain a fresh ViewWindow frame for this window.')
        handle = await run_uia_affine(lambda: window_for(window_id).NativeWindowHandle)
        width, height = frame[1]
        if win32gui.IsIconic(handle) or win32gui.GetClientRect(handle)[2:] != frame[1]:
            raise ValueError('Window geometry changed. Refresh ViewWindow.')
        if not (0 <= x < width and 0 <= y < height):
            raise ValueError('The point is outside the selected window.')
        if action == 'click':
            frames.clear()
        send_pointer(handle, x, y, action == 'click')
        return f'Virtual {action} sent at ({x}, {y}). Verify the result in the selected app.'

    @server.tool(name='MovePointer')
    async def move_pointer(window_id: str, frame_id: str, x: int, y: int) -> str:
        """Move the blue virtual pointer to a pixel from ViewWindow without clicking."""
        return await pointer_action(window_id, frame_id, x, y, 'move')

    @server.tool(name='VirtualMouse')
    async def virtual_mouse(window_id: str, frame_id: str, x: int, y: int) -> str:
        """Left-click a pixel from ViewWindow using the independent blue pointer. Reinspect to verify the app response."""
        return await pointer_action(window_id, frame_id, x, y, 'click')

    @server.tool(name='SelectTab')
    async def select_tab(window_id: str, element_id: str) -> str:
        """Select a tab from InspectWindow or ViewWindow without clicking an arbitrary button."""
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
        """Open an installed application by its exact Start Menu name. For Outlook, use OpenOutlook."""
        name = start_menu_name.strip().lower()
        if 'outlook' in name:
            raise ValueError('Use OpenOutlook to select the correct Outlook edition.')
        desktop = windows_cli._get_desktop()
        app_id = desktop.get_apps_from_start_menu().get(name)
        if not app_id:
            raise ValueError('No installed app matches the exact Start Menu name.')
        target = (resolve_known_folder_guid_path(app_id) if '\\' in app_id or os.path.exists(app_id)
                  else f'shell:AppsFolder\\{app_id}')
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
    control_overlay._Layer = PointerLayer
    control_overlay._notice_bitmap = notice_bitmap
    server = windows_cli._build_mcp()
    server.add_middleware(ActivityIndicator())
    register_semantic_tools(server)
    try:
        windows_cli.main(args=[*sys.argv[1:], '--no-control'])
    finally:
        control_overlay.stop()
