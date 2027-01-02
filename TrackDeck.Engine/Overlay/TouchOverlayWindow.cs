using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Shapes;
using TrackDeck.Engine.Bridge;
using TrackDeck.Engine.Touchpad;

namespace TrackDeck.Engine.Overlay;

/// <summary>
/// Lightweight, click-through, non-activating WPF overlay that floats above VirtualDJ
/// while DJ Lock Mode is active, showing miniature TrackDeck zone guides and live
/// glowing multi-touch finger markers so touchpad placement is always visible.
/// </summary>
public sealed class TouchOverlayWindow : Window
{
    private const double PadWidth = 448.0;
    private const double PadHeight = 280.0; // Exact 16:10 matching TrackDeck layout
    private const double HeaderHeight = 22.0;
    private const int MaxDots = 10;

    private static readonly Color[] FingerColors =
    [
        Color.FromRgb(103, 232, 249), // Cyan
        Color.FromRgb(196, 181, 253), // Violet
        Color.FromRgb(110, 231, 183), // Emerald
        Color.FromRgb(252, 211, 77),  // Amber
        Color.FromRgb(253, 164, 175), // Rose
    ];

    private readonly Canvas _touchCanvas;
    private readonly Canvas _deckGuidesCanvas;
    private readonly Canvas _waveGuidesCanvas;
    private readonly TextBlock _midiStatusText;
    private readonly TextBlock[] _d1KnobLabels = new TextBlock[5];
    private readonly TextBlock[] _d2KnobLabels = new TextBlock[5];
    private readonly Border[] _d1KnobBorders = new Border[5];
    private readonly Border[] _d2KnobBorders = new Border[5];
    private readonly TextBlock _modeBadgeText;
    private readonly DotVisual[] _dots = new DotVisual[MaxDots];
    private bool _clickThroughApplied;

