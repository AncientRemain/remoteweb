// Beam Remote's own window for installing, updating and removing it on Windows.
//
// The work is done by the installer electron-builder makes. Opened by hand, it starts this window instead of its
// standard pages (installer.nsh). When someone presses Install, the window starts that same file again without any
// pages ("/S"), which is also how the app updates itself, and shows how far it is.
//
//   (nothing)      install or update; --remove: remove
//   --close        no window: ends what runs from the app's folder, so its files can be replaced
//   --snap=<dir>   draws every page to a picture, for checking how they look
//
// Built by scripts/build-installer-window.js with the C# 5 compiler that comes with Windows.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using System.Windows.Shell;
using Microsoft.Win32;

namespace BeamRemoteSetup
{
    // How it ended, for installer.nsh. Anything else means this program couldn't do its part.
    static class Ended { public const int Done = 20, OpenApp = 21, Cancelled = 22, Failed = 23, StillOpen = 24; }

    class Options
    {
        public bool Remove, Close, Wait;
        public string Name = "Beam Remote", Key = "", Version = "", Exe = "", Mode = "", Dir = "", Snap = "";
        public long Size; // what the app takes up, in bytes
        public string Old = ""; // the version that is installed now
        public bool ForAll; // installed for everyone on this PC, so Windows asks for permission

        public static Options Read()
        {
            var o = new Options();
            foreach (string a in Environment.GetCommandLineArgs().Skip(1))
            {
                if (a == "--remove") o.Remove = true;
                else if (a == "--close") o.Close = true;
                else if (a == "--wait") o.Wait = true;
                else if (a.StartsWith("--name=")) o.Name = a.Substring(7);
                else if (a.StartsWith("--key=")) o.Key = a.Substring(6);
                else if (a.StartsWith("--version=")) o.Version = a.Substring(10);
                else if (a.StartsWith("--exe=")) o.Exe = a.Substring(6);
                else if (a.StartsWith("--mode=")) o.Mode = a.Substring(7);
                else if (a.StartsWith("--snap=")) o.Snap = a.Substring(7);
                else if (a.StartsWith("--size=")) { long kb; if (long.TryParse(a.Substring(7), out kb)) o.Size = kb * 1024; }
            }
            // The folder comes last and without quotes, so nothing in it can break the line.
            string line = Environment.CommandLine;
            int at = line.IndexOf(" --dir=", StringComparison.Ordinal);
            if (at >= 0) o.Dir = line.Substring(at + 7).Trim().TrimEnd('\\');
            return o;
        }

        public string App { get { return Path.Combine(Dir, Name + ".exe"); } }

        // Finds the installed copy, or the folder a new one goes into.
        public void Look()
        {
            foreach (var root in new[] { Registry.CurrentUser, Registry.LocalMachine })
            {
                using (var key = root.OpenSubKey("Software\\" + Key))
                {
                    string dir = key == null ? null : key.GetValue("InstallLocation") as string;
                    if (string.IsNullOrEmpty(dir)) continue;
                    Dir = dir.TrimEnd('\\');
                    Old = VersionOf(App);
                    if (Old == "") continue;
                    ForAll = root == Registry.LocalMachine;
                    return;
                }
            }
            IntPtr path;
            string programs = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs");
            if (SHGetKnownFolderPath(new Guid("5CD7AEE2-2219-4A67-B85D-6C9CE15660CB"), 0, IntPtr.Zero, out path) == 0) { programs = Marshal.PtrToStringUni(path); Marshal.FreeCoTaskMem(path); }
            Dir = Path.Combine(programs, Name);
        }
        [DllImport("shell32.dll")] static extern int SHGetKnownFolderPath([MarshalAs(UnmanagedType.LPStruct)] Guid id, uint flags, IntPtr token, out IntPtr path);

        public static string VersionOf(string exe)
        {
            if (!File.Exists(exe)) return "";
            return string.Join(".", Numbers(FileVersionInfo.GetVersionInfo(exe).ProductVersion ?? ""));
        }
        static int[] Numbers(string v)
        {
            var n = v.Split('.', '-').Take(3).Select(delegate(string x) { int i; return int.TryParse(x, out i) ? i : 0; }).ToList();
            while (n.Count < 3) n.Add(0);
            return n.ToArray();
        }
        public static int Compare(string a, string b)
        {
            int[] x = Numbers(a), y = Numbers(b);
            for (int i = 0; i < 3; i++) if (x[i] != y[i]) return x[i] - y[i];
            return 0;
        }
    }

