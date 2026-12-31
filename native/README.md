# Cadence Native-Lite (`< 10 MB RAM`)

Pure-Rust native Windows desktop edition of **Cadence** built directly on Win32, Direct2D/DirectWrite, DWM Acrylic, WIC, Media Foundation, WinHTTP, DPAPI, WinRT SMTC, and `cpal` + `symphonia` + `biquad` + `realfft` + `tungstenite`.

Zero Electron, zero Chromium/WebView2, zero `tokio`, zero `openssl`/`rustls`, zero bundled `ffmpeg`.

## Verified Measurements (Windows 11 x64 Release LTO)

- **Binary size:** `2.82 MB` (`native/target/release/cadence-native.exe`)
- **Idle Private Working Set:** `6.52 MB` (`PeakPWS 6.61 MB`)
- **Active Playback + 10-Band EQ + Live DSP + 512-FFT + Edge Lights + Skin Cycling:** `7.86 MB` (`PeakPWS 7.96 MB`)

## Build & Run

```powershell
cd native
cargo build --release
.\target\release\cadence-native.exe
```

## Run Tests

```powershell
cd native
cargo test
```

## RAM Benchmark Mode

```powershell
$env:CADENCE_BENCH_MS = "5000"
$env:CADENCE_BENCH_PLAY = "1"
$env:CADENCE_BENCH_CYCLE_SKINS = "1"
$env:CADENCE_RAM_REPORT = "$env:TEMP\cadence_ram.txt"
Start-Process -FilePath ".\target\release\cadence-native.exe" -Wait
Get-Content "$env:TEMP\cadence_ram.txt"
```