    public TouchOverlayWindow()
    {
        Title = "TrackDeck HUD";
        Width = PadWidth;
        Height = PadHeight + HeaderHeight;
        WindowStyle = WindowStyle.None;
        AllowsTransparency = true;
        Background = Brushes.Transparent;
        Topmost = true;
        ShowInTaskbar = false;
        ShowActivated = false;
        ResizeMode = ResizeMode.NoResize;
        IsHitTestVisible = false;

        PositionBottomCenter();

        var root = new StackPanel
        {
            Orientation = Orientation.Vertical,
            Background = Brushes.Transparent,
            IsHitTestVisible = false
        };

        // Minimal top pill label
        var headerPill = new Border
        {
            Height = 18,
            HorizontalAlignment = HorizontalAlignment.Center,
            Margin = new Thickness(0, 0, 0, 4),
            Padding = new Thickness(10, 1, 10, 1),
            CornerRadius = new CornerRadius(9),
            Background = new SolidColorBrush(Color.FromArgb(200, 10, 10, 14)),
            BorderBrush = new SolidColorBrush(Color.FromArgb(130, 251, 191, 36)),
            BorderThickness = new Thickness(1),
            Child = new TextBlock
            {
                Text = "TRACKDECK HUD · RIGHT-CLICK 2× OR ESC FOR MOUSE",
                FontFamily = new FontFamily("Consolas"),
                FontSize = 8.5,
                FontWeight = FontWeights.SemiBold,
                Foreground = new SolidColorBrush(Color.FromRgb(253, 230, 138)),
                VerticalAlignment = VerticalAlignment.Center
            }
        };
        root.Children.Add(headerPill);

        // Translucent 16:10 touchpad frame
        var frame = new Border
        {
            Width = PadWidth,
            Height = PadHeight,
            CornerRadius = new CornerRadius(18),
            Background = new SolidColorBrush(Color.FromArgb(148, 0, 0, 0)),
            BorderBrush = new SolidColorBrush(Color.FromArgb(95, 255, 255, 255)),
            BorderThickness = new Thickness(1),
            ClipToBounds = true
        };

        _touchCanvas = new Canvas
        {
            Width = PadWidth,
            Height = PadHeight,
            IsHitTestVisible = false
        };

        _modeBadgeText = new TextBlock
        {
            Text = "EQ",
            FontFamily = new FontFamily("Consolas"),
            FontSize = 6.5,
            FontWeight = FontWeights.Bold,
            Foreground = new SolidColorBrush(Color.FromRgb(103, 232, 249)),
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center
        };
        _deckGuidesCanvas = new Canvas
        {
            Width = PadWidth,
            Height = PadHeight,
            IsHitTestVisible = false
        };
        _waveGuidesCanvas = new Canvas
        {
            Width = PadWidth,
            Height = PadHeight,
            IsHitTestVisible = false,
            Visibility = Visibility.Collapsed
        };

        BuildBlueprintGuides(_deckGuidesCanvas);
        BuildWaveGuides(_waveGuidesCanvas);
        _touchCanvas.Children.Add(_deckGuidesCanvas);
        _touchCanvas.Children.Add(_waveGuidesCanvas);
        BuildDotPool(_touchCanvas);

        frame.Child = _touchCanvas;
        root.Children.Add(frame);

        // Live MIDI TX feedback badge at bottom of HUD so you see instant MIDI confirmation
        _midiStatusText = new TextBlock
        {
            Text = "TOUCH A ZONE TO SEND MIDI",
            FontFamily = new FontFamily("Consolas"),
            FontSize = 8.5,
            Foreground = new SolidColorBrush(Color.FromArgb(190, 161, 161, 170)),
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center
        };
        var midiPill = new Border
        {
            Height = 17,
            HorizontalAlignment = HorizontalAlignment.Center,
            Margin = new Thickness(0, 4, 0, 0),
            Padding = new Thickness(10, 1, 10, 1),
            CornerRadius = new CornerRadius(8.5),
            Background = new SolidColorBrush(Color.FromArgb(195, 10, 10, 14)),
            BorderBrush = new SolidColorBrush(Color.FromArgb(75, 255, 255, 255)),
            BorderThickness = new Thickness(1),
            Child = _midiStatusText
        };
        root.Children.Add(midiPill);
        Height = PadHeight + HeaderHeight + 21.0;

        Content = root;

        SourceInitialized += (_, _) => ApplyClickThroughStyle();
    }

    private void PositionBottomCenter()
    {
        var work = SystemParameters.WorkArea;
        Left = work.Left + (work.Width - Width) / 2.0;
        Top = work.Bottom - Height - 26.0;
    }

    private void ApplyClickThroughStyle()
    {
        if (_clickThroughApplied)
            return;

        var hwnd = new WindowInteropHelper(this).Handle;
        if (hwnd == IntPtr.Zero)
            return;

        var exStyle = NativeMethods.GetWindowLong(hwnd, NativeMethods.GWL_EXSTYLE);
        exStyle |= NativeMethods.WS_EX_LAYERED
                 | NativeMethods.WS_EX_TRANSPARENT
                 | NativeMethods.WS_EX_NOACTIVATE
                 | NativeMethods.WS_EX_TOOLWINDOW;
        NativeMethods.SetWindowLong(hwnd, NativeMethods.GWL_EXSTYLE, exStyle);
        _clickThroughApplied = true;
    }

    public void ShowOverlay()
    {
        PositionBottomCenter();
        if (!IsVisible)
            Show();
    }

    public void HideOverlay()
    {
        ClearDots();
        if (IsVisible)
            Hide();
    }

    public void SetLastMidiText(string text, bool ok)
    {
        _midiStatusText.Text = text;
        _midiStatusText.Foreground = new SolidColorBrush(ok
            ? Color.FromRgb(110, 231, 183)
            : Color.FromRgb(253, 164, 175));
    }

    public void SetPageMode(bool isWavesPage)
    {
        _deckGuidesCanvas.Visibility = isWavesPage ? Visibility.Collapsed : Visibility.Visible;
        _waveGuidesCanvas.Visibility = isWavesPage ? Visibility.Visible : Visibility.Collapsed;
    }

