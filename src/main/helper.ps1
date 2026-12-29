# Darcha yordamchisi: Windows ovoz balandligi va ekranni uyg'otish.
# Buyruqlar stdin orqali keladi: boost <0-100> | restore | wake | get
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

namespace Darcha {
  [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioEndpointVolume {
    int RegisterControlChangeNotify(IntPtr notify);
    int UnregisterControlChangeNotify(IntPtr notify);
    int GetChannelCount(out uint count);
    int SetMasterVolumeLevel(float db, ref Guid context);
    int SetMasterVolumeLevelScalar(float level, ref Guid context);
    int GetMasterVolumeLevel(out float db);
    int GetMasterVolumeLevelScalar(out float level);
    int SetChannelVolumeLevel(uint channel, float db, ref Guid context);
    int SetChannelVolumeLevelScalar(uint channel, float level, ref Guid context);
    int GetChannelVolumeLevel(uint channel, out float db);
    int GetChannelVolumeLevelScalar(uint channel, out float level);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid context);
    int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
  }
  [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice {
    int Activate(ref Guid id, int context, IntPtr parameters, [MarshalAs(UnmanagedType.IUnknown)] out object result);
  }
  [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator {
    int EnumAudioEndpoints(int flow, int mask, out IntPtr devices);
    int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device);
  }
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }

  public static class Native {
    [DllImport("user32.dll")] static extern void mouse_event(uint flags, int x, int y, uint data, UIntPtr extra);
    [DllImport("kernel32.dll")] static extern uint SetThreadExecutionState(uint flags);
    static Guid context = Guid.Empty;
    static float saved = -1, applied = -1;
    static bool savedMute;

    static IAudioEndpointVolume Endpoint() {
      IMMDevice device;
      Marshal.ThrowExceptionForHR(((IMMDeviceEnumerator)new MMDeviceEnumerator()).GetDefaultAudioEndpoint(0, 1, out device));
      Guid id = typeof(IAudioEndpointVolume).GUID;
      object result;
      Marshal.ThrowExceptionForHR(device.Activate(ref id, 23, IntPtr.Zero, out result));
      return (IAudioEndpointVolume)result;
    }
    public static string Get() {
      float level; bool mute; var e = Endpoint();
      e.GetMasterVolumeLevelScalar(out level); e.GetMute(out mute);
      return Math.Round(level * 100) + (mute ? " mute" : "");
    }
    public static void Boost(float target) {
      float level; bool mute; var e = Endpoint();
      e.GetMasterVolumeLevelScalar(out level); e.GetMute(out mute);
      if (saved < 0) { saved = level; savedMute = mute; }
      if (mute) e.SetMute(false, ref context);
      if (level < target) { e.SetMasterVolumeLevelScalar(target, ref context); applied = target; } else applied = level;
    }
    public static void Restore() {
      if (saved < 0) return;
      float level; var e = Endpoint();
      e.GetMasterVolumeLevelScalar(out level);
      // Uydagilar ovozni qo'lda o'zgartirgan bo'lsa, ularning tanlovi qoladi.
      if (Math.Abs(level - applied) < 0.02) { e.SetMasterVolumeLevelScalar(saved, ref context); if (savedMute) e.SetMute(true, ref context); }
      saved = -1;
    }
    public static void Wake() {
      SetThreadExecutionState(0x2);
      mouse_event(0x1, 0, 1, 0, UIntPtr.Zero);
      mouse_event(0x1, 0, -1, 0, UIntPtr.Zero);
    }
  }
}
'@
[Console]::Out.WriteLine('ready')
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $name, $value = $line.Trim() -split ' ', 2
  try {
    switch ($name) {
      'boost'   { [Darcha.Native]::Boost([Math]::Min(100, [Math]::Max(0, [int]$value)) / 100); $reply = 'ok' }
      'restore' { [Darcha.Native]::Restore(); $reply = 'ok' }
      'wake'    { [Darcha.Native]::Wake(); $reply = 'ok' }
      'get'     { $reply = [Darcha.Native]::Get() }
      default   { $reply = 'unknown' }
    }
  } catch { $reply = 'error ' + $_.Exception.Message }
  [Console]::Out.WriteLine($reply)
}
try { [Darcha.Native]::Restore() } catch { }
