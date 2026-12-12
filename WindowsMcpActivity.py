"""Expose semantic desktop control with an activity cue."""

import asyncio
from base64 import b64encode
import json
import os
from pathlib import Path
import subprocess
import sys
from time import monotonic, sleep
from typing import Literal
from urllib.request import ProxyHandler, Request, build_opener
import winreg

from fastmcp.server.middleware import Middleware
from PIL import Image, ImageDraw, ImageFont
from psutil import Error as ProcessError, Process
import win32gui
import win32process
from windows_mcp import __main__ as windows_cli, uia
from windows_mcp.desktop import control_overlay
from windows_mcp.desktop.overlay_bitmap import premultiplied_bgra
from windows_mcp.desktop.utils import resolve_known_folder_guid_path
from windows_mcp.infrastructure import run_uia_affine


NEW_OUTLOOK_APP_ID = 'Microsoft.OutlookForWindows_8wekyb3d8bbwe!Microsoft.OutlookforWindows'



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


def launch_outlook(edition):
    if edition == 'new':
        os.startfile(f'shell:AppsFolder\\{NEW_OUTLOOK_APP_ID}')
        deadline = monotonic() + 15
        while monotonic() < deadline:
            handle = win32gui.GetForegroundWindow()
            if handle:
                pid = win32process.GetWindowThreadProcessId(handle)[1]
                try:
                    if Process(pid).name().casefold() == 'olk.exe' and win32gui.GetWindowText(handle):
                        return {'opened': 'New Outlook', 'process': 'olk.exe',
                                'window_id': f'{pid}:{handle}', 'foreground': True}
                except ProcessError:
                    pass
            sleep(0.25)
        raise RuntimeError('New Outlook activation was requested but its foreground window was not confirmed. '
                           'Check ListWindows with process_name="olk.exe" before any further action.')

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
        for element, _ in uia.WalkControl(window, maxDepth=15):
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
        """Read the selected window's accessibility elements without changing focus. Return element IDs for one action followed by a fresh inspection."""
        def read():
            window = window_for(window_id)
            elements = []
            for key, element in observed_elements(window):
                name = element.Name
                role = element.ControlTypeName.removesuffix('Control')
                if (name or role == 'Edit') and name_contains.casefold() in name.casefold():
                    elements.append({'element_id': key, 'name': name[:300], 'role': role, 'enabled': element.IsEnabled})
                    if len(elements) > 60:
                        break
            return {'window': window.Name, 'elements': elements[:60], 'truncated': len(elements) > 60}

        return await run_uia_affine(read)

    @server.tool(name='OpenOutlook')
    def open_outlook(edition: Literal['new', 'classic'] = 'new') -> dict:
        """Open Outlook (New Outlook, olk.exe) and return its foreground window ID. Choose classic only if explicitly requested."""
        return launch_outlook(edition)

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
        """Invoke one element from the latest InspectWindow result using window_id and element_id. Inspect again to verify the outcome."""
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
            action = element.GetPattern(uia.PatternId.InvokePattern)
            if action is None:
                raise ValueError('The selected control does not expose an accessibility invoke action.')
            name, title = element.Name, window.Name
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
            if not pattern.SetValue(value) or pattern.Value != value:
                raise RuntimeError('The accessibility value could not be verified. Inspect before retrying.')
            return 'The selected element contains the requested value.'

        return await run_uia_affine(set_value)


if __name__ == '__main__':
    control_overlay._notice_bitmap = notice_bitmap
    server = windows_cli._build_mcp()
    server.add_middleware(ActivityIndicator())
    register_semantic_tools(server)
    try:
        windows_cli.main(args=[*sys.argv[1:], '--no-control'])
    finally:
        control_overlay.stop()