    public void SetHudOpacity(double opacity)
    {
        Opacity = Math.Clamp(opacity, 0.25, 1.0);
    }

    public void SetMixerMode(bool isStems)
    {
        string[] labels = isStems ? ["IN", "HH", "VC", "KK", "BS"] : ["GN", "HI", "MD", "LO", "FT"];
        Color[] stemColors =
        [
            Color.FromArgb(135, 251, 146, 60),
            Color.FromArgb(135, 56, 189, 248),
            Color.FromArgb(135, 52, 211, 153),
            Color.FromArgb(135, 129, 140, 248),
            Color.FromArgb(135, 251, 113, 133),
        ];
        var cyan = Color.FromArgb(115, 34, 211, 238);
        var violet = Color.FromArgb(115, 167, 139, 250);
        var amber = Color.FromArgb(110, 251, 191, 36);
        var white = Color.FromArgb(100, 228, 228, 231);

        for (var i = 0; i < 5; i++)
        {
            if (_d1KnobLabels[i] is not null) _d1KnobLabels[i].Text = labels[i];
            if (_d2KnobLabels[i] is not null) _d2KnobLabels[i].Text = labels[i];
            if (_d1KnobBorders[i] is not null)
                _d1KnobBorders[i].BorderBrush = new SolidColorBrush(isStems ? stemColors[i] : (i == 0 ? white : i == 4 ? amber : cyan));
            if (_d2KnobBorders[i] is not null)
                _d2KnobBorders[i].BorderBrush = new SolidColorBrush(isStems ? stemColors[i] : (i == 0 ? white : i == 4 ? amber : violet));
        }

        _modeBadgeText.Text = isStems ? "STEMS" : "EQ";
        _modeBadgeText.Foreground = new SolidColorBrush(isStems
            ? Color.FromRgb(110, 231, 183)
            : Color.FromRgb(103, 232, 249));
    }

    public void ClearDots()
    {
        for (var i = 0; i < MaxDots; i++)
            _dots[i].SetHidden();
    }

    public void UpdateContacts(IReadOnlyList<TouchContactDto> contacts)
    {
        if (!IsVisible)
            return;

        var count = Math.Min(contacts.Count, MaxDots);
        for (var i = 0; i < MaxDots; i++)
        {
            if (i < count && contacts[i].IsDown)
            {
                var c = contacts[i];
                _dots[i].SetPosition(c.ContactId, c.X * PadWidth, c.Y * PadHeight);
            }
            else
            {
                _dots[i].SetHidden();
            }
        }
    }

