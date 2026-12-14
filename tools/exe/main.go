//go:build windows && amd64

package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"runtime"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

const (
	appTitle       = "夜班 · 67超市"
	windowClass    = "NightShift24H_WindowClass"
	defaultWidth   = 1280
	defaultHeight  = 720
	minWindowWidth = 800
	minWindowH     = 500

	wsOverlappedWindow = 0x00CF0000
	wsPopup            = 0x80000000
	wsVisible          = 0x10000000
	wsClipChildren     = 0x02000000

	gwlStyle = ^uintptr(15) // -16

	swShow      = 5
	swpNoSize   = 0x0001
	swpNoMove   = 0x0002
	swpNoZOrder = 0x0004
	swpFrameChg = 0x0020
	swpNoOwnerZ = 0x0200
	hwndTop     = 0

	wmDestroy       = 0x0002
	wmMove          = 0x0003
	wmSize          = 0x0005
	wmActivate      = 0x0006
	wmSetFocus      = 0x0007
	wmClose         = 0x0010
	wmGetMinMaxInfo = 0x0024
	wmMoving        = 0x0216
	wmAppQuit       = 0x8001

	idcArrow             = 32512
	monitorDefaultToNear = 2
	spiGetWorkArea       = 0x0030

	mbOK          = 0x00000000
	mbYesNo       = 0x00000004
	mbIconWarning = 0x00000030
	idYes         = 6

	coinitApartmentThreaded = 0x2
	dwmwaDarkMode           = 20
	dwmwaDarkModeLegacy     = 19
)

type winRect struct {
	Left, Top, Right, Bottom int32
}

type winPoint struct {
	X, Y int32
}

type winMinMaxInfo struct {
	Reserved     winPoint
	MaxSize      winPoint
	MaxPosition  winPoint
	MinTrackSize winPoint
	MaxTrackSize winPoint
}

type monitorInfo struct {
	CbSize    uint32
	RcMonitor winRect
	RcWork    winRect
	DwFlags   uint32
}

type windowPlacement struct {
	Length           uint32
	Flags            uint32
	ShowCmd          uint32
	PtMinPosition    winPoint
	PtMaxPosition    winPoint
	RcNormalPosition winRect
}

type wndClassExW struct {
	CbSize        uint32
	Style         uint32
	LpfnWndProc   uintptr
	CbClsExtra    int32
	CbWndExtra    int32
	HInstance     uintptr
	HIcon         uintptr
	HCursor       uintptr
	HbrBackground uintptr
	LpszMenuName  *uint16
	LpszClassName *uint16
	HIconSm       uintptr
}

type winMsg struct {
	Hwnd    uintptr
	Message uint32
	WParam  uintptr
	LParam  uintptr
	Time    uint32
	Pt      winPoint
}

