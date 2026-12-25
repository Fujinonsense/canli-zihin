import type { EngineInterface } from 'claude-code'

/** What the tool keeps of a look: the whole picture with the place framed, and the place enlarged. */
export type Look = { file: string; whole: Picture; near: Picture; size: [number, number]; area: [number, number, number, number] }
export type Picture = { png: string; width: number; height: number }

export const LOOK_SPEC = {
  name: 'buyut',
  title: 'Görüntüye yakından bak',
  description:
    'Look closely at one part of a picture file (PNG, JPEG, WebP): answers that part enlarged, and shows the person the whole picture with the part framed beside it. ' +
    'Use it whenever a detail in a screenshot, a render or a photo matters, instead of cropping the picture with a script. Give the area in the pixels of the original file.',
  inputSchema: {
    type: 'object',
    properties: {
      file_path: { type: 'string', description: 'Absolute path of the picture' },
      x: { type: 'number', description: 'Left edge of the area, in pixels' },
      y: { type: 'number', description: 'Top edge of the area, in pixels' },
      width: { type: 'number', description: 'Width of the area, in pixels' },
      height: { type: 'number', description: 'Height of the area, in pixels' },
    },
    required: ['file_path', 'x', 'y', 'width', 'height'],
  },
} as const

// Windows' own picture reader. What the call gives travels in the environment, never in the text of the script.
const SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName PresentationCore, WindowsBase
$file = [IO.File]::OpenRead($env:ZIHIN_FILE)
try { $pic = [Windows.Media.Imaging.BitmapDecoder]::Create($file, 'PreservePixelFormat', 'OnLoad').Frames[0] } finally { $file.Close() }
$full = @($pic.PixelWidth, $pic.PixelHeight)
$left = [Math]::Max(0, [Math]::Min([int]$env:ZIHIN_X, $full[0] - 1))
$top = [Math]::Max(0, [Math]::Min([int]$env:ZIHIN_Y, $full[1] - 1))
$wide = [Math]::Max(1, [Math]::Min([int]$env:ZIHIN_W, $full[0] - $left))
$tall = [Math]::Max(1, [Math]::Min([int]$env:ZIHIN_H, $full[1] - $top))
function Get-Png($image, $most, $framed) {
  $scale = [Math]::Min($most / $image.PixelWidth, $most * 0.8 / $image.PixelHeight)
  if (-not $framed) { $scale = [Math]::Min($scale, 4) }
  $w = [Math]::Max(1, [int]($image.PixelWidth * $scale)); $h = [Math]::Max(1, [int]($image.PixelHeight * $scale))
  $visual = New-Object Windows.Media.DrawingVisual
  [Windows.Media.RenderOptions]::SetBitmapScalingMode($visual, 'HighQuality')
  $pen = $visual.RenderOpen()
  $all = New-Object Windows.Rect 0, 0, $w, $h
  $pen.DrawImage($image, $all)
  if ($framed) {
    $box = New-Object Windows.Rect ($left * $scale), ($top * $scale), ($wide * $scale), ($tall * $scale)
    $shade = New-Object Windows.Media.SolidColorBrush ([Windows.Media.Color]::FromArgb(150, 15, 18, 32))
    $rest = New-Object Windows.Media.CombinedGeometry 'Exclude', (New-Object Windows.Media.RectangleGeometry $all), (New-Object Windows.Media.RectangleGeometry $box)
    $pen.DrawGeometry($shade, $null, $rest)
    $line = New-Object Windows.Media.Pen (New-Object Windows.Media.SolidColorBrush ([Windows.Media.Color]::FromRgb(95, 212, 255))), 3
    $pen.DrawRoundedRectangle($null, $line, $box, 4, 4)
  }
  $pen.Close()
  $drawn = New-Object Windows.Media.Imaging.RenderTargetBitmap $w, $h, 96, 96, ([Windows.Media.PixelFormats]::Pbgra32)
  $drawn.Render($visual)
  $coder = New-Object Windows.Media.Imaging.PngBitmapEncoder
  $coder.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($drawn))
  $memory = New-Object IO.MemoryStream
  $coder.Save($memory)
  # both pictures must fit into one drawing: a grainy one comes smaller
  if ($memory.Length -gt 900000 -and $most -gt 400) { return Get-Png $image ($most * 0.7) $framed }
  @{ png = [Convert]::ToBase64String($memory.ToArray()); width = $w; height = $h }
}
$part = New-Object Windows.Media.Imaging.CroppedBitmap $pic, (New-Object Windows.Int32Rect $left, $top, $wide, $tall)
@{ whole = (Get-Png $pic 640 $true); near = (Get-Png $part 900 $false); size = $full; area = @($left, $top, $wide, $tall) } | ConvertTo-Json -Compress -Depth 4
`

const whole = (value: unknown) => String(Math.max(-1e9, Math.min(1e9, Math.round(Number(value)) || 0)))

/** Runs the look. Rejects with words the model can act on. */
export async function lookAt($: EngineInterface, input: Record<string, unknown>): Promise<Look> {
  const file = String(input.file_path ?? '')

  // A network path would make Windows call the other computer and offer it the person's sign-in.
  if (!/^[A-Za-z]:[\\/]/.test(file)) {
    throw new Error(`Give the full path of a picture on this computer, such as C:\\pictures\\a.png, not ${file || 'nothing'}`)
  }
  const { exitCode, stdout, stderr } = await $.process.run(
    ['powershell.exe', '-NoProfile', '-NonInteractive', '-STA', '-Command', SCRIPT],
    { timeoutMs: 30_000, env: { ZIHIN_FILE: file, ZIHIN_X: whole(input.x), ZIHIN_Y: whole(input.y), ZIHIN_W: whole(input.width), ZIHIN_H: whole(input.height) } },
  )

  if (exitCode !== 0) {
    throw new Error(`Could not open the picture ${file}: ${stderr.trim().split('\n')[0] ?? 'unknown reason'}`)
  }

  return { ...(JSON.parse(stdout) as Omit<Look, 'file'>), file }
}

/** A stored look, as far as the record holds a whole one. */
export function lookOf(output: unknown): Look | null {
  const look = (typeof output === 'object' && output !== null ? output : {}) as Partial<Look>

  return typeof look.file === 'string' && typeof look.whole?.png === 'string' && typeof look.near?.png === 'string' ? (look as Look) : null
}