    private void BuildBlueprintGuides(Canvas canvas)
    {
        var cyan = Color.FromArgb(115, 34, 211, 238);
        var violet = Color.FromArgb(115, 167, 139, 250);
        var amber = Color.FromArgb(110, 251, 191, 36);
        var emerald = Color.FromArgb(115, 52, 211, 153);
        var subtle = Color.FromArgb(46, 255, 255, 255);

        // Zone dividers
        AddLine(canvas, 0.343 * PadWidth, 0.06 * PadHeight, 0.343 * PadWidth, 0.94 * PadHeight, subtle);
        AddLine(canvas, 0.657 * PadWidth, 0.06 * PadHeight, 0.657 * PadWidth, 0.94 * PadHeight, subtle);

        // Deck 1 & 2 Pitch faders
        AddBox(canvas, 0.020, 0.070, 0.048, 0.665, cyan, "TMP", 6.5);
        AddBox(canvas, 0.932, 0.070, 0.048, 0.665, violet, "TMP", 6.5);

        // Jog platters (exact 16:10 circles)
        AddCircle(canvas, 0.080, 0.195, 0.250, 0.400, cyan, "JOG 1");
        AddCircle(canvas, 0.670, 0.195, 0.250, 0.400, violet, "JOG 2");

        // Performance pad strip outlines
        AddBox(canvas, 0.080, 0.664, 0.250, 0.102, subtle, "PADS", 7.0);
        AddBox(canvas, 0.670, 0.664, 0.250, 0.102, subtle, "PADS", 7.0);

        // Transport buttons
        AddBox(canvas, 0.020, 0.785, 0.098, 0.145, emerald, "PLAY", 7.5);
        AddBox(canvas, 0.126, 0.785, 0.098, 0.145, amber, "CUE", 7.5);
        AddBox(canvas, 0.232, 0.785, 0.098, 0.145, cyan, "SYNC", 7.5);

        AddBox(canvas, 0.670, 0.785, 0.098, 0.145, emerald, "PLAY", 7.5);
        AddBox(canvas, 0.776, 0.785, 0.098, 0.145, amber, "CUE", 7.5);
        AddBox(canvas, 0.882, 0.785, 0.098, 0.145, violet, "SYNC", 7.5);

        // Center Mixer EQ / Stems 5-knob columns
        string[] eqLabels = ["GN", "HI", "MD", "LO", "FT"];
        double[] eqYs = [0.070, 0.205, 0.340, 0.475, 0.610];
        var white = Color.FromArgb(100, 228, 228, 231);
        for (var i = 0; i < 5; i++)
        {
            var col = i == 0 ? white : i == 4 ? amber : cyan;
            var (b1, t1) = AddBoxWithRefs(canvas, 0.356, eqYs[i], 0.070, 0.126, col, eqLabels[i], 6.0);
            _d1KnobBorders[i] = b1;
            _d1KnobLabels[i] = t1;

            var col2 = i == 0 ? white : i == 4 ? amber : violet;
            var (b2, t2) = AddBoxWithRefs(canvas, 0.574, eqYs[i], 0.070, 0.126, col2, eqLabels[i], 6.0);
            _d2KnobBorders[i] = b2;
            _d2KnobLabels[i] = t2;
        }

        // EQ / STEMS mode badge above volume faders
        var modePill = new Border
        {
            Width = 0.124 * PadWidth,
            Height = 0.042 * PadHeight,
            CornerRadius = new CornerRadius(5),
            BorderBrush = new SolidColorBrush(Color.FromArgb(95, 255, 255, 255)),
            BorderThickness = new Thickness(1),
            Background = new SolidColorBrush(Color.FromArgb(40, 0, 0, 0)),
            Child = _modeBadgeText
        };
        Canvas.SetLeft(modePill, 0.438 * PadWidth);
        Canvas.SetTop(modePill, 0.060 * PadHeight);
        canvas.Children.Add(modePill);

        // Channel Volume Faders
        AddBox(canvas, 0.438, 0.120, 0.056, 0.616, cyan, "CH1", 6.5);
        AddBox(canvas, 0.506, 0.120, 0.056, 0.616, violet, "CH2", 6.5);

        // Crossfader
        AddBox(canvas, 0.362, 0.790, 0.276, 0.140, Color.FromArgb(95, 255, 255, 255), "CROSSFADER", 7.0);
    }