var (
	modKernel32 = syscall.NewLazyDLL("kernel32.dll")
	modUser32   = syscall.NewLazyDLL("user32.dll")
	modGdi32    = syscall.NewLazyDLL("gdi32.dll")
	modOle32    = syscall.NewLazyDLL("ole32.dll")
	modDwmapi   = syscall.NewLazyDLL("dwmapi.dll")
	modShell32  = syscall.NewLazyDLL("shell32.dll")

	procGetModuleHandleW        = modKernel32.NewProc("GetModuleHandleW")
	procCoInitializeEx          = modOle32.NewProc("CoInitializeEx")
	procCoUninitialize          = modOle32.NewProc("CoUninitialize")
	procCoTaskMemFree           = modOle32.NewProc("CoTaskMemFree")
	procCreateSolidBrush        = modGdi32.NewProc("CreateSolidBrush")
	procDwmSetWindowAttribute   = modDwmapi.NewProc("DwmSetWindowAttribute")
	procShellExecuteW           = modShell32.NewProc("ShellExecuteW")
	procSetProcessDpiAwarenessC = modUser32.NewProc("SetProcessDpiAwarenessContext")
	procRegisterClassExW        = modUser32.NewProc("RegisterClassExW")
	procCreateWindowExW         = modUser32.NewProc("CreateWindowExW")
	procDefWindowProcW          = modUser32.NewProc("DefWindowProcW")
	procShowWindow              = modUser32.NewProc("ShowWindow")
	procUpdateWindow            = modUser32.NewProc("UpdateWindow")
	procGetMessageW             = modUser32.NewProc("GetMessageW")
	procTranslateMessage        = modUser32.NewProc("TranslateMessage")
	procDispatchMessageW        = modUser32.NewProc("DispatchMessageW")
	procPostQuitMessage         = modUser32.NewProc("PostQuitMessage")
	procPostMessageW            = modUser32.NewProc("PostMessageW")
	procGetClientRect           = modUser32.NewProc("GetClientRect")
	procGetWindowPlacement      = modUser32.NewProc("GetWindowPlacement")
	procSetWindowPlacement      = modUser32.NewProc("SetWindowPlacement")
	procGetWindowLongPtrW       = modUser32.NewProc("GetWindowLongPtrW")
	procSetWindowLongPtrW       = modUser32.NewProc("SetWindowLongPtrW")
	procSetWindowPos            = modUser32.NewProc("SetWindowPos")
	procMonitorFromWindow       = modUser32.NewProc("MonitorFromWindow")
	procGetMonitorInfoW         = modUser32.NewProc("GetMonitorInfoW")
	procSystemParametersInfoW   = modUser32.NewProc("SystemParametersInfoW")
	procLoadIconW               = modUser32.NewProc("LoadIconW")
	procLoadCursorW             = modUser32.NewProc("LoadCursorW")
	procGetKeyState             = modUser32.NewProc("GetKeyState")
	procGetDpiForSystem         = modUser32.NewProc("GetDpiForSystem")
	procMessageBoxW             = modUser32.NewProc("MessageBoxW")
)

type appState struct {
	hwnd           uintptr
	host           *webViewHost
	server         *localServer
	isFullscreen   bool
	savedStyle     uintptr
	savedPlacement windowPlacement
	smokeTest      bool
}

var app appState

