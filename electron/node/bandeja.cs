// Ícone na bandeja do modo "App fechado" (mesmo comportamento do bandeja.ps1, gastando menos RAM).
// Compilar no Windows: npm run bandeja
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Text;
using System.Windows.Forms;

[assembly: AssemblyTitle("PokeIdleNode")]
[assembly: AssemblyProduct("Pokemultidle")]

static class Bandeja
{
    static NotifyIcon icone;
    static string dica = "";

    static string Env(string nome) { return Environment.GetEnvironmentVariable(nome) ?? ""; }

    // UseShellExecute = true: o processo aberto não herda a entrada/saída do Node, que estão desligadas
    static void Abrir(string arquivo, string argumentos)
    {
        try
        {
            ProcessStartInfo info = new ProcessStartInfo(arquivo, argumentos);
            info.UseShellExecute = true;
            Process.Start(info);
        }
        catch (Exception e) { MessageBox.Show(e.Message, "Pokemultidle"); }
    }

    static void AbrirConsole()
    {
        string script = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "console.ps1").Replace("'", "''");
        // um PowerShell escondido, que sai logo em seguida, abre o console com Start-Process (como o bandeja.ps1 fazia);
        // aberto direto pelo .exe, o Windows Terminal deixava a janela aberta depois do "fechar"
        string comando = "Start-Process powershell.exe -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File \\\"" + script + "\\\"'";
        try
        {
            ProcessStartInfo info = new ProcessStartInfo("powershell.exe", "-NoProfile -Command \"" + comando + "\"");
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            using (Process.Start(info)) { }
        }
        catch (Exception e) { MessageBox.Show(e.Message, "Pokemultidle"); }
    }

    static void AbrirApp()
    {
        // em desenvolvimento o executável é o do Electron, que precisa da pasta do projeto
        string pasta = Env("PM_APP_PASTA");
        Abrir(Env("PM_APP"), pasta.Length > 0 ? "\"" + pasta + "\"" : "");
    }

    static void AtualizarDica()
    {
        try
        {
            string texto = File.ReadAllText(Env("PM_DICA"), Encoding.UTF8);
            if (texto.Length == 0 || texto == dica) return;
            dica = texto;
            // NotifyIcon.Text só aceita 63 caracteres; gravando o campo interno vão até 127
            if (texto.Length > 127) texto = texto.Substring(0, 127);
            BindingFlags privado = BindingFlags.NonPublic | BindingFlags.Instance;
            typeof(NotifyIcon).GetField("text", privado).SetValue(icone, texto);
            typeof(NotifyIcon).GetMethod("UpdateIcon", privado).Invoke(icone, new object[] { true });
        }
        catch { /* arquivo sendo gravado: tenta no próximo segundo */ }
    }

    static bool NodeVivo(int pid)
    {
        try { using (Process p = Process.GetProcessById(pid)) return !p.HasExited; }
        catch (ArgumentException) { return false; }
        catch { return true; }
    }

    [STAThread]
    static int Main()
    {
        int pid;
        if (!int.TryParse(Env("PM_PID"), out pid)) return 1;

        icone = new NotifyIcon();
        try
        {
            using (Bitmap imagem = new Bitmap(Env("PM_ICONE")))
                icone.Icon = Icon.FromHandle(imagem.GetHicon());
        }
        catch { icone.Icon = SystemIcons.Application; }
        icone.Text = "\u26A1Pokemultidle";

        ContextMenuStrip menu = new ContextMenuStrip();
        menu.Items.Add("Abrir o Pokemultidle", null, delegate { AbrirApp(); });
        menu.Items.Add("Abrir console", null, delegate { AbrirConsole(); });
        menu.Items.Add("Parar tudo e sair", null, delegate
        {
            try { File.WriteAllText(Env("PM_PARAR"), "1"); }
            catch (Exception e) { MessageBox.Show(e.Message, "Pokemultidle"); }
        });
        icone.ContextMenuStrip = menu;
        icone.DoubleClick += delegate { AbrirConsole(); };
        icone.Visible = true;
        AbrirConsole();

        // some junto com o processo do Node
        Timer relogio = new Timer();
        relogio.Interval = 1000;
        relogio.Tick += delegate
        {
            AtualizarDica();
            if (!NodeVivo(pid)) { icone.Visible = false; Application.Exit(); }
        };
        relogio.Start();
        Application.Run();
        icone.Dispose();
        return 0;
    }
}