    private static void BuildWaveGuides(Canvas canvas)
    {
        var cyan = Color.FromArgb(125, 34, 211, 238);
        var violet = Color.FromArgb(125, 167, 139, 250);
        var subtle = Color.FromArgb(65, 255, 255, 255);

        // Deck 1 Top Half (Cyan)
        var d1Box = new Border
        {
            Width = (PadWidth - 20),
            Height = (PadHeight * 0.5) - 18,
            CornerRadius = new CornerRadius(12),
            BorderBrush = new SolidColorBrush(cyan),
            BorderThickness = new Thickness(1.2),
            Background = new SolidColorBrush(Color.FromArgb(20, 34, 211, 238)),
            Child = new TextBlock
            {
                Text = "DECK 1 WAVE  ·  1F DRAG TO SCRUB",
                FontFamily = new FontFamily("Consolas"),
                FontSize = 9.5,
                FontWeight = FontWeights.SemiBold,
                Foreground = new SolidColorBrush(Color.FromArgb(215, 103, 232, 249)),
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center
            }
        };
        Canvas.SetLeft(d1Box, 10);
        Canvas.SetTop(d1Box, 12);
        canvas.Children.Add(d1Box);

        // Deck 2 Bottom Half (Violet)
        var d2Box = new Border
        {
            Width = (PadWidth - 20),
            Height = (PadHeight * 0.5) - 34,
            CornerRadius = new CornerRadius(12),
            BorderBrush = new SolidColorBrush(violet),
            BorderThickness = new Thickness(1.2),
            Background = new SolidColorBrush(Color.FromArgb(20, 167, 139, 250)),
            Child = new TextBlock
            {
                Text = "DECK 2 WAVE  ·  1F DRAG TO SCRUB",
                FontFamily = new FontFamily("Consolas"),
                FontSize = 9.5,
                FontWeight = FontWeights.SemiBold,
                Foreground = new SolidColorBrush(Color.FromArgb(215, 196, 181, 253)),
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center
            }
        };
        Canvas.SetLeft(d2Box, 10);
        Canvas.SetTop(d2Box, PadHeight * 0.5 + 2);
        canvas.Children.Add(d2Box);

        // Center divider & crisp vertical playhead line across both waves
        AddLine(canvas, PadWidth * 0.5, 12, PadWidth * 0.5, PadHeight - 32, Color.FromArgb(145, 255, 255, 255));
        AddLine(canvas, 14, PadHeight * 0.5 - 2, PadWidth - 14, PadHeight * 0.5 - 2, subtle);

        // Bottom gesture hint bar
        var hint = new Border
        {
            Width = PadWidth - 20,
            Height = 20,
            CornerRadius = new CornerRadius(8),
            BorderBrush = new SolidColorBrush(subtle),
            BorderThickness = new Thickness(1),
            Background = new SolidColorBrush(Color.FromArgb(90, 0, 0, 0)),
            Child = new TextBlock
            {
                Text = "2F PINCH: ZOOM   ·   2F SWIPE RIGHT → DECK CONTROLLER",
                FontFamily = new FontFamily("Consolas"),
                FontSize = 8.0,
                FontWeight = FontWeights.SemiBold,
                Foreground = new SolidColorBrush(Color.FromArgb(210, 228, 228, 231)),
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center
            }
        };
        Canvas.SetLeft(hint, 10);
        Canvas.SetTop(hint, PadHeight - 26);
        canvas.Children.Add(hint);
    }

    private static void AddLine(Canvas canvas, double x1, double y1, double x2, double y2, Color color)
    {
        canvas.Children.Add(new Line
        {
            X1 = x1,
            Y1 = y1,
            X2 = x2,
            Y2 = y2,
            Stroke = new SolidColorBrush(color),
            StrokeThickness = 1
        });
    }

    private static (Border border, TextBlock text) AddBoxWithRefs(Canvas canvas, double nx, double ny, double nw, double nh, Color stroke, string label, double fontSize)
    {
        var w = nw * PadWidth;
        var h = nh * PadHeight;
        var text = new TextBlock
        {
            Text = label,
            FontFamily = new FontFamily("Consolas"),
            FontSize = fontSize,
            Foreground = new SolidColorBrush(Color.FromArgb(150, 240, 240, 245)),
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center
        };
        var border = new Border
        {
            Width = w,
            Height = h,
            CornerRadius = new CornerRadius(6),
            BorderBrush = new SolidColorBrush(stroke),
            BorderThickness = new Thickness(1),
            Background = new SolidColorBrush(Color.FromArgb(14, 255, 255, 255)),
            Child = text
        };
        Canvas.SetLeft(border, nx * PadWidth);
        Canvas.SetTop(border, ny * PadHeight);
        canvas.Children.Add(border);
        return (border, text);
    }

    private static void AddBox(Canvas canvas, double nx, double ny, double nw, double nh, Color stroke, string label, double fontSize)
    {
        AddBoxWithRefs(canvas, nx, ny, nw, nh, stroke, label, fontSize);
    }