func main() {
	runtime.LockOSThread()

	// Enable Per-Monitor V2 DPI awareness for crisp rendering on 125%/150%/200% displays.
	if procSetProcessDpiAwarenessC.Find() == nil {
		_, _, _ = procSetProcessDpiAwarenessC.Call(^uintptr(3)) // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 (-4)
	}

	_, _, _ = procCoInitializeEx.Call(0, coinitApartmentThreaded)
	defer procCoUninitialize.Call()

	devMode := false
	smokeTest := false
	extraQuery := ""
	for _, arg := range os.Args[1:] {
		switch {
		case arg == "--dev":
			devMode = true
		case arg == "--smoke-test":
			smokeTest = true
		case strings.HasPrefix(arg, "?"):
			extraQuery = arg
		case strings.HasPrefix(arg, "--query="):
			extraQuery = "?" + strings.TrimPrefix(strings.TrimPrefix(arg, "--query="), "?")
		}
	}
	app.smokeTest = smokeTest

	smokeLogPath := os.Getenv("NS_SMOKE_LOG")
	writeSmokeLog := func(line string) {
		if smokeLogPath == "" {
			return
		}
		f, err := os.OpenFile(smokeLogPath, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0644)
		if err == nil {
			_, _ = f.WriteString(line + "\n")
			_ = f.Close()
		}
	}

	var onHit func(string, int)
	if smokeTest {
		onHit = func(rel string, status int) {
			writeSmokeLog(fmt.Sprintf("REQ %d %s", status, rel))
		}
	}
	srv, err := startLocalServer(onHit)
	if err != nil {
		showMsgBox("启动失败", "无法启动本地资源服务："+err.Error(), mbOK|mbIconWarning)
		os.Exit(1)
	}
	app.server = srv
	defer srv.Close()

	if smokeTest {
		if err := runSmokeHTTPCheck(srv.baseURL); err != nil {
			writeSmokeLog("HTTP_FAIL: " + err.Error())
			os.Exit(2)
		}
		writeSmokeLog("HTTP_OK: " + srv.baseURL)
	}

	hwnd, err := createMainWindow(!smokeTest)
	if err != nil {
		showMsgBox("启动失败", "无法创建游戏窗口："+err.Error(), mbOK|mbIconWarning)
		os.Exit(1)
	}
	app.hwnd = hwnd

	startURL := srv.baseURL + "/" + extraQuery
	app.host = &webViewHost{
		hwnd:     hwnd,
		devMode:  devMode,
		startURL: startURL,
		onReady: func() {
			if smokeTest {
				writeSmokeLog("WV2_READY: controller+webview initialized")
				go func() {
					time.Sleep(25 * time.Second)
					writeSmokeLog("SMOKE_TIMEOUT")
					_, _, _ = procPostMessageW.Call(hwnd, wmAppQuit, 4, 0)
				}()
			}
		},
		onNavDone: func(ok bool, errStatus uint32) {
			if !smokeTest {
				return
			}
			writeSmokeLog(fmt.Sprintf("NAV_DONE ok=%v errStatus=%d", ok, errStatus))
			if !ok {
				_, _, _ = procPostMessageW.Call(hwnd, wmAppQuit, 5, 0)
				return
			}
			app.host.evalJS(`
(function () {
  var caught = [];
  window.addEventListener('error', function (e) { caught.push(String(e.message || e)); });
  window.addEventListener('unhandledrejection', function (e) { caught.push(String(e.reason || e)); });
  var deadline = Date.now() + 21000;
  setTimeout(function waitForWorld() {
    var D = window.NS && window.NS.debug;
    if (!D && Date.now()<deadline) { setTimeout(waitForWorld, 150);return; }
    var A = window.NS && window.NS.audio;
    var tests = {};
    try {
      if (A) {
        A.init(); A.resume();
        A.farSteps(); A.punchCard(); A.inventoryTick(); A.sniff(0); A.gasp();
      }
      if (D) {
        D.G.started = true;
        // 1. Test all 3 difficulties and quality modes
        ['easy', 'hard', 'normal'].forEach(function (df) { D.setDiff(df); D.update(0.05); });
        tests.diffOk = D.SET.diff === 'normal';
        // 2. Test hiding spots（V5 起 hideIn 收的是 market-data.js 里的躲藏点对象，不再是 kind + idx）
        D.HIDE_SPOTS.forEach(function (hs) { D.hideIn(hs); D.update(0.05); D.leaveHide(); });
        tests.hideOk = !D.G.hide && D.HIDE_SPOTS.length > 0;
        // 3. Test hunt + sound lure + radio dial sync + endHunt
        A.radioOn('mellow');
        D.startHunt(false);
        tests.huntStarted = !!D.G.hunt;
        D.lureHunter(D.W.poi.radio.x, D.W.poi.radio.z, 8);
        for (var i = 0; i < 15; i++) D.update(0.05);
        D.endHunt();
        tests.huntEnded = !D.G.hunt;
        // 4. Test checkpoint snapshot + applyCheckpoint round-trip
        var snap = D.snapshot();
        D.applyCheckpoint(snap);
        D.update(3);
        tests.cpOk = D.G.started && Math.abs(D.G.min - snap.min - 1) < 0.01;
        delete snap.time;
        D.applyCheckpoint(snap);
        tests.cpOk = tests.cpOk && Math.abs(D.G.min - snap.min) < 0.01;
        // Also start a real first shift, inspect its mounted pack and let
        // the normal snapshot reader restore it. Leave user storage untouched.
        var assets=NS.models.stats;
        tests.models = assets.total>=127 && assets.loaded===assets.total && !assets.failed.length &&
          Object.keys(assets.placed).length===assets.total;
        tests.theme = !!document.getElementById('shift-close') &&
          getComputedStyle(document.querySelector('#shift-close')).position==='fixed';
        NS.modes.start('nights');
        D.update(.05);
        var first=NS.modes.nights.focus(),v6=D.snapshot();
        tests.shift = NS.time.state.day===1 && first && first.id==='card' &&
          NS.modes.state().hp===100 && NS.market.wallet()===2 && v6.mode.night.seq===0;
        D.applyCheckpoint(v6); D.update(.05); D.render();
        tests.restore = NS.modes.nights.focus().id==='card' && NS.modes.state().run.seed===v6.mode.run.seed &&
          NS.market.wallet()===2 && document.body.classList.contains('night-mode');
        D.applyCheckpoint(snap);
        // 5. Test execute -> die cleanup
        D.startHunt(true);
        D.execute();
        for (var j = 0; j < 45; j++) D.update(0.05);
        var failureShown = document.getElementById('dead').style.display === 'flex' || (NS.failShow && NS.failShow.active());
        tests.dieOk = D.G.over && failureShown && !document.body.classList.contains('tired');
        A.radioOff();
      }
    } catch (ex) {
      caught.push('TEST_EX: ' + ex.message);
    }
    setTimeout(function () {
      var c = document.getElementById('c');
      var errEl = document.getElementById('err');
      var report = {
        title: document.title,
        isExe: !!(window.NS_DESKTOP && window.NS_DESKTOP.isExe),
        desktopClass: document.body.classList.contains('desktop-app'),
        hasThree: !!window.THREE,
        hasDebug: !!D,
        graphBad: (D && D.graphBad) ? D.graphBad() : ['missing'],
        radioState: (A && A._radioState) ? A._radioState() : -99,
        canvasW: c ? c.width : 0,
        canvasH: c ? c.height : 0,
        errText: errEl ? errEl.textContent : '',
        caught: caught,
        tests: tests,
        exitButtons: document.querySelectorAll('.desktop-exit-btn').length
      };
      if (window.chrome && window.chrome.webview) {
        window.chrome.webview.postMessage('SMOKE_REPORT:' + JSON.stringify(report));
      }
    }, 800);
  }, 1200);
})();`)
		},
		onMessage: func(msg string) {
			if smokeTest && strings.HasPrefix(msg, "SMOKE_REPORT:") {
				writeSmokeLog(msg)
				code := uintptr(0)
				if err := checkSmokeReport(strings.TrimPrefix(msg, "SMOKE_REPORT:")); err != nil {
					writeSmokeLog("SMOKE_FAIL: " + err.Error())
					code = 6
				}
				_, _, _ = procPostMessageW.Call(hwnd, wmAppQuit, code, 0)
				return
			}
			switch msg {
			case "exit":
				_, _, _ = procPostMessageW.Call(hwnd, wmClose, 0, 0)
			case "toggleFullscreen":
				toggleFullscreen()
			case "enterFullscreen":
				setFullscreen(true)
			case "exitFullscreen":
				setFullscreen(false)
			}
		},
		onFullScr: func(on bool) {
			setFullscreen(on)
		},
		onToggleFS: func() {
			toggleFullscreen()
		},
		onCloseReq: func() {
			_, _, _ = procPostMessageW.Call(hwnd, wmClose, 0, 0)
		},
		onError: func(hr int32, step string) {
			if smokeTest {
				writeSmokeLog(fmt.Sprintf("WV2_FAIL (%s): 0x%08x", step, uint32(hr)))
				_, _, _ = procPostMessageW.Call(hwnd, wmAppQuit, 1, 0)
				return
			}
			handleWebViewMissing(hr, step)
		},
	}

	if err := app.host.start(); err != nil {
		if smokeTest {
			fmt.Fprintf(os.Stderr, "SMOKE_WV2_START_FAIL: %v\n", err)
			os.Exit(3)
		}
		handleWebViewMissing(-1, err.Error())
		return
	}

	var msg winMsg
	exitCode := 0
	for {
		r1, _, _ := procGetMessageW.Call(uintptr(unsafe.Pointer(&msg)), 0, 0, 0)
		if int32(r1) <= 0 {
			exitCode = int(msg.WParam)
			break
		}
		_, _, _ = procTranslateMessage.Call(uintptr(unsafe.Pointer(&msg)))
		_, _, _ = procDispatchMessageW.Call(uintptr(unsafe.Pointer(&msg)))
	}

	if exitCode != 0 {
		os.Exit(exitCode)
	}
}

