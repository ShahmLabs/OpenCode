"""Exercise the actual indicator with simulated input to an isolated target.

Name: windows-mcp-stop.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: windows mcp stop configuration and local workspace
Outputs: windows mcp stop results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: May launch a browser or desktop session and interact with the test target.
Recovery: Close the test target and restore the fixture before repeating.
"""

import asyncio
from pathlib import Path
import sys
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "mcp"))
import WindowsMcpActivity as activity


async def main():
    indicator = activity.ActivityIndicator()
    activity.install_indicator(indicator)
    context = SimpleNamespace(message=SimpleNamespace(name='VirtualMouse'))
    gui, const = activity.win32gui, activity.win32con
    post = gui.PostMessage
    class_name = gui.GetClassName
    events = []
    started = asyncio.Event()
    loop = asyncio.get_running_loop()

    def record(hwnd, msg, *args):
        assert hwnd == 42
        events.append(msg)
        if msg == const.WM_LBUTTONDOWN:
            loop.call_soon_threadsafe(started.set)

    async def drag(_):
        await asyncio.to_thread(activity.send_pointer, 42, 0, 0, True, (500, 500))

    with patch.object(activity, 'active_sessions', return_value=set()), \
         patch.multiple(gui, PostMessage=record, ClientToScreen=lambda h, p: p,
                        GetClassName=lambda h: 'Fixture' if h == 42 else class_name(h),
                        ScreenToClient=lambda h, p: p, ChildWindowFromPointEx=lambda *a: 0):
        running = asyncio.create_task(indicator.on_call_tool(context, drag))
        await asyncio.wait_for(started.wait(), 4)
        queued = asyncio.create_task(indicator.on_call_tool(context, drag))
        await asyncio.sleep(0)
        buttons = []
        def collect(hwnd, _):
            if (activity.win32process.GetWindowThreadProcessId(hwnd)[1] == activity.os.getpid()
                    and gui.GetClassName(hwnd).startswith('WindowsMCPControl_stop_')):
                buttons.append(hwnd)
        gui.EnumWindows(collect, None)
        assert buttons and all(gui.IsWindowVisible(h) for h in buttons)
        post(buttons[0], const.WM_MOUSEMOVE, 0, 0)
        before = loop.time()
        post(buttons[0], const.WM_LBUTTONDOWN, 0, 0)
        results = await asyncio.wait_for(asyncio.gather(running, queued), 1)
        assert all(r.structured_content == activity.STOPPED for r in results)
        assert events.count(const.WM_LBUTTONDOWN) == 1
        assert events[-1] == const.WM_LBUTTONUP and len(events) < 103
        assert activity.PointerLayer.position is None
        print(f'Cancelled drag and queue in {loop.time()-before:.3f}s on {len(buttons)} display(s)')
        started.clear()
        events.clear()

        async def move(_):
            for x in range(100):
                activity.send_pointer(42, x, 0, False)
                started.set()
                await asyncio.sleep(.01)

        running = asyncio.create_task(indicator.on_call_tool(context, move))
        await asyncio.wait_for(started.wait(), 4)
        buttons.clear()
        gui.EnumWindows(collect, None)
        before = loop.time()
        post(buttons[0], const.WM_LBUTTONDOWN, 0, 0)
        result = await asyncio.wait_for(running, 1)
        assert result.structured_content == activity.STOPPED
        assert 0 < len(events) < 100 and set(events) == {const.WM_MOUSEMOVE}
        assert activity.PointerLayer.position is None
        print(f'Cancelled movement in {loop.time()-before:.3f}s')
        assert await indicator.on_call_tool(context, lambda _: asyncio.sleep(0, result='new')) == 'new'


if __name__ == '__main__':
    try:
        asyncio.run(main())
    finally:
        activity.control_overlay.stop()