    private static void AddCircle(Canvas canvas, double nx, double ny, double nw, double nh, Color stroke, string label)
    {
        var w = nw * PadWidth;
        var h = nh * PadHeight;
        var container = new Grid { Width = w, Height = h };
        container.Children.Add(new Ellipse
        {
            Stroke = new SolidColorBrush(stroke),
            StrokeThickness = 1.4,
            Fill = new SolidColorBrush(Color.FromArgb(18, stroke.R, stroke.G, stroke.B))
        });
        container.Children.Add(new Ellipse
        {
            Width = w * 0.52,
            Height = h * 0.52,
            Stroke = new SolidColorBrush(Color.FromArgb(80, 255, 255, 255)),
            StrokeThickness = 1
        });
        container.Children.Add(new TextBlock
        {
            Text = label,
            FontFamily = new FontFamily("Consolas"),
            FontSize = 8,
            FontWeight = FontWeights.SemiBold,
            Foreground = new SolidColorBrush(Color.FromArgb(185, 255, 255, 255)),
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center
        });
        Canvas.SetLeft(container, nx * PadWidth);
        Canvas.SetTop(container, ny * PadHeight);
        canvas.Children.Add(container);
    }

    private void BuildDotPool(Canvas canvas)
    {
        for (var i = 0; i < MaxDots; i++)
        {
            var halo = new Ellipse
            {
                Width = 42,
                Height = 42,
                Opacity = 0.42,
                Visibility = Visibility.Collapsed
            };
            var ring = new Ellipse
            {
                Width = 22,
                Height = 22,
                StrokeThickness = 2.2,
                Fill = new SolidColorBrush(Color.FromArgb(130, 0, 0, 0)),
                Visibility = Visibility.Collapsed,
                Effect = new DropShadowEffect
                {
                    BlurRadius = 10,
                    ShadowDepth = 0,
                    Opacity = 0.9
                }
            };
            var label = new TextBlock
            {
                FontFamily = new FontFamily("Consolas"),
                FontSize = 9,
                FontWeight = FontWeights.Bold,
                TextAlignment = TextAlignment.Center,
                Width = 22,
                Visibility = Visibility.Collapsed
            };

            canvas.Children.Add(halo);
            canvas.Children.Add(ring);
            canvas.Children.Add(label);

            _dots[i] = new DotVisual(halo, ring, label);
        }
    }

    private sealed class DotVisual(Ellipse halo, Ellipse ring, TextBlock label)
    {
        private int _lastColorIdx = -1;

        public void SetHidden()
        {
            halo.Visibility = Visibility.Collapsed;
            ring.Visibility = Visibility.Collapsed;
            label.Visibility = Visibility.Collapsed;
        }

        public void SetPosition(int contactId, double x, double y)
        {
            var colorIdx = Math.Abs(contactId) % FingerColors.Length;
            if (colorIdx != _lastColorIdx)
            {
                _lastColorIdx = colorIdx;
                var c = FingerColors[colorIdx];
                halo.Fill = new RadialGradientBrush(
                    Color.FromArgb(210, c.R, c.G, c.B),
                    Color.FromArgb(0, c.R, c.G, c.B));
                ring.Stroke = new SolidColorBrush(c);
                if (ring.Effect is DropShadowEffect fx)
                    fx.Color = c;
                label.Foreground = new SolidColorBrush(c);
            }

            label.Text = contactId.ToString();

            Canvas.SetLeft(halo, x - 21);
            Canvas.SetTop(halo, y - 21);
            Canvas.SetLeft(ring, x - 11);
            Canvas.SetTop(ring, y - 11);
            Canvas.SetLeft(label, x - 11);
            Canvas.SetTop(label, y - 6.5);

            halo.Visibility = Visibility.Visible;
            ring.Visibility = Visibility.Visible;
            label.Visibility = Visibility.Visible;
        }
    }
}