func checkSmokeReport(raw string) error {
	var report struct {
		IsExe, DesktopClass, HasThree, HasDebug bool
		CanvasW, CanvasH, ExitButtons           int
		GraphBad, Caught                        []string
		ErrText                                 string
		Tests                                   map[string]bool
	}
	if err := json.Unmarshal([]byte(raw), &report); err != nil {
		return err
	}
	if !report.IsExe || !report.DesktopClass || !report.HasThree || !report.HasDebug ||
		report.CanvasW <= 0 || report.CanvasH <= 0 || report.ExitButtons <= 0 {
		return fmt.Errorf("desktop rendering did not initialize")
	}
	if report.ErrText != "" || len(report.Caught) != 0 || len(report.GraphBad) != 0 {
		return fmt.Errorf("page errors=%q, JS exceptions=%v, blocked paths=%v", report.ErrText, report.Caught, report.GraphBad)
	}
	for _, name := range []string{"diffOk", "hideOk", "huntStarted", "huntEnded", "cpOk", "dieOk", "models", "theme", "shift", "restore"} {
		if !report.Tests[name] {
			return fmt.Errorf("check failed: %s", name)
		}
	}
	return nil
}

func runSmokeHTTPCheck(baseURL string) error {
	client := &http.Client{Timeout: 3 * time.Second}
	checkPaths := []string{
		"/",
		"/three.min.js",
		"/js/game.js",
		"/js/wayfinding.js",
		"/js/shift-delivery.js",
		"/js/shift-floor.js",
		"/js/shift-coop.js",
		"/js/nights.js",
		"/js/night-book.js",
		"/js/boss.js",
		"/assets/ui/shift.css",
		"/js/vendor/gltf-loader.js",
		"/assets/models/retail/checkout_lane_220.glb",
		"/js/core/event-bus.js",
		"/js/core/time-system.js",
		"/js/world/lighting.js",
		"/js/world/navigation.js",
		"/js/world/zone-batch.js",
		"/js/textures.js",
		"/assets/tex/floor.jpg",
		"/assets/tex/glass_rain.png",
		"/assets/tex/real_prod/01.jpg",
		"/assets/tex/real_prod/16.jpg",
		"/assets/audio/radio.mp3",
	}
	for _, p := range checkPaths {
		resp, err := client.Get(baseURL + p)
		if err != nil {
			return fmt.Errorf("GET %s: %w", p, err)
		}
		_ = resp.Body.Close()
		if resp.StatusCode != 200 {
			return fmt.Errorf("GET %s: status %d", p, resp.StatusCode)
		}
	}
	return nil
}

