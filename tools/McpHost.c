#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shlobj.h>
#include <shellapi.h>
#include <pathcch.h>
#include <Python.h>

// Keep sys.executable pointed at the environment's interpreter for Python subprocesses.
int WINAPI wWinMain(HINSTANCE instance, HINSTANCE previous, PWSTR args, int show)
{
    if (IsUserAnAdmin() || GetFileType(GetStdHandle(STD_INPUT_HANDLE)) != FILE_TYPE_PIPE)
        return 2;
    if (!LoadLibraryExW(L"D:\\AI\\OpenCode\\Runtime\\uv-python\\cpython-3.14-windows-x86_64-none\\python314.dll",
                        NULL, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32))
        return 3;
    int count;
    wchar_t **argv = CommandLineToArgvW(GetCommandLineW(), &count);
    if (!argv || count < 2) return 2;
    wchar_t interpreter[MAX_PATH];
    DWORD length = GetModuleFileNameW(NULL, interpreter, MAX_PATH);
    if (!length || length >= MAX_PATH || FAILED(PathCchRemoveFileSpec(interpreter, MAX_PATH)) ||
        FAILED(PathCchAppend(interpreter, MAX_PATH, L"python.exe")))
        return 3;

    PyConfig config;
    PyConfig_InitIsolatedConfig(&config);
    config.write_bytecode = 0;
    PyStatus status = PyConfig_SetArgv(&config, count - 1, argv + 1);
    if (!PyStatus_Exception(status))
        status = PyConfig_SetString(&config, &config.executable, interpreter);
    if (!PyStatus_Exception(status))
        status = PyConfig_SetString(&config, &config.run_filename, argv[1]);
    LocalFree(argv);
    if (!PyStatus_Exception(status)) status = Py_InitializeFromConfig(&config);
    PyConfig_Clear(&config);
    if (PyStatus_Exception(status)) return 4;
    return Py_RunMain();
}
