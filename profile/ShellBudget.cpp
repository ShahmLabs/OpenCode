#define UNICODE
#include <windows.h>
#include <stdio.h>

static int fail(const wchar_t* step) {
    fwprintf(stderr, L"Shell budget: %ls failed (Windows error %lu).\n", step, GetLastError());
    return 125;
}

// Bun puts each command in a different parent job. Share a byte budget
// across their nested jobs, serializing changes before admitting a shell.
static HANDLE admit(DWORD index) {
    HANDLE lock = CreateMutex(nullptr, FALSE, L"Local\\OpenCode.Shell.Admission");
    if (!lock) return nullptr;
    DWORD wait = WaitForSingleObject(lock, 5000);
    if (wait != WAIT_OBJECT_0 && wait != WAIT_ABANDONED) return nullptr;
    HANDLE jobs[5] = {};
    DWORD count = 1;
    for (DWORD i = 0; i < 5; ++i) {
        wchar_t name[64];
        swprintf_s(name, L"Local\\OpenCode.Shell.Budget.%lu", i);
        if (i == index) {
            // Cancellation can release the slot before the old tree exits.
            for (int attempt = 0; ; ++attempt) {
                jobs[i] = CreateJobObject(nullptr, name);
                if (!jobs[i]) return nullptr;
                if (GetLastError() != ERROR_ALREADY_EXISTS) break;
                if (attempt == 50) return nullptr;
                CloseHandle(jobs[i]);
                Sleep(20);
            }
        } else {
            jobs[i] = OpenJobObject(JOB_OBJECT_QUERY | JOB_OBJECT_SET_ATTRIBUTES, FALSE, name);
            if (jobs[i]) ++count;
            else if (GetLastError() != ERROR_FILE_NOT_FOUND) return nullptr;
        }
    }
    SIZE_T remaining = 4000000000ULL;
    const SIZE_T share = remaining / count;
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits = {};
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_JOB_MEMORY | JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    for (DWORD i = 0; i < 5; ++i) {
        if (!jobs[i] || i == index) continue;
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION used = {};
        if (!QueryInformationJobObject(jobs[i], JobObjectExtendedLimitInformation, &used, sizeof(used), nullptr))
            return nullptr;
        // Never raise an existing cap during admission or shrink below its high-water mark.
        limits.JobMemoryLimit = min(used.JobMemoryLimit, max(share, used.PeakJobMemoryUsed));
        if (!SetInformationJobObject(jobs[i], JobObjectExtendedLimitInformation, &limits, sizeof(limits)))
            return nullptr;
        if (!QueryInformationJobObject(jobs[i], JobObjectExtendedLimitInformation, &used, sizeof(used), nullptr))
            return nullptr;
        SIZE_T reserved = max(used.JobMemoryLimit, used.PeakJobMemoryUsed);
        if (reserved >= remaining) {
            SetLastError(ERROR_NOT_ENOUGH_MEMORY);
            return nullptr;
        }
        remaining -= reserved;
        CloseHandle(jobs[i]);
    }
    limits.JobMemoryLimit = remaining;
    if (!SetInformationJobObject(jobs[index], JobObjectExtendedLimitInformation, &limits, sizeof(limits)))
        return nullptr;
    if (!AssignProcessToJobObject(jobs[index], GetCurrentProcess())) return nullptr;
    ReleaseMutex(lock);
    CloseHandle(lock);
    return jobs[index];
}

int wmain() {
    wchar_t shell[MAX_PATH];
    DWORD length = GetEnvironmentVariable(L"OPENCODE_BUDGET_SHELL", shell, MAX_PATH);
    if (!length || length >= MAX_PATH) return fail(L"resolve PowerShell");
    SetEnvironmentVariable(L"OPENCODE_BUDGET_SHELL", nullptr);
    wchar_t owner[16];
    length = GetEnvironmentVariable(L"OPENCODE_BUDGET_OWNER", owner, 16);
    if (!length || length >= 16) return fail(L"resolve owner");
    SetEnvironmentVariable(L"OPENCODE_BUDGET_OWNER", nullptr);
    HANDLE host = OpenProcess(SYNCHRONIZE, FALSE, wcstoul(owner, nullptr, 10));
    if (!host) return fail(L"watch OpenCode");

    // The wrapper owns one slot until its shell exits. Windows abandons
    // the mutex automatically even if OpenCode cancels the process tree.
    HANDLE slots[6] = {host};
    for (int i = 0; i < 5; ++i) {
        wchar_t name[64];
        swprintf_s(name, L"Local\\OpenCode.Shell.Slot.%d", i);
        slots[i+1] = CreateMutex(nullptr, FALSE, name);
        if (!slots[i+1]) return fail(L"open slot");
    }
    DWORD slot = WaitForMultipleObjects(6, slots, FALSE, 90000);
    if (slot == WAIT_OBJECT_0) return 125;
    if (slot == WAIT_TIMEOUT) {
        fputws(L"Five shells are busy. Wait for a command to finish.\n", stderr);
        return 125;
    }
    if (slot == WAIT_FAILED) return fail(L"wait for slot");

    DWORD index = slot - (slot >= WAIT_ABANDONED_0 ? WAIT_ABANDONED_0 : WAIT_OBJECT_0) - 1;
    if (!admit(index)) return fail(L"reserve shared 4 GB budget");

    STARTUPINFO si = {};
    si.cb = sizeof(si);
    PROCESS_INFORMATION child = {};
    // Forward the original -Command argument without re-parsing its quotes.
    if (!CreateProcess(shell, GetCommandLine(), nullptr, nullptr, TRUE, 0, nullptr, nullptr, &si, &child))
        return fail(L"start PowerShell");
    CloseHandle(child.hThread);
    HANDLE running[] = {child.hProcess, host};
    DWORD result = WaitForMultipleObjects(2, running, FALSE, INFINITE);
    if (result == WAIT_OBJECT_0 + 1) return 125;
    if (result != WAIT_OBJECT_0) return fail(L"wait for PowerShell");
    DWORD code;
    if (!GetExitCodeProcess(child.hProcess, &code)) return fail(L"read exit status");
    return static_cast<int>(code);
}