func handleWebViewMissing(hr int32, step string) {
	text := fmt.Sprintf(
		"当前系统缺少 Microsoft Edge WebView2 运行组件（%s, 0x%08x）。\n\n"+
			"是否打开 Microsoft 官方页面下载安装 WebView2？（安装后双击即可原生窗口畅玩）\n"+
			"点击「否」将关闭程序。",
		step, uint32(hr),
	)
	if showMsgBox(appTitle, text, mbYesNo|mbIconWarning) == idYes {
		openURL("https://developer.microsoft.com/zh-cn/microsoft-edge/webview2/#download-section")
	}
	_, _, _ = procPostMessageW.Call(app.hwnd, wmClose, 0, 0)
}

func createMainWindow(visible bool) (uintptr, error) {
	hInst, _, _ := procGetModuleHandleW.Call(0)
	clsPtr, _ := syscall.UTF16PtrFromString(windowClass)
	titlePtr, _ := syscall.UTF16PtrFromString(appTitle)

	// Dark background brush matching #050608 (BGR = 0x00080605) to eliminate white flash.
	bgBrush, _, _ := procCreateSolidBrush.Call(0x00080605)
	// Load custom embedded RT_GROUP_ICON ID 1 (falls back cleanly if absent).
	hIcon, _, _ := procLoadIconW.Call(hInst, 1)
	hCursor, _, _ := procLoadCursorW.Call(0, idcArrow)

	wc := wndClassExW{
		CbSize:        uint32(unsafe.Sizeof(wndClassExW{})),
		LpfnWndProc:   syscall.NewCallback(wndProc),
		HInstance:     hInst,
		HIcon:         hIcon,
		HIconSm:       hIcon,
		HCursor:       hCursor,
		HbrBackground: bgBrush,
		LpszClassName: clsPtr,
	}

	atom, _, err := procRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc)))
	if atom == 0 {
		return 0, fmt.Errorf("RegisterClassExW: %w", err)
	}

	// Scale default 1280x720 by system DPI while keeping comfortable margin inside the work area.
	var wa winRect
	_, _, _ = procSystemParametersInfoW.Call(spiGetWorkArea, 0, uintptr(unsafe.Pointer(&wa)), 0)
	waW := int(wa.Right - wa.Left)
	waH := int(wa.Bottom - wa.Top)
	if waW <= 0 || waH <= 0 {
		waW, waH = 1920, 1080
	}
	dpi := 96
	if procGetDpiForSystem.Find() == nil {
		if d, _, _ := procGetDpiForSystem.Call(); d >= 96 && d <= 384 {
			dpi = int(d)
		}
	}
	w := defaultWidth * dpi / 96
	h := defaultHeight * dpi / 96
	maxW := waW * 88 / 100
	maxH := waH * 88 / 100
	if w > maxW || h > maxH {
		// Preserve 16:9 aspect ratio when clamping to monitor work area.
		if maxW*9 <= maxH*16 {
			w = maxW
			h = maxW * 9 / 16
		} else {
			h = maxH
			w = maxH * 16 / 9
		}
	}
	x := int(wa.Left) + (waW-w)/2
	y := int(wa.Top) + (waH-h)/2

	style := uintptr(wsOverlappedWindow | wsClipChildren)
	hwnd, _, err := procCreateWindowExW.Call(
		0,
		uintptr(unsafe.Pointer(clsPtr)),
		uintptr(unsafe.Pointer(titlePtr)),
		style,
		uintptr(x), uintptr(y), uintptr(w), uintptr(h),
		0, 0, hInst, 0,
	)
	if hwnd == 0 {
		return 0, fmt.Errorf("CreateWindowExW: %w", err)
	}

	enableDarkTitleBar(hwnd)
	if visible {
		_, _, _ = procShowWindow.Call(hwnd, swShow)
		_, _, _ = procUpdateWindow.Call(hwnd)
	}
	return hwnd, nil
}

