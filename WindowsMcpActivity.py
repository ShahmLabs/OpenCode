"""Add a visual activity cue to the pinned Windows-MCP stdio server."""

import asyncio
import os
from pathlib import Path
import sys

from fastmcp.server.middleware import Middleware
from PIL import Image, ImageDraw, ImageFont
from windows_mcp import __main__ as windows_cli, uia
from windows_mcp.desktop import control_overlay
from windows_mcp.desktop.overlay_bitmap import premultiplied_bgra
from windows_mcp.tools.control_policy import requires_control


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


class ActivityIndicator(Middleware):
    def __init__(self):
        self.lock = asyncio.Lock()

    async def on_call_tool(self, context, call_next):
        if not requires_control('balanced', context.message.name, context.message.arguments):
            return await call_next(context)
        async with self.lock:
            if context.message.name == 'InvokeControl':
                foreground_window((context.message.arguments or {}).get('window_title'))
            control_overlay.start()
            active = False
            try:
                active = control_overlay.set_active(True)
                if not active:
                    raise RuntimeError('Could not show the OpenCode desktop activity indicator.')
                return await call_next(context)
            finally:
                if active:
                    control_overlay.set_active(False)
                else:
                    control_overlay.stop()


def foreground_window(title):
    window = uia.GetForegroundControl()
    if not title or window is None or window.Name != title:
        raise ValueError('The exact named window must be in the foreground. Switch to it once with App before invoking a control.')
    return window


def register_pointer_free_action(server):
    @server.tool(name='InvokeControl')
    def invoke_control(window_title: str, control_name: str) -> str:
        """Invoke one visible, named button through accessibility without moving the pointer."""
        window = foreground_window(window_title)
        buttons = [item for item, _ in uia.WalkControl(window, maxDepth=15)
                   if item.ControlType == uia.ControlType.ButtonControl
                   and item.Name == control_name and item.IsEnabled and not item.IsOffscreen]
        if len(buttons) != 1:
            raise ValueError('Expected exactly one visible, enabled button with that name.')
        action = buttons[0].GetInvokePattern()
        if action is None or not uia.ControlsAreSame(window, uia.GetForegroundControl()):
            raise ValueError('The button cannot be invoked without using the mouse.')
        if not action.Invoke():
            raise RuntimeError('Windows accessibility did not invoke the button.')
        return f'Invoked {control_name} in {window_title}.'


if __name__ == '__main__':
    control_overlay._notice_bitmap = notice_bitmap
    server = windows_cli._build_mcp()
    server.add_middleware(ActivityIndicator())
    register_pointer_free_action(server)
    try:
        windows_cli.main(args=[*sys.argv[1:], '--no-control'])
    finally:
        control_overlay.stop()