    // What runs from the app's folder.
    static class Running
    {
        [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int id);
        [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder path, ref int size);

        static string PathOf(int id)
        {
            IntPtr p = OpenProcess(0x1000, false, id); // enough for programs that run as administrator too
            if (p == IntPtr.Zero) return "";
            var path = new StringBuilder(2048);
            int size = path.Capacity;
            bool ok = QueryFullProcessImageName(p, 0, path, ref size);
            CloseHandle(p);
            return ok ? path.ToString() : "";
        }

        static bool In(string path, string dir) { return path.StartsWith(dir + "\\", StringComparison.OrdinalIgnoreCase); }

        static List<int> Find(Options o, bool tunnelToo)
        {
            string data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), o.Name);
            var ids = new List<int>();
            foreach (var p in Process.GetProcesses())
            {
                using (p)
                {
                    string path = PathOf(p.Id), file = path == "" ? "" : Path.GetFileName(path);
                    if (In(path, o.Dir) && !file.StartsWith("Uninstall ", StringComparison.OrdinalIgnoreCase)) ids.Add(p.Id);
                    else if (tunnelToo && In(path, data) && file.Equals("cloudflared.exe", StringComparison.OrdinalIgnoreCase)) ids.Add(p.Id);
                }
            }
            return ids;
        }

        public static bool Any(Options o) { return Find(o, false).Count > 0; }

        // Ends the app and its Cloudflare tunnel. False when something couldn't be ended, for example because it runs as administrator.
        public static bool Close(Options o)
        {
            for (int i = 0; o.Wait && i < 50 && Find(o, true).Count > 0; i++) Thread.Sleep(100); // an update: the app is closing by itself
            for (int i = 0; i < 20; i++)
            {
                var ids = Find(o, true);
                if (ids.Count == 0) { if (i > 0) Thread.Sleep(200); return true; } // Windows lets go of the files a moment later
                foreach (int id in ids) try { using (var p = Process.GetProcessById(id)) p.Kill(); } catch { }
                Thread.Sleep(150);
            }
            return false;
        }
    }

    class Ui
    {
        readonly Options o;
        readonly string here = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\'); // the installer's temporary folder
        public readonly Window Window;
        public int Result = Ended.Cancelled;
        readonly TextBlock heading, sub, folder, step, percent, note;
        readonly FrameworkElement choices, working, track, fill;
        readonly Button go, other, closeX;
        readonly CheckBox desktop;
        bool busy;
        Action onGo, onOther;
        string hint = "";
        double shown;

        T Find<T>(string name) where T : class { return (T)Window.FindName(name); }

        public Ui(Options options)
        {
            o = options;
            using (var s = Part("window.xaml")) Window = (Window)XamlReader.Load(s);
            heading = Find<TextBlock>("Heading"); sub = Find<TextBlock>("Sub"); folder = Find<TextBlock>("Folder");
            step = Find<TextBlock>("Step"); percent = Find<TextBlock>("Percent"); note = Find<TextBlock>("Note");
            choices = Find<FrameworkElement>("Choices"); working = Find<FrameworkElement>("Working");
            track = Find<FrameworkElement>("Track"); fill = Find<FrameworkElement>("Fill");
            go = Find<Button>("Go"); other = Find<Button>("Other"); closeX = Find<Button>("CloseX");
            desktop = Find<CheckBox>("Desktop");

            var picture = Picture("icon.png");
            Find<Image>("Icon").Source = picture;
            Window.Icon = picture;
            Window.Title = Find<TextBlock>("BarText").Text = Title(o);
            Window.TaskbarItemInfo = new TaskbarItemInfo();

            WindowChrome.SetWindowChrome(Window, new WindowChrome { CaptionHeight = 38, ResizeBorderThickness = new Thickness(0), GlassFrameThickness = new Thickness(0, 0, 0, 1), CornerRadius = new CornerRadius(0) });
            foreach (var name in new[] { "Minimise", "CloseX" }) WindowChrome.SetIsHitTestVisibleInChrome(Find<Button>(name), true);
            Find<Button>("Minimise").Click += delegate { Window.WindowState = WindowState.Minimized; };
            closeX.Click += delegate { Window.Close(); };
            go.Click += delegate { if (onGo != null) onGo(); };
            other.Click += delegate { if (onOther != null) onOther(); };
            Find<Button>("Change").Click += delegate { ChangeFolder(); };
            Find<FrameworkElement>("DesktopRow").MouseLeftButtonUp += delegate { if (!desktop.IsMouseOver) desktop.IsChecked = !desktop.IsChecked; };
            Window.Closing += delegate(object s, System.ComponentModel.CancelEventArgs e) { if (busy) e.Cancel = true; };
            Window.PreviewKeyDown += delegate(object s, KeyEventArgs e) { if (e.Key == Key.Escape && !busy) { e.Handled = true; Window.Close(); } };
            Window.SourceInitialized += delegate { Corners(); };
            if (Environment.GetEnvironmentVariable("BEAM_SETUP_OFFSCREEN") != null) // automatic checks, without getting in anyone's way
            {
                Window.WindowStartupLocation = WindowStartupLocation.Manual;
                Window.Left = Window.Top = -4000;
                Window.ShowActivated = Window.ShowInTaskbar = false;
            }
            else Window.Loaded += delegate { Window.Activate(); go.Focus(); };
        }

        public static string Title(Options o) { return o.Remove ? "Remove " + o.Name : o.Name + " Setup"; }

        static Stream Part(string name) { return Assembly.GetExecutingAssembly().GetManifestResourceStream(name); }
        static BitmapImage Picture(string name)
        {
            using (var s = Part(name))
            {
                var b = new BitmapImage();
                b.BeginInit(); b.CacheOption = BitmapCacheOption.OnLoad; b.StreamSource = s; b.EndInit();
                b.Freeze();
                return b;
            }
        }

        // Windows 11 rounds the window and draws its edge; Windows 10 keeps the edge from window.xaml.
        [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr window, int what, ref int value, int size);
        void Corners()
        {
            if (Environment.OSVersion.Version.Build < 22000) return;
            IntPtr w = new WindowInteropHelper(Window).Handle;
            int round = 2, edge = 0x002C2725; // blue, green, red
            DwmSetWindowAttribute(w, 33, ref round, 4);
            DwmSetWindowAttribute(w, 34, ref edge, 4);
            Find<Border>("Root").BorderThickness = new Thickness(0);
        }

        // ------------------------------------------------------------ pages
        void Show(string title, string text, string goText, Action goDo, string otherText, Action otherDo, string noteText)
        {
            heading.Text = title;
            sub.Text = text;
            go.Content = goText; onGo = goDo;
            go.Visibility = goText == null ? Visibility.Collapsed : Visibility.Visible;
            working.Visibility = goText == null ? Visibility.Visible : Visibility.Collapsed;
            other.Content = otherText; onOther = otherDo;
            other.Visibility = otherText == null ? Visibility.Collapsed : Visibility.Visible;
            closeX.IsEnabled = !busy;
            closeX.Opacity = busy ? 0.35 : 1;
            choices.IsEnabled = !busy;
            choices.Opacity = busy ? 0.5 : 1;
            hint = noteText ?? "";
            Say(null);
            if (goText != null) go.Focus();
        }
        void Say(string problem)
        {
            note.Text = problem ?? hint;
            note.Foreground = new SolidColorBrush(problem != null ? Color.FromRgb(0xF0, 0x7B, 0x73) : Color.FromRgb(0x7E, 0x82, 0x8A));
        }
        string VersionLine { get { return "Version " + o.Version + " for Windows"; } }

        public void Start(bool open)
        {
            string closes = o.Name + " is open. It closes first, and anyone connected is disconnected.";
            choices.Visibility = o.Remove || o.Old != "" ? Visibility.Collapsed : Visibility.Visible;
            if (o.Remove)
            {
                Show("Remove " + o.Name + "?", "Your password, links and settings stay on this PC,\nin case you install it again." + (open ? "\n" + o.Name + " is open and closes first." : ""), "Remove", Begin, "Cancel", Window.Close, null);
                return;
            }
            ShowFolder();
            if (o.Old == "") { Show(o.Name, VersionLine, "Install", Begin, null, null, "Needs " + (o.Size / 1048576) + " MB. No administrator rights needed."); return; }
            int newer = Options.Compare(o.Version, o.Old);
            string text = newer > 0 ? "You have version " + o.Old + ". Your password and settings stay."
                : newer == 0 ? "This version is already installed. Your password and settings stay."
                : "You have version " + o.Old + ", which is newer than this one.";
            Show(o.Name, VersionLine, newer > 0 ? "Update" : newer == 0 ? "Install again" : "Install the older version", Begin, null, null, text + (open ? "\n" + closes : ""));
        }

        void Finish()
        {
            Result = Ended.Done;
            choices.Visibility = Visibility.Collapsed;
            if (o.Remove) { Show(o.Name + " is removed", "Your settings are still on this PC.", "Close", Window.Close, null, null, null); return; }
            bool update = o.Old != "";
            Show(o.Name + (update ? " is updated" : " is installed"), update ? "You now have version " + o.Version + "." : "Open it to finish setting up.",
                "Open " + o.Name, delegate { Result = Ended.OpenApp; Window.Close(); }, "Close", Window.Close, null);
        }

        void Fail(string why)
        {
            Result = Ended.Failed;
            choices.Visibility = Visibility.Collapsed;
            Show(o.Remove ? "It couldn't be removed" : "It couldn't be installed", why, "Try again", Begin, "Close", Window.Close, null);
        }
        string StillOpen { get { return o.Name + " is still open and can't be closed from here.\nRight-click its icon next to the clock, choose Quit, then try again."; } }
        static string Stopped(int code) { return "Windows or an antivirus program may have stopped it (code " + code + ").\nTry again, or restart the PC first."; }

        // ------------------------------------------------------------ the folder
        void ShowFolder() { folder.Text = o.Dir; folder.ToolTip = o.Dir; }

        void ChangeFolder()
        {
            string start = o.Dir;
            while (!string.IsNullOrEmpty(start) && !Directory.Exists(start)) start = Path.GetDirectoryName(start);
            string picked = FolderPicker.Ask(new WindowInteropHelper(Window).Handle, start, "Where should " + o.Name + " go?");
            if (picked == null) return;
            o.Dir = Own(picked);
            ShowFolder();
            Say(Problem());
        }

        // Always a folder of its own, because removing the app removes the whole folder.
        string Own(string picked)
        {
            string dir = string.Equals(Path.GetFileName(picked), o.Name, StringComparison.OrdinalIgnoreCase) ? picked : Path.Combine(picked, o.Name);
            while (HasOtherFiles(dir)) dir = Path.Combine(dir, o.Name);
            return dir;
        }
        bool HasOtherFiles(string dir) { return Directory.Exists(dir) && !File.Exists(Path.Combine(dir, o.Name + ".exe")) && Directory.EnumerateFileSystemEntries(dir).Any(); }

        // Why it can't go into this folder, or null.
        string Problem()
        {
            string settings = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), o.Name);
            if ((o.Dir + "\\").StartsWith(settings + "\\", StringComparison.OrdinalIgnoreCase)) return o.Name + " keeps its settings there. Please pick another folder.";
            try
            {
                bool made = !Directory.Exists(o.Dir);
                Directory.CreateDirectory(o.Dir);
                string test = Path.Combine(o.Dir, "beam-setup-test.tmp");
                File.WriteAllText(test, "");
                File.Delete(test);
                if (made) Directory.Delete(o.Dir);
            }
            catch { return "Windows doesn't allow installing there. Please pick another folder."; }
            // Everything is unpacked in the temporary folder first and copied from there.
            string to = Path.GetPathRoot(o.Dir), temp = Path.GetPathRoot(here);
            bool same = string.Equals(to, temp, StringComparison.OrdinalIgnoreCase);
            return Full(to, same ? o.Size * 2 : o.Size) ?? (same ? null : Full(temp, o.Size));
        }
        static string Full(string drive, long needed)
        {
            if (drive.Length > 3) return null; // a network folder
            needed += 150L * 1048576; // the installer keeps a copy of itself, for smaller updates
            return new DriveInfo(drive).AvailableFreeSpace >= needed ? null : "Drive " + drive.Substring(0, 2) + " is too full. Installing needs " + (needed / 1048576) + " MB free there.";
        }

        // ------------------------------------------------------------ the work
        async void Begin()
        {
            if (busy) return;
            string problem = o.Remove || o.Old != "" ? null : Problem();
            if (problem != null) { Say(problem); return; }
            busy = true;
            shown = 0;
            Show(o.Remove ? "Removing " + o.Name : o.Name, o.Remove ? "" : VersionLine, null, null, null, null, null);
            Progress(0, o.Remove ? "Removing…" : "Getting ready…");
            bool closed = await Task.Run(delegate { return Running.Close(o); });
            int code = closed ? await Work() : 0;
            bool done = closed && (o.Remove ? !File.Exists(o.App) : Options.VersionOf(o.App) != "" && Options.Compare(Options.VersionOf(o.App), o.Version) == 0 && (code == 0 || o.ForAll));
            if (done) { Progress(1, step.Text); await Task.Delay(350); }
            busy = false;
            Window.TaskbarItemInfo.ProgressState = TaskbarItemProgressState.None;
            if (done) Finish();
            else Fail(closed && !Running.Any(o) ? Stopped(code) : StillOpen);
        }

        // Runs the installer or uninstaller without its pages and follows it by what it has written so far.
        async Task<int> Work()
        {
            string work = Path.Combine(here, "work");
            Directory.CreateDirectory(work);
            string args = o.Remove ? "/S " + o.Mode + " _?=" + o.Dir
                : o.Old != "" ? "/S /NCRC --updated" // goes where the app already is and leaves the shortcuts as they are
                : "/S /NCRC " + (desktop.IsChecked == true ? "" : "--no-desktop-shortcut ") + "/D=" + o.Dir;
            var start = new ProcessStartInfo(o.Exe, args) { UseShellExecute = false, WorkingDirectory = here };
            start.EnvironmentVariables["TMP"] = start.EnvironmentVariables["TEMP"] = work;
            long before = o.Remove ? Math.Max(1, SizeOf(o.Dir)) : 0;
            using (var p = Process.Start(start))
            {
                while (!p.HasExited)
                {
                    await Task.Delay(150);
                    double part = await Task.Run(delegate { return o.Remove ? 1 - (double)SizeOf(o.Dir) / before : Installed(work); });
                    if (part > 0) Progress(Math.Min(part, 0.99), o.Remove ? "Removing…" : "Installing…");
                }
                return p.ExitCode;
            }
        }
        double Installed(string work)
        {
            long unpacked = 0;
            try { foreach (var d in Directory.GetDirectories(work)) unpacked += SizeOf(Path.Combine(d, "7z-out")); } catch { }
            if (unpacked == 0) return 0; // still taking the old version away
            double first = Math.Min(1, (double)unpacked / o.Size);
            return 0.03 + 0.75 * first + (first < 0.98 ? 0 : 0.2 * Math.Min(1, (double)SizeOf(o.Dir) / o.Size));
        }
        static long SizeOf(string dir)
        {
            long n = 0;
            try { foreach (var f in new DirectoryInfo(dir).EnumerateFiles("*", SearchOption.AllDirectories)) n += f.Length; } catch { }
            return n;
        }

        void Progress(double part, string text)
        {
            shown = Math.Max(shown, part); // never backwards
            step.Text = text;
            percent.Text = shown > 0 ? Math.Round(shown * 100) + "%" : "";
            Window.TaskbarItemInfo.ProgressState = TaskbarItemProgressState.Normal;
            Window.TaskbarItemInfo.ProgressValue = shown;
            if (o.Snap != "") fill.Width = 422 * shown;
            else fill.BeginAnimation(FrameworkElement.WidthProperty, new DoubleAnimation(track.ActualWidth * shown, TimeSpan.FromMilliseconds(shown > 0 ? 250 : 0)));
        }

        public void Run()
        {
            Start(Running.Any(o));
            new Application().Run(Window);
        }

        // ------------------------------------------------------------ a picture of every page
        public static void Snap(Options o)
        {
            Directory.CreateDirectory(o.Snap);
            o.Dir = @"C:\Users\You\AppData\Local\Programs\" + o.Name;
            Action<string, bool, string, Action<Ui>> page = delegate(string name, bool remove, string old, Action<Ui> make)
            {
                o.Remove = remove; o.Old = old;
                var ui = new Ui(o);
                make(ui);
                var root = (FrameworkElement)ui.Window.Content;
                var size = new Size(ui.Window.Width, ui.Window.Height);
                root.Measure(size); root.Arrange(new Rect(size)); root.UpdateLayout();
                var bmp = new RenderTargetBitmap((int)size.Width * 2, (int)size.Height * 2, 192, 192, PixelFormats.Pbgra32);
                bmp.Render(root);
                var png = new PngBitmapEncoder();
                png.Frames.Add(BitmapFrame.Create(bmp));
                using (var f = File.Create(Path.Combine(o.Snap, name + ".png"))) png.Save(f);
            };
            Action<Ui> work = delegate(Ui u) { u.Start(false); u.busy = true; u.Show(o.Remove ? "Removing " + o.Name : o.Name, o.Remove ? "" : u.VersionLine, null, null, null, null, null); u.Progress(0.64, o.Remove ? "Removing…" : "Installing…"); };
            page("1-install", false, "", delegate(Ui u) { u.Start(false); });
            page("2-installing", false, "", work);
            page("3-installed", false, "", delegate(Ui u) { u.Finish(); });
            page("4-update", false, "1.11.0", delegate(Ui u) { u.Start(true); });
            page("5-updating", false, "1.11.0", work);
            page("6-updated", false, "1.11.0", delegate(Ui u) { u.Finish(); });
            page("7-still-open", false, "", delegate(Ui u) { u.Fail(u.StillOpen); });
            page("8-stopped", false, "", delegate(Ui u) { u.Fail(Stopped(2)); });
            page("9-remove", true, "", delegate(Ui u) { u.Start(true); });
            page("10-removed", true, "", delegate(Ui u) { u.Finish(); });
        }
    }

    // Windows' own folder window (the .NET one is the old tree).
    static class FolderPicker
    {
        [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class Dialog { }
        [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IFileDialog
        {
            [PreserveSig] int Show(IntPtr owner);
            void SetFileTypes(); void SetFileTypeIndex(); void GetFileTypeIndex(); void Advise(); void Unadvise();
            void SetOptions(uint options);
            void GetOptions(out uint options);
            void SetDefaultFolder(IShellItem item);
            void SetFolder(IShellItem item);
            void GetFolder(); void GetCurrentSelection(); void SetFileName(); void GetFileName();
            void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
            void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
            void SetFileNameLabel();
            void GetResult(out IShellItem item);
        }
        [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IShellItem
        {
            void BindToHandler(); void GetParent();
            void GetDisplayName(uint kind, [MarshalAs(UnmanagedType.LPWStr)] out string name);
        }
        [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
        static extern void SHCreateItemFromParsingName(string path, IntPtr context, [In] ref Guid kind, out IShellItem item);

        public static string Ask(IntPtr owner, string start, string title)
        {
            var d = (IFileDialog)new Dialog();
            uint options;
            d.GetOptions(out options);
            d.SetOptions(options | 0x20 | 0x40); // folders, on a drive
            d.SetTitle(title);
            d.SetOkButtonLabel("Choose");
            if (!string.IsNullOrEmpty(start))
            {
                var kind = typeof(IShellItem).GUID;
                IShellItem item;
                SHCreateItemFromParsingName(start, IntPtr.Zero, ref kind, out item);
                d.SetFolder(item);
            }
            if (d.Show(owner) != 0) return null;
            IShellItem result;
            d.GetResult(out result);
            string path;
            result.GetDisplayName(0x80058000, out path);
            return path;
        }
    }

    static class Program
    {
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string kind, string title);
        [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int how);
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);

        [STAThread]
        static int Main()
        {
            try
            {
                var o = Options.Read();
                if (o.Close) return Running.Close(o) ? Ended.Done : Ended.StillOpen;
                if (o.Snap != "") { Ui.Snap(o); return Ended.Done; }
                bool first;
                using (new Mutex(true, "BeamRemoteSetup-" + o.Key, out first))
                {
                    if (!first) // opened twice: show the one that is already there
                    {
                        IntPtr there = FindWindow(null, Ui.Title(o));
                        if (there != IntPtr.Zero) { ShowWindow(there, 9); SetForegroundWindow(there); }
                        return Ended.Cancelled;
                    }
                    if (!o.Remove) o.Look();
                    var ui = new Ui(o);
                    ui.Run();
                    return ui.Result;
                }
            }
            catch { return 1; } // installer.nsh goes on with the standard pages
        }
    }
}