func enableDarkTitleBar(hwnd uintptr) {
	var on int32 = 1
	if procDwmSetWindowAttribute.Find() == nil {
		hr, _, _ := procDwmSetWindowAttribute.Call(hwnd, dwmwaDarkMode, uintptr(unsafe.Pointer(&on)), 4)
		if int32(hr) < 0 {
			_, _, _ = procDwmSetWindowAttribute.Call(hwnd, dwmwaDarkModeLegacy, uintptr(unsafe.Pointer(&on)), 4)
		}
	}
}

func toggleFullscreen() {
	setFullscreen(!app.isFullscreen)
}

func setFullscreen(on bool) {
	if app.hwnd == 0 || app.isFullscreen == on {
		return
	}
	if on {
		app.savedStyle, _, _ = procGetWindowLongPtrW.Call(app.hwnd, gwlStyle)
		app.savedPlacement.Length = uint32(unsafe.Sizeof(app.savedPlacement))
		_, _, _ = procGetWindowPlacement.Call(app.hwnd, uintptr(unsafe.Pointer(&app.savedPlacement)))

		mon, _, _ := procMonitorFromWindow.Call(app.hwnd, monitorDefaultToNear)
		var mi monitorInfo
		mi.CbSize = uint32(unsafe.Sizeof(mi))
		_, _, _ = procGetMonitorInfoW.Call(mon, uintptr(unsafe.Pointer(&mi)))

		newStyle := (app.savedStyle &^ wsOverlappedWindow) | wsPopup | wsVisible
		_, _, _ = procSetWindowLongPtrW.Call(app.hwnd, gwlStyle, newStyle)
		_, _, _ = procSetWindowPos.Call(
			app.hwnd,
			hwndTop,
			uintptr(mi.RcMonitor.Left),
			uintptr(mi.RcMonitor.Top),
			uintptr(mi.RcMonitor.Right-mi.RcMonitor.Left),
			uintptr(mi.RcMonitor.Bottom-mi.RcMonitor.Top),
			swpNoOwnerZ|swpFrameChg,
		)
		app.isFullscreen = true
	} else {
		style := app.savedStyle
		if style == 0 {
			style = wsOverlappedWindow | wsClipChildren | wsVisible
		}
		_, _, _ = procSetWindowLongPtrW.Call(app.hwnd, gwlStyle, style)
		if app.savedPlacement.Length != 0 {
			_, _, _ = procSetWindowPlacement.Call(app.hwnd, uintptr(unsafe.Pointer(&app.savedPlacement)))
		}
		_, _, _ = procSetWindowPos.Call(
			app.hwnd,
			0, 0, 0, 0, 0,
			swpNoMove|swpNoSize|swpNoZOrder|swpNoOwnerZ|swpFrameChg,
		)
		app.isFullscreen = false
	}

	if app.host != nil {
		app.host.resizeToParent()
		if app.isFullscreen {
			app.host.evalJS("window.__nsSyncFullscreen && window.__nsSyncFullscreen(true)")
		} else {
			app.host.evalJS("window.__nsSyncFullscreen && window.__nsSyncFullscreen(false)")
		}
	}
}

