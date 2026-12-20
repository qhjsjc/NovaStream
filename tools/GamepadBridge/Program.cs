using System.Text.Json;
using Nefarius.ViGEm.Client;
using Nefarius.ViGEm.Client.Targets;
using Nefarius.ViGEm.Client.Targets.Xbox360;

static short Axis(JsonElement root, string name, bool invert = false)
{
    if (!root.TryGetProperty(name, out var value) || !value.TryGetDouble(out var number)) return 0;
    var normalized = Math.Clamp(number, -1d, 1d);
    if (invert) normalized = -normalized;
    return (short)Math.Round(normalized * 32767d);
}
static byte Trigger(JsonElement root, string name)
{
    if (!root.TryGetProperty(name, out var value) || !value.TryGetDouble(out var number)) return 0;
    return (byte)Math.Round(Math.Clamp(number, 0d, 1d) * 255d);
}
static bool Pressed(JsonElement buttons, string name) =>
    buttons.ValueKind == JsonValueKind.Object &&
    buttons.TryGetProperty(name, out var value) &&
    value.ValueKind == JsonValueKind.True;

static void WriteStatus(string type, string message)
{
    Console.WriteLine(JsonSerializer.Serialize(new { type, message }));
    Console.Out.Flush();
}

try
{
    using var client = new ViGEmClient();
    IXbox360Controller pad = client.CreateXbox360Controller();
    pad.AutoSubmitReport = false;
    pad.Connect();
    WriteStatus("ready", "Xbox 360 가상 컨트롤러 연결됨");

    string? line;
    while ((line = Console.ReadLine()) is not null)
    {
        try
        {
            using var doc = JsonDocument.Parse(line);
            var root = doc.RootElement;
            if (root.TryGetProperty("type", out var typeValue) &&
                typeValue.GetString() == "reset")
            {
                pad.ResetReport();
                pad.SubmitReport();
                continue;
            }

            var buttons = root.TryGetProperty("buttons", out var b) ? b : default;
            pad.ResetReport();
            pad.SetAxisValue(Xbox360Axis.LeftThumbX, Axis(root, "leftX"));
            pad.SetAxisValue(Xbox360Axis.LeftThumbY, Axis(root, "leftY", true));
            pad.SetAxisValue(Xbox360Axis.RightThumbX, Axis(root, "rightX"));
            pad.SetAxisValue(Xbox360Axis.RightThumbY, Axis(root, "rightY", true));
            pad.SetSliderValue(Xbox360Slider.LeftTrigger, Trigger(root, "lt"));
            pad.SetSliderValue(Xbox360Slider.RightTrigger, Trigger(root, "rt"));

            pad.SetButtonState(Xbox360Button.A, Pressed(buttons, "A"));
            pad.SetButtonState(Xbox360Button.B, Pressed(buttons, "B"));
            pad.SetButtonState(Xbox360Button.X, Pressed(buttons, "X"));
            pad.SetButtonState(Xbox360Button.Y, Pressed(buttons, "Y"));
            pad.SetButtonState(Xbox360Button.LeftShoulder, Pressed(buttons, "LB"));
            pad.SetButtonState(Xbox360Button.RightShoulder, Pressed(buttons, "RB"));
            pad.SetButtonState(Xbox360Button.Back, Pressed(buttons, "Back"));
            pad.SetButtonState(Xbox360Button.Start, Pressed(buttons, "Start"));
            pad.SetButtonState(Xbox360Button.LeftThumb, Pressed(buttons, "LS"));
            pad.SetButtonState(Xbox360Button.RightThumb, Pressed(buttons, "RS"));
            pad.SetButtonState(Xbox360Button.Up, Pressed(buttons, "Up"));
            pad.SetButtonState(Xbox360Button.Down, Pressed(buttons, "Down"));
            pad.SetButtonState(Xbox360Button.Left, Pressed(buttons, "Left"));
            pad.SetButtonState(Xbox360Button.Right, Pressed(buttons, "Right"));
            pad.SubmitReport();
        }
        catch (Exception ex)
        {
            WriteStatus("input-error", ex.Message);
        }
    }

    pad.ResetReport();
    pad.SubmitReport();
    pad.Disconnect();
}
catch (Exception ex)
{
    var message = ex.Message.Contains("bus", StringComparison.OrdinalIgnoreCase) ||
                  ex.GetType().Name.Contains("Vigem", StringComparison.OrdinalIgnoreCase)
        ? "가상 Xbox 컨트롤러 드라이버(ViGEmBus)가 없거나 시작할 수 없습니다. Windows PC에 드라이버가 필요합니다. 상세: " + ex.Message
        : "가상 Xbox 컨트롤러 초기화 실패: " + ex.Message;
    WriteStatus("error", message);
    Environment.ExitCode = 2;
}
