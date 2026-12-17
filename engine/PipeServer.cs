using System.IO.Pipes;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using Lumair.Shared;

namespace Lumair.Engine;

/// <summary>
/// Local named pipe for the settings window. Only the signed-in user (plus SYSTEM/admins) may connect;
/// there is no network listener of any kind.
/// </summary>
internal sealed class PipeServer
{
    readonly EngineCore _core;
    readonly Action _quit;
    volatile bool _stop;

    public PipeServer(EngineCore core, Action quit) { _core = core; _quit = quit; }

    public void Start() => _ = Task.Run(AcceptLoop);
    public void Stop() => _stop = true;

    static NamedPipeServerStream Create(bool first)
    {
        var sec = new PipeSecurity();
        var user = WindowsIdentity.GetCurrent().User!;
        bool admin = new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator);
        // Elevated (normal install): only admins/SYSTEM may add pipe instances, so a normal process can never pose as the engine.
        // Not elevated (tests, --simulate): the engine itself is the user and needs that right.
        var userRights = admin ? PipeAccessRights.ReadWrite : PipeAccessRights.ReadWrite | PipeAccessRights.CreateNewInstance;
        sec.AddAccessRule(new PipeAccessRule(user, userRights, AccessControlType.Allow));
        sec.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null), PipeAccessRights.FullControl, AccessControlType.Allow));
        sec.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), PipeAccessRights.FullControl, AccessControlType.Allow));
        var opts = PipeOptions.Asynchronous | (first ? PipeOptions.FirstPipeInstance : 0);
        return NamedPipeServerStreamAcl.Create(PipeName.Value, PipeDirection.InOut, 4, PipeTransmissionMode.Byte, opts, 0, 0, sec);
    }

    async Task AcceptLoop()
    {
        bool first = true;
        while (!_stop)
        {
            NamedPipeServerStream server;
            try { server = Create(first); first = false; }
            catch (Exception ex) { Log.Error("Pipe create failed", ex); await Task.Delay(2000); continue; }
            try
            {
                await server.WaitForConnectionAsync();
                _ = Task.Run(() => Serve(server));
            }
            catch (Exception ex) { Log.Error("Pipe accept failed", ex); server.Dispose(); }
        }
    }

    async Task Serve(NamedPipeServerStream s)
    {
        using (s)
        {
            var reader = new StreamReader(s, new UTF8Encoding(false));
            var writer = new StreamWriter(s, new UTF8Encoding(false)) { AutoFlush = true };
            try
            {
                while (s.IsConnected && !_stop)
                {
                    var line = await reader.ReadLineAsync();
                    if (line == null) break;
                    if (line.Length > 1_000_000) break;
                    var resp = Handle(line);
                    await writer.WriteLineAsync(JsonSerializer.Serialize(resp, LumairJson.Default.PipeResponse));
                }
            }
            catch (IOException) { }
            catch (Exception ex) { Log.Error("Pipe client failed", ex); }
        }
    }

    PipeResponse Handle(string line)
    {
        try
        {
            var req = JsonSerializer.Deserialize(line, LumairJson.Default.PipeRequest);
            if (req == null) return new PipeResponse { Error = "bad request" };
            var r = new PipeResponse { Ok = true };
            string arg = req.Arg ?? "";
            switch (req.Cmd)
            {
                case "status": r.Status = _core.GetStatus(); break;
                case "config": r.Config = _core.GetConfig(); break;
                case "setConfig":
                    if (req.Config == null) return new PipeResponse { Error = "missing config" };
                    r.Config = _core.SetConfig(req.Config);
                    break;
                case "activateProfile": _core.ActivateProfile(arg); r.Config = _core.GetConfig(); break;
                case "identifyFan": _core.IdentifyFan(arg); break;
                case "identifyZone": _core.IdentifyZone(arg); break;
                case "calibrate": r.Error = _core.StartCalibration(arg); break;
                case "cancelCalibration": _core.CancelCalibration(); break;
                case "resolve": r.Error = _core.ResolveConflict(arg); break;
                case "history": r.History = _core.History(int.TryParse(arg, out var sec) ? sec : 60); break;
                case "events": r.Events = _core.EventLog.Since(long.TryParse(arg, out var id) ? id : 0); break;
                case "markRead": _core.EventLog.MarkRead(req.Arg); break;
                case "dismiss": _core.EventLog.Dismiss(req.Arg); break;
                case "refreshDevices": _core.RefreshDevices(); break;
                case "releaseDevice": r.Error = _core.ReleaseDevice(arg, true); break;
                case "reconnectDevice": r.Error = _core.ReleaseDevice(arg, false); break;
                case "exportLog": r.Text = _core.ReadLog(); break;
                case "resetConfig": _core.ResetConfig(); r.Config = _core.GetConfig(); break;
                case "quit": _quit(); break;
                default: return new PipeResponse { Error = $"unknown command '{req.Cmd}'" };
            }
            r.Ok = r.Error == null;
            return r;
        }
        catch (Exception ex) { return new PipeResponse { Error = ex.Message }; }
    }
}
