using System.Diagnostics;
using System.Reflection;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace ZeutrieBilderraetsel;

/// <summary>
/// Hülle um die Web-App: Die Dateien stecken in der EXE und werden unter einer festen, nur intern
/// gültigen https-Adresse ausgeliefert. Bilder und Einstellungen speichert die Web-App wie im Browser
/// (IndexedDB/localStorage) im Benutzerprofil unter %LOCALAPPDATA%\Zeutrie-Bilderraetsel.
/// </summary>
static class Program
{
    [STAThread]
    static void Main()
    {
        ApplicationConfiguration.Initialize();
        Application.Run(new MainForm());
    }
}

sealed class MainForm : Form
{
    /// <summary>Feste interne Adresse; daran hängt der Speicher der Web-App, darum nie ändern.</summary>
    const string Host = "app.zeutrie.invalid";
    const string RuntimeDownload = "https://go.microsoft.com/fwlink/p/?LinkId=2124703";

    readonly WebView2 web = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(0x1E, 0x14, 0x12) };
    readonly Assembly asm = Assembly.GetExecutingAssembly();
    FormWindowState stateBeforeFullscreen = FormWindowState.Maximized;

    public MainForm()
    {
        Text = "Zeutrie-Bilderrätsel";
        Icon = Icon.ExtractAssociatedIcon(Environment.ProcessPath!);
        BackColor = Color.FromArgb(0x1E, 0x14, 0x12);
        MinimumSize = new Size(640, 480);
        Size = new Size(1280, 800);
        StartPosition = FormStartPosition.CenterScreen;
        WindowState = FormWindowState.Maximized;
        Controls.Add(web);
        Load += async (_, _) => await StartAsync();
    }

    async Task StartAsync()
    {
        try
        {
            var dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Zeutrie-Bilderraetsel");
            // Nur für automatische Tests: ZEUTRIE_DEBUG_PORT öffnet den Fernzugriff der Entwicklerwerkzeuge (nur lokal)
            var debugPort = Environment.GetEnvironmentVariable("ZEUTRIE_DEBUG_PORT");
            var options = new CoreWebView2EnvironmentOptions(int.TryParse(debugPort, out var port) ? $"--remote-debugging-port={port}" : null);
            var env = await CoreWebView2Environment.CreateAsync(null, dataDir, options);
            await web.EnsureCoreWebView2Async(env);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            var answer = MessageBox.Show(this,
                "Für das Bilderrätsel wird die „Microsoft Edge WebView2 Runtime“ benötigt. Sie ist auf Windows 10 und 11 normalerweise schon vorhanden.\n\nJetzt die Download-Seite von Microsoft öffnen?",
                Text, MessageBoxButtons.YesNo, MessageBoxIcon.Information);
            if (answer == DialogResult.Yes) OpenExternal(RuntimeDownload);
            Close();
            return;
        }

        var core = web.CoreWebView2;
        core.Settings.AreDevToolsEnabled = Debugger.IsAttached;
        core.Settings.AreBrowserAcceleratorKeysEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.IsZoomControlEnabled = false;
        core.Settings.IsGeneralAutofillEnabled = false;
        core.Settings.IsPasswordAutosaveEnabled = false;

        core.AddWebResourceRequestedFilter($"https://{Host}/*", CoreWebView2WebResourceContext.All);
        core.WebResourceRequested += (_, e) => e.Response = Serve(core, e.Request.Uri);

        // Vollbild der Seite (Taste F oder Knopf) = randloses Fenster über den ganzen Bildschirm
        core.ContainsFullScreenElementChanged += (_, _) => SetFullscreen(core.ContainsFullScreenElement);

        // Fremde Adressen nie im App-Fenster öffnen, sondern im Standardbrowser
        core.NewWindowRequested += (_, e) => { e.Handled = true; OpenExternal(e.Uri); };
        core.NavigationStarting += (_, e) =>
        {
            if (Uri.TryCreate(e.Uri, UriKind.Absolute, out var u) && u.Host != Host && u.Scheme != "blob" && u.Scheme != "data")
            {
                e.Cancel = true;
                OpenExternal(e.Uri);
            }
        };
        core.DocumentTitleChanged += (_, _) => { if (!string.IsNullOrWhiteSpace(core.DocumentTitle)) Text = core.DocumentTitle; };

        core.Navigate($"https://{Host}/index.html");
    }

    CoreWebView2WebResourceResponse Serve(CoreWebView2 core, string uri)
    {
        var path = new Uri(uri).AbsolutePath.TrimStart('/');
        if (path.Length == 0) path = "index.html";
        var stream = asm.GetManifestResourceStream("web/" + path);
        if (stream == null) return core.Environment.CreateWebResourceResponse(null, 404, "Not Found", "");
        var type = Path.GetExtension(path).ToLowerInvariant() switch
        {
            ".html" => "text/html; charset=utf-8",
            ".css" => "text/css; charset=utf-8",
            ".js" => "text/javascript; charset=utf-8",
            ".png" => "image/png",
            ".svg" => "image/svg+xml",
            ".webmanifest" => "application/manifest+json",
            _ => "application/octet-stream",
        };
        return core.Environment.CreateWebResourceResponse(stream, 200, "OK", $"Content-Type: {type}\nCache-Control: no-cache");
    }

    void SetFullscreen(bool on)
    {
        if (on)
        {
            stateBeforeFullscreen = WindowState;
            FormBorderStyle = FormBorderStyle.None;
            WindowState = FormWindowState.Normal; // nötig, damit Maximized die Taskleiste überdeckt
            WindowState = FormWindowState.Maximized;
        }
        else
        {
            FormBorderStyle = FormBorderStyle.Sizable;
            WindowState = stateBeforeFullscreen;
        }
    }

    static void OpenExternal(string url)
    {
        if (!url.StartsWith("https://", StringComparison.OrdinalIgnoreCase) && !url.StartsWith("http://", StringComparison.OrdinalIgnoreCase)) return;
        try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); } catch { }
    }
}
