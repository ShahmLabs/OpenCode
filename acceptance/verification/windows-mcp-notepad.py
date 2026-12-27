"""Run the Windows-MCP Notepad acceptance check in the authorized desktop session.

Name: windows-mcp-notepad.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: windows mcp notepad configuration and local workspace
Outputs: windows mcp notepad results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: May launch a browser or desktop session and interact with the test target.
Recovery: Close the test target and restore the fixture before repeating.
"""

import asyncio
import json
import os
from pathlib import Path
import sys
import tempfile

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
import win32gui
import win32process
from windows_mcp import uia


def visible_windows():
    handles = []
    win32gui.EnumWindows(lambda hwnd, _: handles.append(hwnd) or True, None)
    return [hwnd for hwnd in handles if win32gui.IsWindowVisible(hwnd)]


def text_of(control):
    value = control.GetPattern(uia.PatternId.ValuePattern)
    if value is not None:
        return value.Value
    text = control.GetPattern(uia.PatternId.TextPattern)
    return text.DocumentRange.GetText(-1) if text is not None else None


def click_point(control, pid):
    rectangle = control.BoundingRectangle
    point = ((rectangle.left + rectangle.right) // 2, (rectangle.top + rectangle.bottom) // 2)
    if win32process.GetWindowThreadProcessId(win32gui.WindowFromPoint(point))[1] != pid:
        raise RuntimeError('The fixture control is obscured by another process.')
    return list(point)


def indicator_windows():
    return {win32gui.GetClassName(hwnd) for hwnd in visible_windows()
            if win32gui.GetClassName(hwnd).startswith('WindowsMCPControl_')}


async def verify(source, document, result, errors, activity=None):
    if any('notepad' in win32gui.GetWindowText(hwnd).casefold() for hwnd in visible_windows()):
        raise RuntimeError('A Notepad window already exists. The native check will not reuse it.')

    startup = [str(activity)] if activity else ['-m', 'windows_mcp']
    params = StdioServerParameters(command=sys.executable, args=[
        '-B', *startup, 'serve', '--transport', 'stdio', '--no-control',
        '--exclude-tools', 'PowerShell,Registry,FileSystem',
    ], env={'ANONYMIZED_TELEMETRY': 'false'})
    async with stdio_client(params, errlog=errors) as (reader, writer):
        async with ClientSession(reader, writer, read_timeout_seconds=30) as session:
            info = await session.initialize()
            result['server'] = {'name': info.server_info.name, 'version': info.server_info.version}

            async def call(tool, **arguments):
                reply = await session.call_tool(tool, arguments)
                text = '\n'.join(part.text for part in reply.content if part.type == 'text')
                result['calls'].append({'tool': tool, 'error': reply.is_error})
                if reply.is_error or text.lstrip().startswith('Error:'):
                    raise RuntimeError(f'{tool} failed.')

            await call('App', mode='launch_executable', executable=str(
                Path(os.environ['SystemRoot']) / 'System32' / 'notepad.exe'), args=[str(document)])
            for _ in range(32):
                matches = [hwnd for hwnd in visible_windows() if document.stem in win32gui.GetWindowText(hwnd)]
                if len(matches) == 1:
                    await call('App', mode='switch', name=win32gui.GetWindowText(matches[0]))
                    break
                await asyncio.sleep(0.25)
            await call('WaitFor', condition='active_window', window_name=document.stem, timeout=12)
            hwnd = win32gui.GetForegroundWindow()
            if document.stem not in win32gui.GetWindowText(hwnd):
                raise RuntimeError('The disposable file did not become active in Notepad.')
            pid = win32process.GetWindowThreadProcessId(hwnd)[1]
            editor = uia.GetFocusedControl()
            if editor is None or editor.ProcessId != pid or text_of(editor) not in ('', '\r', '\n'):
                raise RuntimeError('The foreground window has no focused, empty fixture editor.')

            typing = asyncio.create_task(call('Type', loc=click_point(editor, pid), text=source))
            if activity:
                visible = set()
                while not typing.done():
                    visible.update(indicator_windows())
                    await asyncio.sleep(0.1)
                result['indicator_visible_during_input'] = (
                    any('_notice_' in name and '_notice_glow_' not in name for name in visible)
                    and any('_top_' in name for name in visible)
                )
            await typing
            if win32gui.GetForegroundWindow() != hwnd:
                raise RuntimeError('Notepad lost focus during input.')
            observed = text_of(uia.GetFocusedControl())
            result['exact_desktop_readback'] = isinstance(observed, str) and observed.replace('\r\n', '\n').replace('\r', '\n') == source
            if not result['exact_desktop_readback']:
                raise RuntimeError('The Notepad accessibility text differed from the fixture.')

            await call('Shortcut', shortcut='Ctrl+W')
            for _ in range(24):
                dialog = win32gui.GetForegroundWindow()
                if dialog and win32process.GetWindowThreadProcessId(dialog)[1] == pid:
                    root = uia.ControlFromHandle(dialog)
                    discard = root.ButtonControl(Name="Don't save", searchDepth=8) if root else None
                    if discard and discard.Exists(0, 0):
                        if activity:
                            cursor = win32gui.GetCursorPos()
                            await call('InvokeControl', window_title=root.Name, control_name="Don't save")
                            result['invoke_kept_cursor'] = cursor == win32gui.GetCursorPos()
                        else:
                            await call('Click', loc=click_point(discard, pid))
                        break
                await asyncio.sleep(0.25)
            for _ in range(20):
                if not win32gui.IsWindowVisible(hwnd):
                    break
                await asyncio.sleep(0.25)
            result['closed'] = not win32gui.IsWindowVisible(hwnd)
            result['original_file_unchanged'] = document.read_bytes() == b''
            if not result['closed'] or not result['original_file_unchanged']:
                raise RuntimeError('The fixture window did not close without saving.')
            if activity:
                result['indicator_hidden_after_input'] = not indicator_windows()
                if not all(result.get(field) for field in ('indicator_visible_during_input',
                           'indicator_hidden_after_input', 'invoke_kept_cursor')):
                    raise RuntimeError('The desktop activity or pointer verification failed.')
            result['passed'] = True


if __name__ == '__main__':
    fixture, report, *activity = map(Path, sys.argv[1:])
    result = {'passed': False, 'calls': []}
    try:
        source = fixture.read_text(encoding='utf-8')
        with tempfile.TemporaryDirectory(dir=report.parent) as temporary:
            document = Path(temporary) / f'OpenCode-MCP-{Path(temporary).name}.txt'
            document.touch()
            with report.with_suffix('.stderr.txt').open('w', encoding='utf-8') as errors:
                asyncio.run(verify(source, document, result, errors, *activity))
    except Exception as error:
        result['error'] = str(error)
        if isinstance(error, BaseExceptionGroup):
            result['errors'] = [str(item) for group in error.exceptions
                                for item in getattr(group, 'exceptions', [group])]
    report.write_text(json.dumps(result, indent=2), encoding='utf-8')
    sys.exit(0 if result['passed'] else 1)