func wndProc(hwnd uintptr, msg uint32, wParam, lParam uintptr) uintptr {
	switch msg {
	case wmSize:
		if app.host != nil {
			app.host.resizeToParent()
		}
		return 0
	case wmMove, wmMoving:
		if app.host != nil {
			app.host.notifyMoved()
		}
		return 0
	case wmSetFocus:
		if app.host != nil {
			app.host.focus()
		}
		return 0
	case wmActivate:
		if (wParam&0xFFFF) != 0 && app.host != nil {
			app.host.focus()
		}
		return 0
	case wmGetMinMaxInfo:
		mmi := (*winMinMaxInfo)(unsafe.Pointer(lParam))
		mmi.MinTrackSize.X = minWindowWidth
		mmi.MinTrackSize.Y = minWindowH
		return 0
	case wmAppQuit:
		if app.host != nil {
			app.host.close()
		}
		_, _, _ = procPostQuitMessage.Call(wParam)
		return 0
	case wmDestroy:
		if app.host != nil {
			app.host.close()
		}
		_, _, _ = procPostQuitMessage.Call(0)
		return 0
	}
	r1, _, _ := procDefWindowProcW.Call(hwnd, uintptr(msg), wParam, lParam)
	return r1
}

func getClientRect(hwnd uintptr, rc *winRect) {
	_, _, _ = procGetClientRect.Call(hwnd, uintptr(unsafe.Pointer(rc)))
}

func coTaskMemFree(ptr uintptr) {
	if ptr != 0 {
		_, _, _ = procCoTaskMemFree.Call(ptr)
	}
}

func isKeyDown(vkey uintptr) bool {
	r1, _, _ := procGetKeyState.Call(vkey)
	return int16(r1) < 0
}

func showMsgBox(title, body string, flags uintptr) uintptr {
	tPtr, _ := syscall.UTF16PtrFromString(title)
	bPtr, _ := syscall.UTF16PtrFromString(body)
	r1, _, _ := procMessageBoxW.Call(app.hwnd, uintptr(unsafe.Pointer(bPtr)), uintptr(unsafe.Pointer(tPtr)), flags)
	return r1
}

func openURL(u string) {
	verb, _ := syscall.UTF16PtrFromString("open")
	urlPtr, _ := syscall.UTF16PtrFromString(u)
	_, _, _ = procShellExecuteW.Call(0, uintptr(unsafe.Pointer(verb)), uintptr(unsafe.Pointer(urlPtr)), 0, 0, swShow)
}
