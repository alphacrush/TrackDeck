using System.Windows;

namespace TrackDeck.Engine;

public partial class App : Application
{
    protected override void OnStartup(StartupEventArgs e)
    {
        // Safety net: ensure global hooks / cursor clip are always released on unhandled crash
        AppDomain.CurrentDomain.UnhandledException += (_, _) =>
        {
            Input.CursorLockManager.EmergencyUnlock();
        };

        DispatcherUnhandledException += (_, _) =>
        {
            Input.CursorLockManager.EmergencyUnlock();
        };

        base.OnStartup(e);
    }

    protected override void OnExit(ExitEventArgs e)
    {
        Input.CursorLockManager.EmergencyUnlock();
        base.OnExit(e);
    }
}
