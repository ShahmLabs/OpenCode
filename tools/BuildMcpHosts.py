"""Build the two profiled stdio hosts with the installed LLVM, uv and offline cache."""
from pathlib import Path
import subprocess
import tempfile
import tomllib

tools = Path(__file__).resolve().parent
runtime = Path("D:/AI/OpenCode/Runtime")
python = runtime / "uv-python/cpython-3.14-windows-x86_64-none"
llvm = Path("C:/Program Files/LLVM/bin")


def run(*args):
    result = subprocess.run(args, capture_output=True, text=True, creationflags=subprocess.CREATE_NO_WINDOW)
    if result.returncode:
        raise SystemExit(result.stdout + result.stderr)


def build(name, requirements):
    env = runtime / "tools/McpHosts" / name
    interpreter = env / "Scripts/python.exe"
    uv = ["uv", "--offline", "--cache-dir", runtime / "uv-cache"]
    if not interpreter.exists():
        run(*uv, "venv", "--no-project", "--python", python / "python.exe", env)
    run(*uv, "pip", "install", "--python", interpreter, *requirements)
    with tempfile.TemporaryDirectory() as tmp:
        resource = Path(tmp) / "McpHost.res"
        run(llvm / "llvm-rc.exe", "/d", name.upper(), "/fo", resource, tools / "McpHost.rc")
        output = interpreter.with_name(f"OpenCode.{name}MCP.exe")
        run(llvm / "clang-cl.exe", "/nologo", "/O2", "/W3", "/MT", "/Brepro", "-fuse-ld=lld",
            f"/I{python / 'include'}", f"/Fe{output}", f"/Fo{tmp}/",
            tools / "McpHost.c", resource, "/link", "/subsystem:windows", f"/libpath:{python / 'libs'}",
            "/delayload:python314.dll", "delayimp.lib", "shell32.lib", "pathcch.lib", "python314.lib")


if __name__ == "__main__":
    script = (tools.parent / "FlipperMcp/server.py").read_text(encoding="utf-8")
    metadata = script.split("# /// script", 1)[1].split("# ///", 1)[0]
    deps = tomllib.loads("\n".join(line.removeprefix("# ") for line in metadata.splitlines()))
    build("Flipper", deps["dependencies"])
    build("Windows", ["windows-mcp==0.9.1"])
