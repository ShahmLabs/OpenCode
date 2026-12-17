using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;
using Microsoft.Data.Sqlite;

class Activity
{
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out int pid);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr window, int index);
    [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr window, int index, int value);

    static readonly string Database = Path.Combine(Environment.GetFolderPath(
        Environment.SpecialFolder.UserProfile), ".local", "share", "opencode", "opencode.db");

    static string Shell(string command)
    {
        // Never echo arbitrary arguments, environment values or command output.
        var program = Regex.Match(command, @"^(?:cd\s+[^&\r\n]+&&\s*)?(?:rtk\s+)?([\w.-]+)").Groups[1].Value;
        if (program == "docker" && command.Contains("docker compose "))
        {
            if (Regex.IsMatch(command, @"\sbuild(?:\s|$)")) return "Building Docker images";
            if (Regex.IsMatch(command, @"\slogs(?:\s|$)")) return "Reading Docker logs";
            if (Regex.IsMatch(command, @"\sps(?:\s|$)")) return "Checking container status";
            if (Regex.IsMatch(command, @"\sup(?:\s|$)")) return "Starting Docker services";
        }
        return program == "" ? "Running shell command" : "Running " + program;
    }

    static string? Describe(string session, string native)
    {
        using var db = new SqliteConnection(new SqliteConnectionStringBuilder {
            DataSource = Database, Mode = SqliteOpenMode.ReadOnly, DefaultTimeout = 1
        }.ToString());
        db.Open();
        using var query = db.CreateCommand();
        query.CommandText = """
            WITH latest AS (
              SELECT id, type, time_updated FROM session_message
              WHERE session_id=$id AND type IN ('assistant','user','compaction','idle')
              ORDER BY seq DESC LIMIT 1
            )
            SELECT m.type, p.type, p.data->>'name', p.data->>'$.state.status',
                   p.data->>'$.state.input.command', p.data->>'$.state.input.filePath',
                   coalesce(p.time_updated,m.time_updated,s.time_busy)
            FROM session_v2 s LEFT JOIN latest m ON 1
            LEFT JOIN session_part p ON p.message_id=m.id
            WHERE s.id=$id AND s.time_busy>coalesce(s.time_idle,0)
            ORDER BY (p.type='tool' AND p.data->>'$.state.status' IN ('running','streaming')) DESC,
                     p.ordinal DESC LIMIT 1
            """;
        query.Parameters.AddWithValue("$id", session);
        using var row = query.ExecuteReader();
        if (!row.Read()) return null;
        string Field(int i) => row.IsDBNull(i) ? "" : row.GetString(i);
        var tool = Field(2);
        var name = Path.GetFileName(Field(5));
        var task = tool switch {
            "shell" => Shell(Field(4)),
            "read" => "Reading " + name, "edit" => "Editing " + name, "write" => "Writing " + name,
            "grep" or "glob" => "Searching files", "execute" => "Running code",
            "subagent" or "task" => "Waiting for subagent", "webfetch" => "Fetching page",
            _ => tool
        };
        if (native is "Waiting for your answer" or "Waiting for approval")
            return Field(3) == "running" ? "Paused · " + task : null;

        var label = (Field(0), Field(1), Field(3)) switch {
            _ when native == "Thinking" => "Reasoning",
            ("compaction", _, _) => "Compacting context",
            (_, "tool", "streaming") => "Preparing " + tool,
            (_, "tool", "running") => task,
            (_, "tool", "error") => tool + " failed · waiting for model",
            (_, "tool", "completed") => tool + " finished · waiting for model",
            (_, "reasoning", _) => "Reasoning",
            (_, "text", _) => "Writing response",
            _ => "Waiting for model"
        };
        return Timed(label, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - row.GetInt64(6));
    }

    static string Timed(string label, long milliseconds)
    {
        var age = TimeSpan.FromMilliseconds(Math.Max(0, milliseconds));
        var elapsed = $"{(int)age.TotalMinutes}m {age.Seconds:00}s";
        return label + (age.TotalSeconds >= 90 ? " · no recorded update for " : " · ") + elapsed;
    }

    static AutomationElement? Find(AutomationElement parent, string id) =>
        parent.FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.AutomationIdProperty, id));

    [STAThread]
    static void Main(string[] args)
    {
        var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
        var text = new TextBlock { FontFamily = new FontFamily("Segoe UI"), FontSize = 13,
            Foreground = Brushes.LightGray, TextTrimming = TextTrimming.CharacterEllipsis,
            VerticalAlignment = VerticalAlignment.Center };
        var window = new Window { WindowStyle = WindowStyle.None, ResizeMode = ResizeMode.NoResize,
            ShowInTaskbar = false, ShowActivated = false, AllowsTransparency = true,
            Topmost = true, Background = Brushes.Transparent, Content = text };
        window.SourceInitialized += (_, _) => {
            var handle = new WindowInteropHelper(window).Handle;
            // WS_EX_TRANSPARENT | WS_EX_NOACTIVATE keeps input with OpenCode.
            SetWindowLong(handle, -20, GetWindowLong(handle, -20) | 0x08000020);
        };

        IntPtr owner = IntPtr.Zero;
        AutomationElement? pair = null;
        bool Refresh(IntPtr handle)
        {
            if (handle == IntPtr.Zero) return false;
            if (owner != handle) {
                GetWindowThreadProcessId(handle, out var pid);
                using var process = Process.GetProcessById(pid);
                if (process.ProcessName != "opencode-desktop") return false;
                owner = handle;
                pair = null;
            }
            pair ??= Find(AutomationElement.FromHandle(handle), "status-pair");
            if (pair == null) return false;
            var bounds = pair.Current.BoundingRectangle;
            var walker = TreeWalker.RawViewWalker;
            var parent = walker.GetParent(pair);
            var lane = parent == null ? null : walker.GetParent(parent);
            if (lane?.Current.AutomationId != "lane" || !lane.Current.BoundingRectangle.Contains(bounds))
                return false;

            var viewport = lane;
            while (viewport != null && !viewport.Current.AutomationId.StartsWith("scroll-ses_"))
                viewport = walker.GetParent(viewport);
            if (viewport == null || !viewport.Current.BoundingRectangle.Contains(bounds)) return false;

            string? label = null;
            var id = viewport.Current.AutomationId["scroll-".Length..];
            foreach (AutomationElement item in pair.FindAll(TreeScope.Descendants, System.Windows.Automation.Condition.TrueCondition)) {
                var key = item.Current.AutomationId;
                if (key.StartsWith("status/ses_") && key != "status/" + id) return false;
                if (key == "a" && bounds.Contains(item.Current.BoundingRectangle)) label = item.Current.Name;
            }
            if (label == null || pair.Current.IsOffscreen) return false;
            var detail = label switch {
                "Waiting for your answer" or "Waiting for approval" or
                "Working" or "Thinking" or "Waiting for shell" => Describe(id, label),
                _ => null
            };
            var right = lane.Current.BoundingRectangle.Right;
            var hint = Find(pair, "background-hint");
            if (hint != null) right = Math.Min(right, hint.Current.BoundingRectangle.Left);
            if (detail == null || right - bounds.Right < 140) return false;
            var scale = VisualTreeHelper.GetDpi(window).DpiScaleX;
            window.Left = (bounds.Right + 6) / scale;
            window.Top = bounds.Top / scale;
            window.Width = (right - bounds.Right - 8) / scale;
            window.Height = bounds.Height / scale;
            text.Text = "·  " + detail;
            return true;
        }
        if (args.Length == 1 && args[0] == "--check") {
            if (Shell(@"cd project && rtk docker compose --profile build-only build worker") != "Building Docker images"
                || Shell("git push --token secret") != "Running git"
                || !Timed("Waiting", 90000).EndsWith("no recorded update for 1m 30s"))
                throw new InvalidOperationException("Activity label check failed");
            using var process = Array.Find(Process.GetProcessesByName("opencode-desktop"), p => p.MainWindowHandle != IntPtr.Zero);
            if (process == null) { Console.WriteLine("OpenCode is closed"); return; }
            Console.WriteLine(Refresh(process.MainWindowHandle) ? $"{window.Left},{window.Top} {text.Text}" : "No active status");
            return;
        }
        using var single = new Mutex(true, @"Local\OpenCodeActivity", out var first);
        if (!first) return;
        var timer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(200) };
        long next = 0;
        timer.Tick += (_, _) => {
            var foreground = GetForegroundWindow();
            if (foreground != owner && window.IsVisible) window.Hide();
            if (Environment.TickCount64 < next) return;
            next = Environment.TickCount64 + 1000;
            try {
                if (Refresh(foreground) && foreground == GetForegroundWindow()) {
                    if (!window.IsVisible) window.Show();
                }
                else { window.Hide(); pair = null; }
            } catch (Exception ex) when (ex is ElementNotAvailableException or InvalidOperationException
                or ArgumentException or COMException or SqliteException) {
                pair = null;
                window.Hide();
            }
        };
        timer.Start();
        app.Run();
    }
}
